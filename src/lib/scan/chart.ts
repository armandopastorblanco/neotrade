import { averageTrueRange, movingAverage, type Bar } from "@/lib/scan/indicators";
import type { PriceProblem } from "@/lib/scan/recommendation";
import type { Preferences } from "@/lib/preferences";
import type { AssetType, SignalType } from "@/lib/trading";

/** A stock to draw, as the page that opens the chart knows it. */
export interface ChartStock {
  /** With its market suffix, such as "MC.PA". */
  symbol: string;
  name: string | null;
  type: AssetType;
  currency: string | null;
}

/** One day of the chart. There is no opening price: the scan does not keep it. */
export interface ChartPoint {
  date: string;
  close: number;
  volume: number;
  short: number | null;
  long: number | null;
}

export type ChartLineKind =
  "entry" | "stop" | "target" | "cost" | "trailing" | "manualStop" | "heldTarget";
export interface ChartLine {
  kind: ChartLineKind;
  price: number;
  /** Set when several signals are active at once, to tell them apart. */
  signal?: SignalType;
}

export interface ChartData {
  name: string | null;
  currency: string | null;
  /** Null when the market is not known at TradingView. */
  tradingView: string | null;
  /** Why there are no prices. The chart is then empty. */
  problem: PriceProblem | null;
  points: ChartPoint[];
  shortDays: number;
  longDays: number;
  lines: ChartLine[];
  /** The latest close is below the stop of the position. */
  isBelowStop: boolean;
  /** First known day, when the stock was bought before it: the trailing stop starts there. */
  heldSinceBefore: string | null;
}

/** Closes and volumes with the moving averages of the scan, day by day. */
export const chartPoints = (bars: Bar[], shortDays: number, longDays: number): ChartPoint[] =>
  bars.map(({ date, close, volume }, i) => ({
    date,
    close,
    volume,
    short: movingAverage(bars, shortDays, bars.length - 1 - i),
    long: movingAverage(bars, longDays, bars.length - 1 - i),
  }));

/** First day held, or the latest one when the purchase is more recent than the prices. */
function firstHeld(bars: Bar[], openedOn: string): number {
  const index = bars.findIndex((b) => b.date >= openedOn);
  return index === -1 ? bars.length - 1 : index;
}

/**
 * Highest close since the purchase, minus a multiple of the ATR that has its own setting. It follows the price upwards and
 * never comes down, even when the volatility grows.
 */
export function trailingStop(
  bars: Bar[],
  openedOn: string,
  r: Pick<Preferences, "atr_days" | "trailing_atr_multiple">,
): number | null {
  let highest = -Infinity;
  let stop = -Infinity;
  for (let i = firstHeld(bars, openedOn); i < bars.length; i += 1) {
    highest = Math.max(highest, bars[i]?.close ?? highest);
    const atr = averageTrueRange(bars.slice(0, i + 1), r.atr_days);
    if (atr !== null) stop = Math.max(stop, highest - r.trailing_atr_multiple * atr);
  }
  return stop > 0 ? stop : null;
}

/** The stop that applies to a held stock: the one the owner typed, when it is the higher one. */
export function heldStop(trailing: number | null, manual: number | null): ChartLine | null {
  if (manual !== null && manual > (trailing ?? 0)) return { kind: "manualStop", price: manual };
  return trailing === null ? null : { kind: "trailing", price: trailing };
}

export const CHART_PERIODS = ["3m", "6m", "1y", "all"] as const;
export type ChartPeriod = (typeof CHART_PERIODS)[number];
const MONTHS: Record<Exclude<ChartPeriod, "all">, number> = { "3m": 3, "6m": 6, "1y": 12 };

/** First day to show, never before the first known one. */
export function periodStart(points: { date: string }[], period: ChartPeriod): string | null {
  const first = points[0]?.date;
  const last = points.at(-1)?.date;
  if (!first || !last) return null;
  if (period === "all") return first;
  const start = new Date(last);
  start.setUTCMonth(start.getUTCMonth() - MONTHS[period]);
  const day = start.toISOString().slice(0, 10);
  return points.find((p) => p.date >= day)?.date ?? first;
}
