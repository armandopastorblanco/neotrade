import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { FinnhubError } from "@/lib/finnhub.server";
import { splitSymbol } from "@/lib/finnhub-symbol";
import { isHeld } from "@/lib/portfolio/held";
import { positionTarget, type TargetPosition } from "@/lib/portfolio/targets";
import { DEFAULT_PREFERENCES, type Preferences } from "@/lib/preferences";
import {
  chartPoints,
  heldStop,
  trailingStop,
  type ChartData,
  type ChartLine,
  type ChartStock,
} from "@/lib/scan/chart";
import { fetchYahooBars } from "@/lib/scan/daily-bars.server";
import type { Bar } from "@/lib/scan/indicators";
import { unpackBars } from "@/lib/scan/market-data";
import type { PriceProblem } from "@/lib/scan/recommendation";
import { findStock, readBars, STALE_DAYS } from "@/lib/scan/recommendation.server";
import type { Direction, SignalType } from "@/lib/trading";
import { otherMarket, tradingViewSymbol } from "@/lib/tradingview";
import { looksLike } from "@/lib/watchlist-view";
import { loadPeople } from "@/lib/workflows/scan-bourse/scan.server";

type Db = SupabaseClient<Database>;
type Prices = { bars: Bar[] } | { problem: PriceProblem };

interface Source {
  name: string | null;
  currency: string | null;
  tradingView: string | null;
  /** Where the scan would look for it, null outside its markets. */
  listing: { symbol: string; exchange: string } | null;
  prices: Prices;
}

const asPrices = (answer: { bars: Bar[] } | { error: PriceProblem }): Prices =>
  "bars" in answer ? answer : { problem: answer.error };

/** Kept prices when the scan has recent ones, else a reading at its source, never saved. */
async function listedPrices(
  db: Db,
  stock: { symbol: string; exchange: string; currency: string },
  days: number,
): Promise<Prices> {
  const { data: saved, error } = await db
    .from("market_data")
    .select("bars, bars_on")
    .eq("symbol", stock.symbol)
    .eq("exchange", stock.exchange)
    .maybeSingle();
  if (error) throw error;
  const kept = saved?.bars_on ? unpackBars(saved.bars) : [];
  const age = saved?.bars_on ? Date.now() - Date.parse(saved.bars_on) : Infinity;
  if (kept.length > 0 && age <= STALE_DAYS * 86_400_000) return { bars: kept };
  const answer = asPrices(await readBars(stock, days));
  // Old prices, with their date on the chart, are better than none.
  return "problem" in answer && kept.length > 0 ? { bars: kept } : answer;
}

async function findSource(
  db: Db,
  { symbol, name, type, currency }: ChartStock,
  userId: string,
  days: number,
): Promise<Source> {
  if (type === "crypto") {
    const quoted = currency ?? "EUR";
    const answer = await fetchYahooBars(
      { symbol: `${symbol}-${quoted}`, currency: quoted },
      days,
      new Date(),
    );
    // Several coins share the same letters: another name means another coin.
    const isOther = "bars" in answer && name && answer.name && !looksLike(answer.name, name);
    return {
      name,
      currency: quoted,
      tradingView: `${symbol}${quoted}`,
      listing: null,
      prices: isOther ? { problem: "symbol" } : asPrices(answer),
    };
  }

  const other = otherMarket(symbol);
  if (other)
    return {
      name,
      currency: other.isEuro ? "EUR" : currency,
      tradingView: other.tradingView,
      listing: null,
      prices: other.isEuro
        ? asPrices(await fetchYahooBars({ symbol, currency: "EUR" }, days, new Date()))
        : { problem: "market" },
    };

  const unknown = (problem: PriceProblem): Source => ({
    name,
    currency,
    // Without a market, TradingView looks for the symbol itself.
    tradingView: /\.[A-Z]{2}$/.test(symbol) ? null : symbol,
    listing: null,
    prices: { problem },
  });
  let found: Awaited<ReturnType<typeof findStock>>;
  try {
    found = await findStock({ symbol, name: name ?? symbol }, userId);
  } catch (failure) {
    if (!(failure instanceof FinnhubError)) throw failure;
    return unknown(failure.reason === "limit" ? "limit" : "unavailable");
  }
  // The same letters in another currency are another security.
  if (!found || (currency && currency !== found.stock.currency)) return unknown("market");

  const { stock } = found;
  const [custom, prices] = await Promise.all([
    db
      .from("universe")
      .select("symbole_tradingview")
      .eq("symbol", stock.symbol)
      .eq("exchange", stock.exchange)
      .limit(1),
    listedPrices(db, stock, days),
  ]);
  if (custom.error) throw custom.error;
  return {
    name: stock.name === symbol ? name : stock.name,
    currency: stock.currency,
    tradingView:
      custom.data[0]?.symbole_tradingview ?? tradingViewSymbol(stock.symbol, stock.exchange),
    listing: { symbol: stock.symbol, exchange: stock.exchange },
    prices,
  };
}

/** Same source selection as the chart, for a read-only technical analysis. */
export async function readStockSource(
  db: Db,
  stock: ChartStock,
  userId: string,
  days: number,
): Promise<Source> {
  return findSource(db, stock, userId, days);
}

