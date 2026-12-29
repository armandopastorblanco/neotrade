import type { Direction, Levels } from "@/lib/trading";

/** One trading day. Lists of bars go from the oldest to the latest. */
export interface Bar {
  date: string;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** Simple moving average of the closes, `ago` days before the latest one. */
export function movingAverage(bars: Bar[], days: number, ago = 0): number | null {
  const end = bars.length - ago;
  return end < days ? null : mean(bars.slice(end - days, end).map((b) => b.close));
}

/** Average true range with Wilder's smoothing, as charting tools draw it. */
export function averageTrueRange(bars: Bar[], days: number): number | null {
  const ranges = bars.slice(1).map((bar, i) => {
    const previous = bars[i]?.close ?? bar.close;
    return Math.max(
      bar.high - bar.low,
      Math.abs(bar.high - previous),
      Math.abs(bar.low - previous),
    );
  });
  if (ranges.length < days) return null;
  return ranges
    .slice(days)
    .reduce((atr, range) => (atr * (days - 1) + range) / days, mean(ranges.slice(0, days)));
}

export type CloseReason = "objectif" | "stop";

/**
 * How an active signal ended, or null while neither level was reached. When one day reaches both,
 * the order is unknown, so the stop counts.
 */
export function signalOutcome(
  signal: Levels & { direction: Direction; published_on: string },
  bars: Bar[],
): { reason: CloseReason; date: string } | null {
  const buy = signal.direction === "achat";
  for (const bar of bars) {
    if (bar.date < signal.published_on) continue;
    if (buy ? bar.low <= signal.stop_price : bar.high >= signal.stop_price)
      return { reason: "stop", date: bar.date };
    if (buy ? bar.high >= signal.target_price : bar.low <= signal.target_price)
      return { reason: "objectif", date: bar.date };
  }
  return null;
}
