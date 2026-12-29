import type { Lang } from "@/lib/i18n";

export type AssetType = "action" | "etf" | "crypto";
export type Direction = "achat" | "vente";
export type OpportunityStatus = "nouvelle" | "suivie" | "ignoree";
/** Kind of signal the stock scan publishes. */
export type SignalType = "repli" | "cassure";
export type Emotion =
  "calme" | "confiant" | "hesitant" | "stresse" | "euphorique" | "frustre" | "fomo";

export const ASSET_TYPES: AssetType[] = ["action", "etf", "crypto"];
export const DIRECTIONS: Direction[] = ["achat", "vente"];
export const CURRENCIES = ["EUR", "USD", "CHF", "GBP"] as const;
export const EMOTIONS: Emotion[] = [
  "calme",
  "confiant",
  "hesitant",
  "stresse",
  "euphorique",
  "frustre",
  "fomo",
];

/**
 * Reads a typed number: "1 250,50", "1,250.50" or "1.250,50". A lone separator is a decimal one,
 * except where the language uses it for thousands: "1,250" in English, "1.250" in Spanish.
 */
export function parseDecimal(input: string, lang: Lang): number | null {
  let text = input.replace(/[\s\u00a0\u202f]/g, "");
  const thousands = lang === "en" ? "," : lang === "es" ? "." : null;
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    text = text.replaceAll(lastComma > lastDot ? "." : ",", "");
  } else if (thousands && /^[1-9]\d{0,2}([.,]\d{3})+$/.test(text) && text.includes(thousands)) {
    text = text.replaceAll(thousands, "");
  }
  text = text.replace(",", ".");
  if (!/^\d*\.?\d+$|^\d+\.$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export interface Levels {
  entry_price: number;
  stop_price: number;
  target_price: number;
}

export function riskReward({ entry_price, stop_price, target_price }: Levels): number {
  return Math.abs(target_price - entry_price) / Math.abs(entry_price - stop_price);
}

export interface PositionInput {
  capital: number;
  riskPercent: number;
  entry: number;
  stop: number;
  wholeUnits: boolean;
  /** How much of the prices' currency one unit of the capital's currency buys. */
  rate?: number;
}

export interface PositionResult {
  size: number;
  maxRisk: number;
  actualRisk: number;
  value: number;
  direction: Direction;
}

/**
 * Size so that hitting the stop never loses more than riskPercent of the capital. Amounts come
 * back in the capital's currency.
 */
export function positionSize(input: PositionInput): PositionResult | null {
  const { capital, riskPercent, entry, stop, wholeUnits, rate = 1 } = input;
  const distance = Math.abs(entry - stop) / rate;
  if (!(rate > 0) || capital <= 0 || riskPercent <= 0 || entry <= 0 || stop <= 0 || distance === 0)
    return null;
  const maxRisk = (capital * riskPercent) / 100;
  const step = wholeUnits ? 1 : 1e6;
  // The tiny factor absorbs binary rounding (999.9999999 must give 1000), never a real unit.
  const size = Math.floor((maxRisk / distance) * step * (1 + 1e-10)) / step;
  return {
    size,
    maxRisk,
    actualRisk: size * distance,
    value: (size * entry) / rate,
    direction: stop < entry ? "achat" : "vente",
  };
}

export interface TradeLike {
  id: string;
  symbol: string;
  direction: Direction;
  entry_price: number;
  exit_price: number | null;
  stop_price: number | null;
  size: number;
  opened_on: string;
  closed_on: string | null;
  created_at: string;
}

const sideOf = (direction: Direction) => (direction === "achat" ? 1 : -1);

/** Realised result, or null while the trade is open. */
export function tradePnl(
  trade: Pick<TradeLike, "direction" | "entry_price" | "exit_price" | "size">,
): number | null {
  if (trade.exit_price === null) return null;
  return (trade.exit_price - trade.entry_price) * trade.size * sideOf(trade.direction);
}

/** What the open trade loses if its stop is hit. Zero once the stop protects the entry. */
export function openRisk(
  trade: Pick<TradeLike, "direction" | "entry_price" | "stop_price" | "size">,
): number | null {
  if (trade.stop_price === null) return null;
  return Math.max(0, (trade.entry_price - trade.stop_price) * sideOf(trade.direction)) * trade.size;
}

export interface TradeStats {
  closedCount: number;
  openCount: number;
  realized: number;
  winRate: number | null;
  averageGain: number | null;
  averageLoss: number | null;
  /** Largest fall from a peak, as a positive amount. */
  drawdown: number;
  /** Same fall relative to its peak; null when no starting capital is set. */
  drawdownPercent: number | null;
  /** Capital after each closed trade, starting capital first. */
  equity: number[];
}

const average = (values: number[]) =>
  values.length === 0 ? null : values.reduce((sum, v) => sum + v, 0) / values.length;

function closedInOrder<T extends TradeLike>(trades: T[]): { trade: T; pnl: number }[] {
  return trades
    .flatMap((trade) => {
      const pnl = tradePnl(trade);
      return pnl === null ? [] : [{ trade, pnl }];
    })
    .sort(
      (a, b) =>
        (a.trade.closed_on ?? "").localeCompare(b.trade.closed_on ?? "") ||
        a.trade.created_at.localeCompare(b.trade.created_at),
    );
}

export function computeStats(trades: TradeLike[], startingCapital: number): TradeStats {
  const pnls = closedInOrder(trades).map((c) => c.pnl);
  const wins = pnls.filter((p) => p > 0);
  const losses = pnls.filter((p) => p < 0);

  const equity = [startingCapital];
  let current = startingCapital;
  let peak = startingCapital;
  let drawdown = 0;
  let ratio = 0;
  for (const pnl of pnls) {
    current += pnl;
    equity.push(current);
    peak = Math.max(peak, current);
    const fall = peak - current;
    if (startingCapital > 0 ? fall / peak > ratio : fall > drawdown) {
      drawdown = fall;
      ratio = startingCapital > 0 ? fall / peak : 0;
    }
  }

  return {
    closedCount: pnls.length,
    openCount: trades.length - pnls.length,
    realized: pnls.reduce((sum, p) => sum + p, 0),
    winRate: pnls.length === 0 ? null : (wins.length / pnls.length) * 100,
    averageGain: average(wins),
    averageLoss: average(losses),
    drawdown,
    drawdownPercent: startingCapital > 0 ? ratio * 100 : null,
    equity,
  };
}

/** Data only: the page that shows an alert writes its text in the current language. */
export type Alert = { id: string; date: string } & (
  | { kind: "opportunite"; symbol: string; opportunityId: string }
  | { kind: "stop"; symbol: string }
  | { kind: "risque"; symbol: string; share: number; limit: number }
  | { kind: "serie"; count: number }
);

export interface AlertInput {
  opportunities: {
    id: string;
    symbol: string;
    asset_type: AssetType;
    published_on: string;
    status: OpportunityStatus;
  }[];
  watchlist: { symbol: string; asset_type: AssetType }[];
  trades: TradeLike[];
  capital: number;
  riskPercent: number;
}

export const LOSING_STREAK = 3;

export function computeAlerts(input: AlertInput): Alert[] {
  const { opportunities, watchlist, trades, capital, riskPercent } = input;
  const alerts: Alert[] = [];

  const watched = new Set(watchlist.map((w) => `${w.asset_type}:${w.symbol}`));
  for (const o of opportunities) {
    if (o.status !== "nouvelle" || !watched.has(`${o.asset_type}:${o.symbol}`)) continue;
    alerts.push({
      id: `opportunite-${o.id}`,
      kind: "opportunite",
      symbol: o.symbol,
      opportunityId: o.id,
      date: o.published_on,
    });
  }

  for (const t of trades) {
    if (t.exit_price !== null) continue;
    const risk = openRisk(t);
    if (risk === null) {
      alerts.push({
        id: `stop-${t.id}`,
        kind: "stop",
        symbol: t.symbol,
        date: t.opened_on,
      });
      continue;
    }
    const share = capital > 0 ? (risk / capital) * 100 : 0;
    if (share > riskPercent + 1e-6) {
      alerts.push({
        id: `risque-${t.id}`,
        kind: "risque",
        symbol: t.symbol,
        share,
        limit: riskPercent,
        date: t.opened_on,
      });
    }
  }

  const closed = closedInOrder(trades);
  let streak = 0;
  while (streak < closed.length && (closed[closed.length - 1 - streak]?.pnl ?? 0) < 0) streak++;
  if (streak >= LOSING_STREAK) {
    alerts.push({
      id: "serie",
      kind: "serie",
      count: streak,
      date: closed[closed.length - 1]?.trade.closed_on ?? "",
    });
  }

  return alerts.sort((a, b) => b.date.localeCompare(a.date));
}
