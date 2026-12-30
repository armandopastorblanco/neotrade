import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { splitSymbol } from "@/lib/finnhub-symbol";
import { isSameCompany } from "@/lib/company-name";
import { parisNow } from "@/lib/format";
import { scoreFigures, scoresSchema } from "@/lib/fundamentals";
import { isHeld } from "@/lib/portfolio/held";
import { DEFAULT_PREFERENCES } from "@/lib/preferences";
import { carryOver, detectSales, saleSignalsSchema, type SaleAnswer } from "@/lib/sales";
import { heldStop, trailingStop } from "@/lib/scan/chart";
import { manualStop, SAME_PRICE, targetPrice } from "@/lib/scan/chart.server";
import { fetchYahooBars } from "@/lib/scan/daily-bars.server";
import { movingAverage, type Bar } from "@/lib/scan/indicators";
import { readFacts, unpackBars } from "@/lib/scan/market-data";
import { STALE_DAYS } from "@/lib/scan/recommendation.server";
import { loadPeople } from "@/lib/workflows/scan-bourse/scan.server";

const PARALLEL = 6;
const LIMIT = 1000;

async function loadPositions(userId: string) {
  const { data, error } = await supabaseAdmin
    .from("portfolio_positions")
    .select(
      "ticker, currency, symbol, name, quantity, average_cost, opened_on, last_price, value_eur",
    )
    .eq("user_id", userId)
    .order("ticker")
    .order("currency")
    .limit(LIMIT);
  if (error) throw error;
  return data;
}
type Position = Awaited<ReturnType<typeof loadPositions>>[number];

/** People with an imported portfolio. */
export async function holders(): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from("portfolio_sync")
    .select("user_id")
    .not("synced_at", "is", null)
    .order("user_id")
    .limit(LIMIT);
  if (error) throw error;
  return data.map((row) => row.user_id);
}

/**
 * Recent daily prices: those the scan keeps, else Yahoo's. Twelve Data is left to the scan, whose
 * readings are limited to a few a minute.
 */
async function recentBars(p: Position, days: number): Promise<Bar[]> {
  const symbol = p.symbol ?? "";
  const listed = splitSymbol(symbol);
  if (listed || p.currency === "USD") {
    const { data, error } = await supabaseAdmin
      .from("market_data")
      .select("bars, bars_on")
      .eq("symbol", listed?.symbol ?? symbol)
      .in("exchange", listed ? [listed.exchange] : ["XNAS", "XNYS"])
      .not("bars_on", "is", null)
      .order("bars_on", { ascending: false })
      .limit(1);
    if (error) throw error;
    const [kept] = data;
    if (kept?.bars_on && Date.now() - Date.parse(kept.bars_on) <= STALE_DAYS * 86_400_000)
      return unpackBars(kept.bars);
  }
  const answer = await fetchYahooBars(
    // Yahoo writes the share class with a dash: BRK-B.
    { symbol: p.currency === "USD" ? symbol.replace(".", "-") : symbol, currency: p.currency },
    days,
    new Date(),
  );
  return "bars" in answer ? answer.bars : [];
}

/** Stars of a held stock: its latest analysis, else the figures the scan keeps. */
async function loadRatings(
  userId: string,
  positions: Position[],
  grid: typeof DEFAULT_PREFERENCES,
) {
  const [reports, universe, facts] = await Promise.all([
    supabaseAdmin
      .from("latest_fundamental_reports")
      .select("id, symbol, name, global_score, previous_score")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(LIMIT),
    supabaseAdmin.from("universe").select("symbol, name, exchange, asset_type").limit(LIMIT),
    supabaseAdmin
      .from("market_data")
      .select("symbol, exchange, industry, market_cap, figures")
      .not("figures", "is", null)
      .limit(LIMIT),
  ]);
  if (reports.error) throw reports.error;
  if (universe.error) throw universe.error;
  if (facts.error) throw facts.error;
  const reportOf = (p: Position) =>
    reports.data.find((r) => r.symbol === p.symbol) ??
    reports.data.find((r) => r.name && p.name && isSameCompany(r.name, p.name));
  const ids = positions.flatMap((p) => reportOf(p)?.id ?? []);
  const saved = await supabaseAdmin.from("fundamental_reports").select("id, scores").in("id", ids);
  if (saved.error) throw saved.error;

  return (p: Position) => {
    const report = reportOf(p);
    if (report) {
      const row = saved.data.find((s) => s.id === report.id);
      const scores = scoresSchema.safeParse(row?.scores);
      return {
        valuationStars: scores.success ? scores.data.valuation.stars : null,
        score: report.global_score,
        previousScore: report.previous_score,
      };
    }
    const stock = universe.data.find((s) => isHeld(s, [p]));
    const data =
      stock && facts.data.find((d) => d.symbol === stock.symbol && d.exchange === stock.exchange);
    const { figures, industry } =
      stock && data ? readFacts(stock, data) : { figures: null, industry: null };
    if (!figures) return { valuationStars: null, score: null, previousScore: null };
    const { scores, global } = scoreFigures(figures, industry, grid.fundamental_grid);
    return { valuationStars: scores.valuation.stars, score: global, previousScore: null };
  };
}

/**
 * Checks every held stock and rewrites the sell cards of one person. A stock whose prices cannot
 * be read keeps its card as it was.
 */
