import { z } from "zod";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json, Tables } from "@/integrations/supabase/types";
import { readExchangeRate } from "@/lib/exchange-rate";
import { finnhub } from "@/lib/finnhub.server";
import { parisNow } from "@/lib/format";
import {
  computeBook,
  countable,
  isSameHolding,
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
import { sectorOf } from "@/lib/sectors";
import { readHistory, readProfile, readQuote, type PriceHistory } from "@/lib/yahoo.server";

type Mapping = Tables<"ticker_mapping">;

const PAGE = 1000;
const CHUNK = 500;
/** Price readings at the same time. */
const PARALLEL = 6;

async function inGroups<T>(items: T[], work: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += PARALLEL)
    await Promise.all(items.slice(i, i + PARALLEL).map(work));
}

export async function loadMovements(userId: string): Promise<(Movement & { id: string })[]> {
  const rows: (Movement & { id: string })[] = [];
  for (;;) {
    const { data, error } = await supabaseAdmin
      .from("portfolio_movements")
      .select(
        "id, occurred_at, ticker, kind, quantity, price, amount, currency, fx_rate, issues, source",
      )
      .eq("user_id", userId)
      .order("occurred_at")
      .order("id")
      .range(rows.length, rows.length + PAGE - 1);
    if (error) throw error;
    if (data.length === 0) return rows;
    rows.push(...data.map((row) => ({ ...row, kind: row.kind as Movement["kind"] })));
  }
}

