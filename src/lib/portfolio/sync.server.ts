import { z } from "zod";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json, Tables } from "@/integrations/supabase/types";
import { readExchangeRate } from "@/lib/exchange-rate";
import { finnhub } from "@/lib/finnhub.server";
import { parisNow } from "@/lib/format";
import { confirmOrders } from "@/lib/orders.server";
import {
  computeBook,
  mondayOf,
  pastWeeks,
  pricesFit,
  titleKey,
  valueBook,
  type Book,
  type Closes,
  type Movement,
  type Title,
  type Valuation,
} from "@/lib/portfolio/compute";
import { MissingColumns, parseMovements } from "@/lib/portfolio/parse";
import type { SheetFailure, SyncReport } from "@/lib/portfolio/report";
import { downloadSheet, SheetError } from "@/lib/portfolio/sheet.server";
import { sectorOf } from "@/lib/sectors";
import { readHistory, readProfile, type PriceHistory } from "@/lib/yahoo.server";

type Mapping = Tables<"ticker_mapping">;

const PAGE = 1000;
const CHUNK = 500;
/** Price readings at the same time. */
const PARALLEL = 6;

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function inGroups<T>(items: T[], work: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += PARALLEL)
    await Promise.all(items.slice(i, i + PARALLEL).map(work));
}

export async function loadMovements(userId: string): Promise<(Movement & { id: string })[]> {
  const rows: (Movement & { id: string })[] = [];
  for (;;) {
    const { data, error } = await supabaseAdmin
      .from("portfolio_movements")
      .select("id, occurred_at, ticker, kind, quantity, price, amount, currency, fx_rate, issues")
      .eq("user_id", userId)
      .order("occurred_at")
      .order("id")
      .range(rows.length, rows.length + PAGE - 1);
    if (error) throw error;
    if (data.length === 0) return rows;
    rows.push(...data.map((row) => ({ ...row, kind: row.kind as Movement["kind"] })));
  }
}

async function loadMappings(userId: string): Promise<Mapping[]> {
  const { data, error } = await supabaseAdmin
    .from("ticker_mapping")
    .select("*")
    .eq("user_id", userId)
    .order("ticker")
    .order("currency")
    .limit(PAGE);
  if (error) throw error;
  return data;
}

async function knownFingerprints(userId: string): Promise<Set<string>> {
  const known = new Set<string>();
  for (;;) {
    const { data, error } = await supabaseAdmin
      .from("portfolio_movements")
      .select("fingerprint")
      .eq("user_id", userId)
      .order("fingerprint")
      .range(known.size, known.size + PAGE - 1);
    if (error) throw error;
    if (data.length === 0) return known;
    data.forEach((row) => known.add(row.fingerprint));
  }
}

/** Adds the lines that are not known yet, and never changes or removes one. */
async function importSheet(userId: string): Promise<SyncReport> {
  const csv = await downloadSheet();
  let parsed: ReturnType<typeof parseMovements>;
  try {
    parsed = parseMovements(csv);
  } catch (error) {
    if (error instanceof MissingColumns) throw new SheetError("columns", error.columns.join(", "));
    throw error;
  }
  const { movements, report } = parsed;
  if (movements.length === 0) throw new SheetError("empty");

  const known = await knownFingerprints(userId);
  const rows = await Promise.all(
    movements.map(async ({ identity, ...m }) => ({
      ...m,
      user_id: userId,
      fingerprint: await sha256(identity),
    })),
  );
  const fresh = rows.filter((row) => !known.has(row.fingerprint));
  for (let i = 0; i < fresh.length; i += CHUNK) {
    const { error } = await supabaseAdmin
      .from("portfolio_movements")
      .upsert(fresh.slice(i, i + CHUNK), {
        onConflict: "user_id,fingerprint",
        ignoreDuplicates: true,
      });
    if (error) throw error;
  }

  const titles = new Map<string, Title>();
  for (const { ticker, currency } of movements)
    if (ticker && (currency === "USD" || currency === "EUR"))
      titles.set(titleKey({ ticker, currency }), { ticker, currency });
  if (titles.size > 0) {
    const { error } = await supabaseAdmin.from("ticker_mapping").upsert(
      [...titles.values()].map((t) => ({
        ...t,
        user_id: userId,
        // A dollar ticker is the American symbol itself. The owner chooses all the others.
        symbol: t.currency === "USD" ? t.ticker : null,
      })),
      { onConflict: "user_id,ticker,currency", ignoreDuplicates: true },
    );
    if (error) throw error;
  }

  const inSheet = new Set(rows.map((row) => row.fingerprint));
  return {
    ...report,
    imported: fresh.length,
    known: rows.length - fresh.length,
    gone: [...known].filter((f) => !inSheet.has(f)).length,
  };
}