export async function checkSales(userId: string): Promise<{ cards: number; unread: string[] }> {
  const { day } = parisNow();
  const [{ people, days }, positions, sync, saved] = await Promise.all([
    loadPeople(),
    loadPositions(userId),
    supabaseAdmin
      .from("portfolio_sync")
      .select("total_eur, usd_rate")
      .eq("user_id", userId)
      .maybeSingle(),
    supabaseAdmin.from("sell_cards").select("*").eq("user_id", userId).limit(LIMIT),
  ]);
  if (sync.error) throw sync.error;
  if (saved.error) throw saved.error;
  const rules = people.find((p) => p.userId === userId)?.preferences ?? DEFAULT_PREFERENCES;
  const ratingOf = await loadRatings(userId, positions, rules);

  const prices = new Map<Position, Bar[]>();
  for (let i = 0; i < positions.length; i += PARALLEL)
    await Promise.all(
      positions.slice(i, i + PARALLEL).map(async (p) => {
        const bars = p.symbol ? await recentBars(p, days) : [];
        const close = bars.at(-1)?.close;
        // A price this far from the portfolio's belongs to another security.
        const isSame =
          close !== undefined &&
          (p.last_price === null ||
            Math.max(p.last_price / close, close / p.last_price) <= SAME_PRICE);
        if (isSame) prices.set(p, bars);
      }),
    );

  const rate = sync.data?.usd_rate ?? null;
  const valueOf = (p: Position, close: number) =>
    p.currency === "EUR" ? p.quantity * close : rate ? (p.quantity * close) / rate : null;
  // The total of the last sync, moved by what each price did since.
  const total = positions.reduce<number | null>((sum, p) => {
    const close = prices.get(p)?.at(-1)?.close;
    const value = close === undefined ? null : valueOf(p, close);
    return sum === null || value === null || p.value_eur === null ? sum : sum + value - p.value_eur;
  }, sync.data?.total_eur ?? null);

  const trailing = new Map(
    [...prices].map(([p, bars]) => [p, trailingStop(bars, p.opened_on, rules)]),
  );
  // The open risk of the dashboard uses these very stops. An unread stock loses its old one.
  for (let i = 0; i < positions.length; i += PARALLEL)
    await Promise.all(
      positions.slice(i, i + PARALLEL).map(async (p) => {
        const { error } = await supabaseAdmin
          .from("portfolio_positions")
          .update({ trailing_stop: trailing.get(p) ?? null })
          .eq("user_id", userId)
          .eq("ticker", p.ticker)
          .eq("currency", p.currency)
          .eq("opened_on", p.opened_on);
        if (error) throw error;
      }),
    );

  const now = new Date().toISOString();
  const rows = await Promise.all(
    positions.map(async (p) => {
      const bars = prices.get(p);
      const last = bars?.at(-1);
      if (!bars || !last) return null;
      const position = { ...p, openedOn: p.opened_on };
      const [manual, target] = await Promise.all([
        manualStop(supabaseAdmin, p, userId),
        targetPrice(supabaseAdmin, position, userId),
      ]);
      const stop = heldStop(trailing.get(p) ?? null, manual);
      const value = valueOf(p, last.close);
      const gain_percent = p.average_cost > 0 ? (last.close / p.average_cost - 1) * 100 : null;
      const weight_percent = total && total > 0 && value !== null ? (value / total) * 100 : null;
      const signals = detectSales(
        {
          close: last.close,
          stop: stop && { price: stop.price, manual: stop.kind === "manualStop" },
          target,
          longAverage: movingAverage(bars, rules.long_average_days),
          gainPercent: gain_percent,
          weightPercent: weight_percent,
          ...ratingOf(p),
        },
        rules,
      );
      const before = saved.data.find((c) => c.ticker === p.ticker && c.currency === p.currency);
      const kinds = signals.map((s) => s.kind);
      const answers = carryOver(
        before
          ? {
              ...before,
              answer: before.answer as SaleAnswer | null,
              kinds: (saleSignalsSchema.safeParse(before.signals).data ?? []).map((s) => s.kind),
            }
          : null,
        { openedOn: p.opened_on, kinds },
        day,
      );
      return {
        user_id: userId,
        ticker: p.ticker,
        currency: p.currency,
        opened_on: p.opened_on,
        symbol: p.symbol ?? p.ticker,
        name: p.name ?? p.ticker,
        signals,
        close: last.close,
        close_on: last.date,
        gain_percent,
        weight_percent,
        ...answers,
        updated_at: now,
      };
    }),
  );
  const cards = rows.filter((row) => row !== null && row.signals.length > 0).map((row) => row!);
  if (cards.length > 0) {
    const { error } = await supabaseAdmin
      .from("sell_cards")
      .upsert(cards, { onConflict: "user_id,ticker,currency" });
    if (error) throw error;
  }

  const keyOf = (row: { ticker: string; currency: string }) => `${row.currency}:${row.ticker}`;
  const unread = positions.filter((_, i) => rows[i] === null);
  const kept = new Set([...cards, ...unread].map(keyOf));
  const over = saved.data.filter((card) => !kept.has(keyOf(card))).map((card) => card.id);
  if (over.length > 0) {
    const { error } = await supabaseAdmin.from("sell_cards").delete().in("id", over);
    if (error) throw error;
  }
  const names = unread.map((p) => p.name ?? p.ticker);
  const { error } = await supabaseAdmin
    .from("portfolio_sync")
    .update({ sales_checked_at: now, sales_unread: names })
    .eq("user_id", userId);
  if (error) throw error;
  return { cards: cards.length, unread: names };
}