export async function loadMappings(userId: string): Promise<Mapping[]> {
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

/** A little before the first movement, so that its first week has a close. */
const startOf = (movements: Movement[]) => {
  const [first] = countable(movements);
  return new Date(
    Date.parse(first?.at ?? new Date().toISOString()) - 14 * 86_400_000,
  ).toISOString();
};

/** Reads the latest prices, and once for all the history of the stocks sold long ago. */
export async function refreshPrices(
  userId: string,
  movements: Movement[],
  /** After a movement typed by hand, the other prices can wait for the next sync. */
  { onlyMissing = false } = {},
) {
  const since = startOf(movements);
  const open = new Set(computeBook(movements).open.map(titleKey));
  const traded = new Map<string, string>();
  for (const { ticker, currency, at } of countable(movements))
    if (ticker && currency && !traded.has(titleKey({ ticker, currency })))
      traded.set(titleKey({ ticker, currency }), at.slice(0, 10));
  const mappings = await loadMappings(userId);
  const wanted = mappings.filter((row) => {
    if (!row.symbol) return false;
    const first = (row.closes as Closes)[0]?.[0];
    const bought = traded.get(titleKey(row));
    // An older file can bring purchases from before the closes already kept.
    const isShort =
      first === undefined ||
      (bought !== undefined && Date.parse(first) - Date.parse(bought) > 7 * 86_400_000);
    if (onlyMissing) return open.has(titleKey(row)) && (row.last_price === null || isShort);
    return open.has(titleKey(row)) || isShort;
  });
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

/**
 * The stop and the target of a position are kept with its first day. When an older purchase or a
 * corrected date moves that day, they move with it.
 */
async function moveOpenings(userId: string, book: Book) {
  const { data, error } = await supabaseAdmin
    .from("portfolio_positions")
    .select("ticker, currency, opened_on")
    .eq("user_id", userId)
    .limit(PAGE);
  if (error) throw error;
  for (const old of data) {
    const now = book.open.find((p) => titleKey(p) === titleKey(old));
    if (!now || now.openedOn === old.opened_on || !isSameHolding(book, old, old.opened_on))
      continue;
    const tables = [
      "position_stops",
      "position_targets",
      "sell_cards",
      "technical_analyses",
    ] as const;
    for (const table of tables) {
      const moved = await supabaseAdmin
        .from(table)
        .update({ opened_on: now.openedOn })
        .eq("user_id", userId)
        .eq("ticker", old.ticker)
        .eq("currency", old.currency)
        .eq("opened_on", old.opened_on);
      if (moved.error) throw moved.error;
    }
  }
}

/** Without a movement left, nothing computed from them may stay. The capital keeps its value. */
async function emptyPortfolio(userId: string) {
  const deleted = await Promise.all([
    supabaseAdmin.from("portfolio_positions").delete().eq("user_id", userId),
    supabaseAdmin.from("portfolio_snapshots").delete().eq("user_id", userId),
    supabaseAdmin.from("sell_cards").delete().eq("user_id", userId),
    supabaseAdmin
      .from("portfolio_sync")
      .update({ synced_at: null, total_eur: null, valued_at: null, analysis: null })
      .eq("user_id", userId),
  ]);
  for (const { error } of deleted) if (error) throw error;
}

/** Works out positions, value and weekly points again from the movements kept in the database. */
export async function revalue(
  userId: string,
  /** First day whose movements changed: the weeks measured since then are worked out again. */
  changedSince?: string | undefined,
  { snapshots = true } = {},
): Promise<{ book: Book; valuation: Valuation } | null> {
  const movements = await loadMovements(userId);
  const book = computeBook(movements);
  if (movements.length === 0) {
    await emptyPortfolio(userId);
    return null;
  }
  const [mappings, { usdRate, usdCloses }] = await Promise.all([
    loadMappings(userId),
    readRates(userId, startOf(movements)),
  ]);
  if (!usdRate) throw new Error("No euro-dollar rate is known.");
  const byKey = new Map(mappings.map((row) => [titleKey(row), row]));
  const valuation = valueBook(book, valuer(mappings), usdRate);
  const now = new Date().toISOString();
  await moveOpenings(userId, book);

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

  if (snapshots)
    await savePoints(userId, movements, mappings, usdCloses, book, valuation, changedSince);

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
  // Purchases without the deposits that paid for them add up to nothing: no capital to work with.
  if (total !== null && total > 0) {
    // The settings keep a trace of it, like any other change.
    const { error } = await supabaseAdmin
      .from("settings")
      .update({ capital: Math.round(total * 100) / 100, currency: "EUR" })
      .eq("user_id", userId);
    if (error) throw error;
  }
  return { book, valuation };
}

/**
 * One point a week. A week already measured on its own day is worked out again only when a
 * movement from before it was added, changed or removed afterwards.
 */
async function savePoints(
  userId: string,
  movements: Movement[],
  mappings: Mapping[],
  usdCloses: Closes,
  book: Book,
  valuation: Valuation,
  changedSince = "9999",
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
  // Weeks from before the first movement, when that one was moved or deleted.
  const { error: oldError } = await supabaseAdmin
    .from("portfolio_snapshots")
    .delete()
    .eq("user_id", userId)
    .lt("week_on", past[0]?.week_on ?? thisMonday);
  if (oldError) throw oldError;
  const points = [
    ...past
      .filter((p) => !done.has(p.week_on) || (p.week_on > changedSince && p.value_eur !== null))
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

/** Keeps the owner's choice for one ticker, with the prices of the chosen stock. */
export async function associate(
  userId: string,
  title: Title,
  symbol: string,
  /** A movement about to be saved, whose price must fit this stock too. */
  next?: Movement,
): Promise<{ error: "unknown" | "currency" | "price" | null }> {
  const saved = await loadMovements(userId);
  const movements: Movement[] = next ? [...saved, next] : saved;
  const [history, profile] = await Promise.all([
    readHistory(symbol, startOf(movements)),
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
  if (saved.length > 0) await revalue(userId);
  return { error: null };
}

/** Associates a ticker the sheet has not shown yet, for an order on a stock never bought. */
export async function addTicker(
  userId: string,
  title: Title,
  symbol: string,
  next?: Movement,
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
    const result = await associate(userId, title, symbol, next);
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

/** Always fetches every held quote; never reads a sheet, never checks or closes sell cards. */
export async function refreshHeldQuotes(userId: string, { value = true } = {}) {
  const startedAt = new Date().toISOString();
  const movements = await loadMovements(userId);
  const held = new Set(computeBook(movements).open.map(titleKey));
  const mappings = (await loadMappings(userId)).filter((row) => held.has(titleKey(row)));
  let updated = 0;
  const failed: string[] = [];
  await inGroups(mappings, async (row) => {
    const quote = row.symbol ? await readQuote(row.symbol).catch(() => null) : null;
    const valid = quote && quote.currency === row.currency && quote.pricedAt && quote.price > 0;
    const fallback =
      !valid && row.currency === "USD" && row.symbol ? await americanPrice(row.symbol) : null;
    const price = valid ? quote.price : fallback?.price;
    const pricedAt = valid ? quote.pricedAt : fallback?.pricedAt;
    if (price === undefined || !pricedAt) failed.push(row.ticker);
    else updated += 1;
    const { error } = await supabaseAdmin
      .from("ticker_mapping")
      .update({
        quote_checked_at: startedAt,
        quote_failed: price === undefined || !pricedAt,
        ...(price !== undefined && pricedAt
          ? {
              last_price: price,
              priced_at: pricedAt,
              quote_market_open: valid ? (quote.marketOpen ?? null) : null,
            }
          : {}),
      })
      .eq("user_id", userId)
      .eq("ticker", row.ticker)
      .eq("currency", row.currency);
    if (error) throw error;
  });
  // A fresh FX request is made even for an all-EUR portfolio.
  const rate = await readExchangeRate("EUR", "USD");
  const report = { updated, failed: failed.sort(), rateUpdated: rate !== null, startedAt };
  const sync = await supabaseAdmin
    .from("portfolio_sync")
    .select("report")
    .eq("user_id", userId)
    .maybeSingle();
  if (sync.error) throw sync.error;
  const importReport = sync.data?.report;
  const saved = await supabaseAdmin.from("portfolio_sync").upsert(
    {
      user_id: userId,
      quotes_updated_at: new Date().toISOString(),
      quotes_report: report,
      ...(rate !== null ? { usd_rate: rate } : {}),
      ...(importReport && typeof importReport === "object" && !Array.isArray(importReport)
        ? { report: { ...importReport, quotes: report } }
        : {}),
    },
    { onConflict: "user_id" },
  );
  if (saved.error) throw saved.error;
  if (value) await revalue(userId, undefined, { snapshots: false });
  return report;
}
