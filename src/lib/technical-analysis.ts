import { averageTrueRange, mean, movingAverage, type Bar } from "@/lib/scan/indicators";
import type { SaleKind } from "@/lib/sales";
import type { SignalType } from "@/lib/trading";

export const TECHNICAL_VERDICTS = ["vendre", "alleger", "renforcer", "conserver", "surveiller"] as const;
export type TechnicalVerdict = (typeof TECHNICAL_VERDICTS)[number];
export type VerdictRule =
  | "stop"
  | "trendDown"
  | "belowLong"
  | "weight"
  | "overbought"
  | "buySignal"
  | "uptrend"
  | "missing"
  | "none";
export type StopKind = "trailing" | "manualStop";
export type PeriodKey = "1" | "3" | "6" | "12";
export type RelativePeriodKey = Exclude<PeriodKey, "1">;

export interface TechnicalRules {
  short_average_days: number;
  long_average_days: number;
  volume_days: number;
  atr_days: number;
  analysis_rsi_threshold: number;
  analysis_extension_percent: number;
  sell_weight_percent: number;
}

export interface PositionFigures {
  averageCost: number;
  gainPercent: number | null;
  weightPercent: number | null;
  stop: number | null;
  stopKind: StopKind | null;
  /** Percentage from the stop to the latest close; negative means the close is below it. */
  stopDistancePercent: number | null;
  target: number | null;
  sellSignals: SaleKind[];
  activeBuySignal: SignalType | null;
  nextEarningsOn: string | null;
}

export interface TechnicalFigures {
  symbol: string;
  name: string;
  currency: string;
  close: number;
  closeOn: string;
  shortAverage: number | null;
  longAverage: number | null;
  shortGap: number | null;
  longGap: number | null;
  longSlope20: number | null;
  rsi14: number | null;
  performance: Record<PeriodKey, number | null>;
  relative: Record<RelativePeriodKey, number | null>;
  benchmark: {
    name: string;
    close: number | null;
    longAverage: number | null;
    aboveLong: boolean | null;
  };
  high52: number | null;
  high52Distance: number | null;
  low52: number | null;
  low52Distance: number | null;
  support20: number | null;
  support60: number | null;
  resistance20: number | null;
  resistance60: number | null;
  atr14: number | null;
  atrPercent: number | null;
  volume: number | null;
  volumeAverage50: number | null;
  volumeRatio: number | null;
  limits: {
    rsi: number;
    extensionPercent: number;
    weightPercent: number;
  };
  position: PositionFigures;
}

export interface Verdict {
  value: TechnicalVerdict;
  rule: VerdictRule;
}

export interface TechnicalComment {
  situation: string;
  levels: string;
  performance: string;
  strength: string;
  /** Three concrete points, separated by line breaks. */
  watch: string;
}

export interface TechnicalAnalysis {
  id: string;
  ticker: string;
  currency: string;
  opened_on: string;
  symbol: string;
  name: string;
  verdict: TechnicalVerdict;
  rule: VerdictRule;
  figures: TechnicalFigures;
  comment: TechnicalComment | null;
  language: "fr" | "en" | "es";
  analyzed_on: string;
  settings_version: number;
  created_at: string;
}

/** Wilder's RSI on daily closes. Null until there are at least 14 changes. */
export function rsi14(bars: Bar[], days = 14): number | null {
  if (bars.length < days + 1) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= days; i += 1) {
    const change = bars[i]!.close - bars[i - 1]!.close;
    gains += Math.max(0, change);
    losses += Math.max(0, -change);
  }
  let averageGain = gains / days;
  let averageLoss = losses / days;
  for (let i = days + 1; i < bars.length; i += 1) {
    const change = bars[i]!.close - bars[i - 1]!.close;
    averageGain = (averageGain * (days - 1) + Math.max(0, change)) / days;
    averageLoss = (averageLoss * (days - 1) + Math.max(0, -change)) / days;
  }
  if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
  if (averageGain === 0) return 0;
  return 100 - 100 / (1 + averageGain / averageLoss);
}

/** Close-to-close performance over calendar months, null when the history starts too late. */
export function periodPerformance(bars: Bar[], months: number): number | null {
  const last = bars.at(-1);
  if (!last || last.close <= 0) return null;
  const target = new Date(`${last.date}T00:00:00Z`);
  target.setUTCMonth(target.getUTCMonth() - months);
  const targetDay = target.toISOString().slice(0, 10);
  if (bars[0]!.date > targetDay) return null;
  const base = bars.find((bar) => bar.date >= targetDay);
  if (!base || base.close <= 0 || base.date === last.date) return null;
  return (last.close / base.close - 1) * 100;
}

/** High and low of the last sessions, using the actual highs and lows rather than closes. */
export function windowLevels(bars: Bar[], days: number) {
  const window = bars.slice(-days);
  if (window.length < days) return { high: null, low: null };
  return {
    high: Math.max(...window.map((bar) => bar.high)),
    low: Math.min(...window.map((bar) => bar.low)),
  };
}

const distance = (close: number, level: number | null): number | null =>
  level !== null && level > 0 ? (close / level - 1) * 100 : null;

