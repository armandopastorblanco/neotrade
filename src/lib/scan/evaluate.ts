import { scoreFigures, type Figures } from "@/lib/fundamentals";
import type { Preferences } from "@/lib/preferences";
import { signalOutcome, type Bar } from "@/lib/scan/indicators";
import { detectSignal, marketAllows, type Signal } from "@/lib/scan/rules";
import { sectorOf } from "@/lib/sectors";
import type { SignalType } from "@/lib/trading";

export interface StockFacts {
  exchange: string;
  asset_type: string;
  /** Finnhub's name of the industry, null when unknown and for funds. */
  industry: string | null;
  /** In millions, in the currency of the stock. */
  marketCap: number | null;
  figures: Figures | null;
}

/** Whether a person asked for this market and this kind of asset. Others are not read at all. */
export const isScanned = (
  stock: Pick<StockFacts, "exchange" | "asset_type">,
  p: Pick<Preferences, "scan_exchanges" | "scan_asset_types">,
) => p.scan_exchanges.includes(stock.exchange) && p.scan_asset_types.includes(stock.asset_type);

export const ratingOf = (facts: StockFacts, p: Preferences): number | null =>
  facts.figures && scoreFigures(facts.figures, facts.industry, p.fundamental_grid).global;

/** The setting that keeps a stock out. */
export const FILTERS = ["market", "type", "sector", "cap", "stars"] as const;
export type Filter = (typeof FILTERS)[number];

/**
 * First filter that keeps the company out, or null. What is unknown never blocks a signal: the
 * owner wants it created and marked, as with an unknown results date.
 */
export function blockingFilter(facts: StockFacts, p: Preferences): Filter | null {
  if (!p.scan_exchanges.includes(facts.exchange)) return "market";
  if (!isScanned(facts, p)) return "type";
  const sector = sectorOf(facts.industry);
  if (sector && p.excluded_sectors.includes(sector)) return "sector";
  if (facts.marketCap !== null && facts.marketCap < p.min_market_cap * 1000) return "cap";
  const rating = ratingOf(facts, p);
  return rating === null || rating >= p.min_stars ? null : "stars";
}

export const passesFilters = (facts: StockFacts, p: Preferences) =>
  blockingFilter(facts, p) === null;

/** Signals the rules would have created since a day, one at a time for each kind as in the scan. */
export function replaySignals(
  bars: Bar[],
  index: Bar[] | null,
  p: Preferences,
  since: string,
): (Signal & { date: string })[] {
  const active = new Map<SignalType, Signal & { date: string }>();
  const found: (Signal & { date: string })[] = [];
  bars.forEach((today, i) => {
    if (today.date < since) return;
    for (const [type, signal] of active) {
      const levels = { ...signal, direction: "achat" as const, published_on: signal.date };
      if (signalOutcome(levels, [today])) active.delete(type);
    }
    if (!marketAllows(index && index.filter((b) => b.date <= today.date), p)) return;
    const signal = detectSignal(bars.slice(0, i + 1), p);
    if (!signal || active.has(signal.type)) return;
    const dated = { ...signal, date: today.date };
    active.set(signal.type, dated);
    found.push(dated);
  });
  return found;
}
