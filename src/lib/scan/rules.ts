import type { Tables } from "@/integrations/supabase/types";
import { averageTrueRange, mean, movingAverage, type Bar } from "@/lib/scan/indicators";
import { riskReward, type Levels, type SignalType } from "@/lib/trading";

export type RuleSettings = Pick<
  Tables<"settings">,
  | "pullback_enabled"
  | "breakout_enabled"
  | "index_filter"
  | "long_average_days"
  | "short_average_days"
  | "pullback_days"
  | "pullback_percent"
  | "breakout_days"
  | "volume_days"
  | "volume_threshold"
  | "atr_days"
  | "atr_multiple"
  | "reward_multiple"
  | "min_reward_risk"
  | "earnings_days"
>;

/** The owner's figures, which the settings page can change. */
export const DEFAULT_RULES: RuleSettings = {
  pullback_enabled: true,
  breakout_enabled: true,
  index_filter: true,
  long_average_days: 200,
  short_average_days: 50,
  pullback_days: 10,
  pullback_percent: 2,
  breakout_days: 252,
  volume_days: 50,
  volume_threshold: 1.5,
  atr_days: 14,
  atr_multiple: 2,
  reward_multiple: 2,
  min_reward_risk: 2,
  earnings_days: 14,
};

export interface Signal extends Levels {
  type: SignalType;
  /** Figures behind the signal, quoted in its thesis. */
  facts: { shortAverage: number; longAverage: number; previousHigh: number; volumeRatio: number };
}

/** Days of prices the rules need, with some room for the ATR to settle. */
export function historyDays(r: RuleSettings): number {
  return Math.max(
    250,
    r.long_average_days,
    r.short_average_days + r.pullback_days,
    r.breakout_days + 1,
    r.volume_days,
    r.atr_days * 5,
  );
}

/** Rule 1: what an index says, or null when it has not enough days. */
export function marketReading(index: Bar[], r: RuleSettings) {
  const average = movingAverage(index, r.long_average_days);
  const last = index.at(-1);
  if (average === null || !last) return null;
  return { close: last.close, average, up: last.close >= average };
}

/** Rule 1: no new signal on a market whose index closed below its long average. */
export const marketIsUp = (index: Bar[], r: RuleSettings): boolean | null =>
  marketReading(index, r)?.up ?? null;

/** Rule 1 with its switch: without the filter, the index never holds a signal back. */
export const marketAllows = (index: Bar[] | null, r: RuleSettings): boolean =>
  !r.index_filter || (index !== null && marketIsUp(index, r) === true);

/** Days without which a rule cannot be applied. */
export const neededDays = (r: RuleSettings) => Math.max(r.long_average_days, r.breakout_days + 1);

/** Whether there are enough days to apply every rule. */
export const hasHistory = (bars: Bar[], r: RuleSettings) => bars.length >= neededDays(r);

/** What each rule saw on the latest day, whether or not the settings use it. */
export interface RuleReading {
  close: number;
  previousDayHigh: number;
  shortAverage: number;
  longAverage: number;
  /** Rule 2: the stock itself trends upwards. */
  trend: boolean;
  /** Rule 3: a recent low came near the short average, and the price bounces above it. */
  pullback: boolean;
  /** How far above the short average the nearest recent low stayed, in percent. */
  pullbackGap: number;
  /** Rule 4: a close above the previous highs, with an unusual volume. */
  breakout: boolean;
  previousHigh: number;
  volumeRatio: number;
  /** Rule 5, for an entry at the latest close. Null when the stop would make no sense. */
  levels: Levels | null;
}

/** Reads rules 2 to 5 on the latest day, or null when there are not enough days. */
export function readRules(bars: Bar[], r: RuleSettings): RuleReading | null {
  const today = bars.at(-1);
  const yesterday = bars.at(-2);
  const longAverage = movingAverage(bars, r.long_average_days);
  const shortAverage = movingAverage(bars, r.short_average_days);
  const atr = averageTrueRange(bars, r.atr_days);
  if (!today || !yesterday || longAverage === null || shortAverage === null || atr === null)
    return null;
  if (!hasHistory(bars, r)) return null;

  let nearAverage = false;
  let pullbackGap = Infinity;
  bars.slice(-r.pullback_days).forEach((bar, i, recent) => {
    const average = movingAverage(bars, r.short_average_days, recent.length - 1 - i);
    if (average === null) return;
    nearAverage ||= bar.low <= average * (1 + r.pullback_percent / 100);
    pullbackGap = Math.min(pullbackGap, (bar.low / average - 1) * 100);
  });

  const previousHigh = Math.max(...bars.slice(-r.breakout_days - 1, -1).map((b) => b.high));
  const averageVolume = mean(bars.slice(-r.volume_days).map((b) => b.volume));
  const volumeRatio = averageVolume > 0 ? today.volume / averageVolume : 0;

  // Rule 5: the stop follows the volatility, the target follows the risk.
  const risk = r.atr_multiple * atr;
  const levels = {
    entry_price: today.close,
    stop_price: today.close - risk,
    target_price: today.close + r.reward_multiple * risk,
  };
  return {
    close: today.close,
    previousDayHigh: yesterday.high,
    shortAverage,
    longAverage,
    trend: today.close > longAverage && shortAverage > longAverage,
    pullback: nearAverage && today.close > yesterday.high && today.close > shortAverage,
    pullbackGap,
    breakout: today.close > previousHigh && volumeRatio > r.volume_threshold,
    previousHigh,
    volumeRatio,
    levels: risk > 0 && levels.stop_price > 0 ? levels : null,
  };
}

/** Whether these levels pay enough for their risk. */
export const paysEnough = (levels: Levels, r: RuleSettings) =>
  riskReward(levels) >= r.min_reward_risk - 1e-9;

/** Rules 2 to 5 on the latest day. A breakout wins over a pullback seen the same day. */
export function detectSignal(bars: Bar[], r: RuleSettings): Signal | null {
  const reading = readRules(bars, r);
  if (!reading?.trend || !reading.levels || !paysEnough(reading.levels, r)) return null;
  const breakout = r.breakout_enabled && reading.breakout;
  if (!breakout && !(r.pullback_enabled && reading.pullback)) return null;
  const { shortAverage, longAverage, previousHigh, volumeRatio } = reading;
  return {
    type: breakout ? "cassure" : "repli",
    ...reading.levels,
    facts: { shortAverage, longAverage, previousHigh, volumeRatio },
  };
}

/** Rule 6: whole calendar days until the next results, compared with the limit. */
export function earningsAreSoon(next: string | null, day: string, r: RuleSettings): boolean {
  if (next === null) return false;
  const days = (Date.parse(next) - Date.parse(day)) / 86_400_000;
  return days >= 0 && days <= r.earnings_days;
}