/** The deterministic verdict. The first true rule wins; the AI never changes it. */
export function technicalVerdict(figures: TechnicalFigures): Verdict {
  const { close, shortAverage, longAverage, position } = figures;
  if (position.stop !== null && close < position.stop) return { value: "vendre", rule: "stop" };
  if (
    longAverage !== null &&
    shortAverage !== null &&
    close < longAverage &&
    shortAverage < longAverage
  )
    return { value: "vendre", rule: "trendDown" };
  if (shortAverage === null || longAverage === null) return { value: "surveiller", rule: "missing" };
  if (close < longAverage) return { value: "alleger", rule: "belowLong" };
  if (
    position.weightPercent !== null &&
    position.weightPercent > figures.limits.weightPercent
  )
    return { value: "alleger", rule: "weight" };
  if (
    figures.rsi14 !== null &&
    figures.rsi14 > figures.limits.rsi &&
    figures.shortGap !== null &&
    figures.shortGap > figures.limits.extensionPercent
  )
    return { value: "alleger", rule: "overbought" };
  if (
    position.activeBuySignal !== null &&
    close > longAverage &&
    shortAverage > longAverage &&
    figures.benchmark.aboveLong === true &&
    position.weightPercent !== null &&
    position.weightPercent < figures.limits.weightPercent
  )
    return { value: "renforcer", rule: "buySignal" };
  if (close > longAverage && shortAverage > longAverage) return { value: "conserver", rule: "uptrend" };
  return { value: "surveiller", rule: "none" };
}

/** All displayed numbers are computed here, before any AI wording is requested. */
export function computeTechnicalFigures(input: {
  symbol: string;
  name: string;
  currency: string;
  bars: Bar[];
  benchmarkName: string;
  benchmarkBars: Bar[] | null;
  rules: TechnicalRules;
  position: Omit<PositionFigures, "gainPercent" | "stopDistancePercent"> & { stopKind: StopKind | null };
}): { figures: TechnicalFigures; verdict: Verdict } {
  const { bars, rules } = input;
  const last = bars.at(-1);
  if (!last) throw new Error("Technical analysis needs at least one daily close");
  const close = last.close;
  const shortAverage = movingAverage(bars, rules.short_average_days);
  const longAverage = movingAverage(bars, rules.long_average_days);
  const longBefore = movingAverage(bars, rules.long_average_days, 20);
  const atr = averageTrueRange(bars, rules.atr_days);
  const year = windowLevels(bars, 252);
  const twenty = windowLevels(bars, 20);
  const sixty = windowLevels(bars, 60);
  const volumeAverage = mean(bars.slice(-rules.volume_days).map((bar) => bar.volume));
  const benchmarkLast = input.benchmarkBars?.at(-1) ?? null;
  const benchmarkLong = input.benchmarkBars
    ? movingAverage(input.benchmarkBars, rules.long_average_days)
    : null;
  const performance = {
    "1": periodPerformance(bars, 1),
    "3": periodPerformance(bars, 3),
    "6": periodPerformance(bars, 6),
    "12": periodPerformance(bars, 12),
  };
  const relative = {
    "3": relativePerformance(bars, input.benchmarkBars, 3),
    "6": relativePerformance(bars, input.benchmarkBars, 6),
    "12": relativePerformance(bars, input.benchmarkBars, 12),
  };
  const figures: TechnicalFigures = {
    symbol: input.symbol,
    name: input.name,
    currency: input.currency,
    close,
    closeOn: last.date,
    shortAverage,
    longAverage,
    shortGap: shortAverage === null ? null : distance(close, shortAverage),
    longGap: longAverage === null ? null : distance(close, longAverage),
    longSlope20:
      longAverage !== null && longBefore !== null && longBefore !== 0
        ? (longAverage / longBefore - 1) * 100
        : null,
    rsi14: rsi14(bars),
    performance,
    relative,
    benchmark: {
      name: input.benchmarkName,
      close: benchmarkLast?.close ?? null,
      longAverage: benchmarkLong,
      aboveLong:
        benchmarkLast !== null && benchmarkLong !== null ? benchmarkLast.close >= benchmarkLong : null,
    },
    high52: year.high,
    high52Distance: distance(close, year.high),
    low52: year.low,
    low52Distance: distance(close, year.low),
    support20: twenty.low,
    support60: sixty.low,
    resistance20: twenty.high,
    resistance60: sixty.high,
    atr14: atr,
    atrPercent: atr !== null && close > 0 ? (atr / close) * 100 : null,
    volume: last.volume,
    volumeAverage50: volumeAverage,
    volumeRatio: volumeAverage !== null && volumeAverage > 0 ? last.volume / volumeAverage : null,
    limits: {
      rsi: rules.analysis_rsi_threshold,
      extensionPercent: rules.analysis_extension_percent,
      weightPercent: rules.sell_weight_percent,
    },
    position: {
      ...input.position,
      gainPercent: input.position.averageCost > 0 ? (close / input.position.averageCost - 1) * 100 : null,
      stopDistancePercent: input.position.stop === null ? null : distance(close, input.position.stop),
    },
  };
  return { figures, verdict: technicalVerdict(figures) };
}

function relativePerformance(bars: Bar[], benchmark: Bar[] | null, months: number) {
  if (!benchmark) return null;
  const own = periodPerformance(bars, Number(months));
  const other = periodPerformance(benchmark, Number(months));
  return own !== null && other !== null ? own - other : null;
}