export type StockSource = Source;

/** Levels of the signals still active for this person. */
async function signalLines(db: Db, source: Source, userId: string): Promise<ChartLine[]> {
  if (!source.listing) return [];
  const { data, error } = await db
    .from("opportunities")
    .select("signal_type, entry_price, stop_price, target_price")
    .eq("user_id", userId)
    .eq("symbol", source.listing.symbol)
    .eq("exchange", source.listing.exchange)
    .not("signal_type", "is", null)
    .is("closed_on", null)
    .order("published_on", { ascending: false })
    .order("id")
    .limit(5);
  if (error) throw error;
  return data.flatMap((o): ChartLine[] => {
    const which = data.length > 1 ? { signal: o.signal_type as SignalType } : {};
    return [
      { kind: "entry", price: o.entry_price, ...which },
      { kind: "stop", price: o.stop_price, ...which },
      { kind: "target", price: o.target_price, ...which },
    ];
  });
}

/** A price this far from the one of the portfolio belongs to another security. */
export const SAME_PRICE = 1.5;

async function findPosition(db: Db, symbol: string, source: Source, close: number, userId: string) {
  const { data, error } = await db
    .from("portfolio_positions")
    .select("ticker, symbol, name, currency, average_cost, opened_on, last_price")
    .eq("user_id", userId)
    .limit(1000);
  if (error) throw error;
  const same = data.filter(
    (p) =>
      p.currency === source.currency &&
      (p.last_price === null || Math.max(p.last_price / close, close / p.last_price) <= SAME_PRICE),
  );
  const stock = {
    symbol: source.listing?.symbol ?? symbol,
    name: source.name ?? "",
    exchange: source.listing?.exchange ?? null,
  };
  return same.find((p) => p.symbol === symbol) ?? same.find((p) => isHeld(stock, [p]));
}

/** The stop typed for this very position, not for an earlier one on the same stock. */
export async function manualStop(
  db: Db,
  position: { ticker: string; currency: string; opened_on: string },
  userId: string,
): Promise<number | null> {
  const { data, error } = await db
    .from("position_stops")
    .select("stop_price")
    .eq("user_id", userId)
    .eq("ticker", position.ticker)
    .eq("currency", position.currency)
    .eq("opened_on", position.opened_on)
    .maybeSingle();
  if (error) throw error;
  return data?.stop_price ?? null;
}

/** The typed target, or the one of the followed opportunity the position comes from. */
export async function targetPrice(db: Db, position: TargetPosition, userId: string) {
  const [saved, followed] = await Promise.all([
    db
      .from("position_targets")
      .select("ticker, currency, opened_on, target_price")
      .eq("user_id", userId)
      .eq("ticker", position.ticker)
      .eq("currency", position.currency),
    db
      .from("opportunities")
      .select(
        "symbol, name, exchange, currency, direction, signal_type, published_on, closed_on, target_price, opportunity_statuses!inner(status)",
      )
      .eq("user_id", userId)
      .eq("opportunity_statuses.user_id", userId)
      .eq("opportunity_statuses.status", "suivie")
      .eq("currency", position.currency)
      .lte("published_on", position.openedOn)
      .order("published_on", { ascending: false })
      .order("id")
      .limit(300),
  ]);
  if (saved.error) throw saved.error;
  if (followed.error) throw followed.error;
  const signals = followed.data.map((o) => ({ ...o, direction: o.direction as Direction }));
  return positionTarget(position, saved.data, signals)?.price ?? null;
}

export async function readChart(input: ChartStock, db: Db, userId: string): Promise<ChartData> {
  const { people, days } = await loadPeople();
  const rules: Preferences =
    people.find((p) => p.userId === userId)?.preferences ?? DEFAULT_PREFERENCES;
  const source = await findSource(db, input, userId, days);
  const bars = "bars" in source.prices ? source.prices.bars : [];
  const last = bars.at(-1);
  const data: ChartData = {
    name: source.name,
    currency: source.currency,
    tradingView: source.tradingView,
    problem: "problem" in source.prices ? source.prices.problem : last ? null : "symbol",
    points: chartPoints(bars, rules.short_average_days, rules.long_average_days),
    shortDays: rules.short_average_days,
    longDays: rules.long_average_days,
    lines: await signalLines(db, source, userId),
    isBelowStop: false,
    heldSinceBefore: null,
  };
  if (!last || input.type === "crypto") return data;

  const position = await findPosition(db, input.symbol, source, last.close, userId);
  if (!position) return data;
  const openedOn = position.opened_on;
  data.lines.push({ kind: "cost", price: position.average_cost });
  const [manual, target] = await Promise.all([
    manualStop(db, position, userId),
    targetPrice(db, { ...position, openedOn }, userId),
  ]);
  const stop = heldStop(trailingStop(bars, openedOn, rules), manual);
  if (stop) {
    data.lines.push(stop);
    data.isBelowStop = last.close < stop.price;
  }
  if (target !== null) data.lines.push({ kind: "heldTarget", price: target });
  if (bars[0] && bars[0].date > openedOn) data.heldSinceBefore = bars[0].date;
  return data;
}