const finnhubQuote = z.object({ c: z.number(), t: z.number() });

/** Price from Finnhub, for an American stock that Yahoo did not give. */
async function americanPrice(symbol: string): Promise<{ price: number; pricedAt: string } | null> {
  try {
    const { c, t } = await finnhub("/quote", { symbol }, finnhubQuote);
    return c > 0 && t > 0 ? { price: c, pricedAt: new Date(t * 1000).toISOString() } : null;
  } catch {
    return null; // Already logged. The last known price stays.
  }
}

/** Reads the latest prices, and once for all the history of the stocks sold long ago. */
async function refreshPrices(userId: string, since: string, movements: Movement[]) {
  const open = new Set(computeBook(movements).open.map(titleKey));
  const mappings = await loadMappings(userId);
  const wanted = mappings.filter(
    (row) => row.symbol && (open.has(titleKey(row)) || (row.closes as unknown[]).length === 0),
  );
  await inGroups(wanted, async (row) => {
    const symbol = row.symbol ?? "";
    const [history, profile] = await Promise.all([
      readHistory(symbol, since).catch(() => null),
      row.name ? null : readProfile(symbol).catch(() => null),
    ]);
    // Another security under this symbol: no price is better than a wrong one.
    if (history && !pricesFit(movements, row, history)) {
      console.error("These prices do not match the trades", symbol);
      return;
    }
    const usable = history?.currency === row.currency ? history : null;
    const quote =
      usable ??
      (row.currency === "USD" && open.has(titleKey(row)) ? await americanPrice(symbol) : null);
    const changes = {
      ...(quote && { last_price: quote.price, priced_at: quote.pricedAt }),
      ...(usable && { closes: usable.closes as Json[] }),
      ...(profile && { name: profile.name, sector: sectorOf(profile.sector) }),
    };
    if (Object.keys(changes).length === 0) return;
    const { error } = await supabaseAdmin
      .from("ticker_mapping")
      .update({ ...changes, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("ticker", row.ticker)
      .eq("currency", row.currency);
    if (error) throw error;
  });
}

/** Today's dollars for one euro, or the last known when nobody answers. */
async function readRates(userId: string, since: string) {
  const { data: saved, error } = await supabaseAdmin
    .from("portfolio_sync")
    .select("usd_rate, usd_closes")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  const [today, history] = await Promise.all([
    readExchangeRate("EUR", "USD"),
    readHistory("EURUSD=X", since).catch((): PriceHistory | null => null),
  ]);
  return {
    usdRate: today ?? history?.price ?? saved?.usd_rate ?? null,
    usdCloses: history?.closes ?? ((saved?.usd_closes ?? []) as Closes),
  };
}

const valuer = (mappings: Mapping[]) => {
  const byKey = new Map(mappings.map((row) => [titleKey(row), row]));
  return (t: Title) => {
    const row = byKey.get(titleKey(t));
    return row?.symbol ? row.last_price : null;
  };
};

/** The latest figures, from what is already in the database. Null before the first sync. */
export async function loadValuation(userId: string) {
  const [movements, mappings, sync] = await Promise.all([
    loadMovements(userId),
    loadMappings(userId),
    supabaseAdmin.from("portfolio_sync").select("usd_rate").eq("user_id", userId).maybeSingle(),
  ]);
  if (sync.error) throw sync.error;
  const usdRate = sync.data?.usd_rate;
  if (!usdRate) return null;
  const book = computeBook(movements);
  return { book, valuation: valueBook(book, valuer(mappings), usdRate), usdRate, mappings };
}

/** Works out positions, value and weekly points again from the movements kept in the database. */
export async function revalue(userId: string): Promise<{ book: Book; valuation: Valuation }> {
  const movements = await loadMovements(userId);
  const book = computeBook(movements);
  const since = movements.find((m) => m.occurred_at)?.occurred_at ?? new Date().toISOString();
  const [mappings, { usdRate, usdCloses }] = await Promise.all([
    loadMappings(userId),
    readRates(userId, new Date(Date.parse(since) - 14 * 86_400_000).toISOString()),
  ]);
  if (!usdRate) throw new Error("No euro-dollar rate is known.");
  const byKey = new Map(mappings.map((row) => [titleKey(row), row]));
  const valuation = valueBook(book, valuer(mappings), usdRate);
  const now = new Date().toISOString();

  if (valuation.positions.length > 0) {
    const { error } = await supabaseAdmin.from("portfolio_positions").upsert(
      valuation.positions.map((p) => {
        const row = byKey.get(titleKey(p));
        return {
          user_id: userId,
          ticker: p.ticker,
          currency: p.currency,
          quantity: p.quantity,
          average_cost: p.averageCost,
          cost: p.cost,
          opened_on: p.openedOn,
          symbol: row?.symbol ?? null,
          name: row?.name ?? null,
          sector: row?.sector ?? null,
          last_price: p.price,
          value_eur: p.valueEur,
          updated_at: now,
        };
      }),
      { onConflict: "user_id,ticker,currency" },
    );
    if (error) throw error;
  }
  const { error: closedError } = await supabaseAdmin
    .from("portfolio_positions")
    .delete()
    .eq("user_id", userId)
    .lt("updated_at", now);
  if (closedError) throw closedError;

  await savePoints(userId, movements, mappings, usdCloses, book, valuation);

  const total = valuation.totalEur;
  const { error: syncError } = await supabaseAdmin
    .from("portfolio_sync")
    .update({
      usd_rate: usdRate,
      usd_closes: usdCloses,
      ...(total !== null && { total_eur: total, valued_at: now }),
    })
    .eq("user_id", userId);
  if (syncError) throw syncError;
  if (total !== null) {
    // The settings keep a trace of it, like any other change.
    const { error } = await supabaseAdmin
      .from("settings")
      .update({ capital: Math.max(0, Math.round(total * 100) / 100), currency: "EUR" })
      .eq("user_id", userId);
    if (error) throw error;
  }
  return { book, valuation };
}

/** One point a week. A week already measured on its own day is never worked out again. */
async function savePoints(
  userId: string,
  movements: Movement[],
  mappings: Mapping[],
  usdCloses: Closes,
  book: Book,
  valuation: Valuation,
) {
  const { data: measured, error } = await supabaseAdmin
    .from("portfolio_snapshots")
    .select("week_on")
    .eq("user_id", userId)
    .eq("rebuilt", false)
    .not("value_eur", "is", null)
    .limit(PAGE);
  if (error) throw error;
  const done = new Set(measured.map((row) => row.week_on));
  const thisMonday = mondayOf(parisNow().day);
  const closes = new Map(
    mappings.map((row) => [titleKey(row), row.symbol ? (row.closes as Closes) : []]),
  );
  const past = pastWeeks(movements, (t) => closes.get(titleKey(t)) ?? [], usdCloses, thisMonday);
  const now = new Date().toISOString();
  const points = [
    ...past
      .filter((p) => !done.has(p.week_on))
      .map((p) => ({ ...p, user_id: userId, rebuilt: true, updated_at: now })),
    {
      week_on: thisMonday,
      value_eur: valuation.totalEur,
      net_deposits_eur: book.netDepositsEur,
      user_id: userId,
      rebuilt: false,
      updated_at: now,
    },
  ];
  for (let i = 0; i < points.length; i += CHUNK) {
    const { error: saveError } = await supabaseAdmin
      .from("portfolio_snapshots")
      .upsert(points.slice(i, i + CHUNK), { onConflict: "user_id,week_on" });
    if (saveError) throw saveError;
  }
}

/** Only the administrator's portfolio is in the sheet. */
export async function sheetOwners(): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("user_id")
    .eq("role", "admin")
    .order("user_id")
    .limit(100);
  if (error) throw error;
  return data.map((row) => row.user_id);
}

/**
 * Reads the sheet, then prices and values. When the sheet cannot be read, everything already
 * imported stays as it was and the page says why.
 */
export async function syncPortfolio(userId: string): Promise<{ error: SheetFailure | null }> {
  const attempted_at = new Date().toISOString();
  let report: SyncReport;
  try {
    report = await importSheet(userId);
  } catch (failure) {
    if (!(failure instanceof SheetError)) throw failure;
    const { error } = await supabaseAdmin.from("portfolio_sync").upsert(
      {
        user_id: userId,
        attempted_at,
        error: failure.reason,
        error_detail: failure.detail,
      },
      { onConflict: "user_id" },
    );
    if (error) throw error;
    return { error: failure.reason };
  }

  const { error } = await supabaseAdmin
    .from("portfolio_sync")
    .upsert(
      { user_id: userId, attempted_at, error: null, error_detail: null, report: { ...report } },
      { onConflict: "user_id" },
    );
  if (error) throw error;
  const movements = await loadMovements(userId);
  const since = movements.find((m) => m.occurred_at)?.occurred_at ?? attempted_at;
  await refreshPrices(
    userId,
    new Date(Date.parse(since) - 14 * 86_400_000).toISOString(),
    movements,
  );
  await revalue(userId);
  await confirmOrders(userId, movements);
  // Loaded here: the sell signals use the scan, which reads the portfolio.
  const { checkSales } = await import("@/lib/sales.server");
  await checkSales(userId).catch((failure: unknown) => {
    // The portfolio itself is up to date, and the next morning checks again.
    console.error("The sell signals could not be checked", failure);
  });
  const { error: doneError } = await supabaseAdmin
    .from("portfolio_sync")
    .update({ synced_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (doneError) throw doneError;
  return { error: null };
}

/** Keeps the owner's choice for one ticker, with the prices of the chosen stock. */
export async function associate(
  userId: string,
  title: Title,
  symbol: string,
): Promise<{ error: "unknown" | "currency" | "price" | null }> {
  const movements = await loadMovements(userId);
  const first = movements.find((m) => m.occurred_at)?.occurred_at ?? new Date().toISOString();
  const since = Date.parse(first) - 14 * 86_400_000;
  const [history, profile] = await Promise.all([
    readHistory(symbol, new Date(since).toISOString()),
    readProfile(symbol),
  ]);
  if (!history || !profile) return { error: "unknown" };
  if (history.currency !== title.currency) return { error: "currency" };
  if (!pricesFit(movements, title, history)) return { error: "price" };
  const { data, error } = await supabaseAdmin
    .from("ticker_mapping")
    .update({
      symbol,
      name: profile.name,
      sector: sectorOf(profile.sector),
      last_price: history.price,
      priced_at: history.pricedAt,
      closes: history.closes,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .eq("ticker", title.ticker)
    .eq("currency", title.currency)
    .select("ticker");
  if (error) throw error;
  if (data.length === 0) return { error: "unknown" };
  // The stop followed the prices of the stock chosen before.
  const { error: stopError } = await supabaseAdmin
    .from("portfolio_positions")
    .update({ trailing_stop: null })
    .eq("user_id", userId)
    .eq("ticker", title.ticker)
    .eq("currency", title.currency);
  if (stopError) throw stopError;
  // Without a portfolio there is nothing to value, and the capital must stay as it was typed.
  if (movements.length > 0) await revalue(userId);
  return { error: null };
}

/** Associates a ticker the sheet has not shown yet, for an order on a stock never bought. */
export async function addTicker(
  userId: string,
  title: Title,
  symbol: string,
): Promise<{ error: "taken" | "unknown" | "currency" | "price" | null }> {
  const row = { user_id: userId, ...title };
  const { data: known, error } = await supabaseAdmin
    .from("ticker_mapping")
    .select("symbol")
    .match(row)
    .maybeSingle();
  if (error) throw error;
  if (known?.symbol) return { error: known.symbol === symbol ? null : "taken" };
  if (!known) {
    const created = await supabaseAdmin.from("ticker_mapping").insert(row);
    if (created.error) throw created.error;
  }
  let done = false;
  try {
    const result = await associate(userId, title, symbol);
    done = result.error === null;
    return result;
  } finally {
    // A refused choice leaves no ticker behind.
    if (!known && !done) {
      const { error: undoError } = await supabaseAdmin
        .from("ticker_mapping")
        .delete()
        .match(row)
        .is("symbol", null);
      if (undoError) console.error("The empty association stays", undoError.message);
    }
  }
}
