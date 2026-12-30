import { isSameCompany } from "@/lib/company-name";
import { finnhubSymbol, plainSymbol } from "@/lib/finnhub-symbol";

/** Latest analysis of a stock, with the score of the one before. */
export interface LatestReport {
  symbol: string;
  name: string;
  score: number | null;
  previousScore: number | null;
  date: string;
}

const firstWord = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .match(/[A-Z0-9]+/)?.[0];

/** "Apple" is "Apple Inc.", and "LVMH" is "LVMH Moët Hennessy". */
export const looksLike = (a: string, b: string) =>
  isSameCompany(a, b) || (firstWord(a) !== undefined && firstWord(a) === firstWord(b));

/**
 * Symbol to analyse for a watched stock, such as "MC.PA" for "MC". The watchlist has no market, and
 * the same letters mean another company in New York: a name that disagrees is never overruled.
 */
export function analysisSymbol(
  item: { symbol: string; name: string | null },
  reports: Pick<LatestReport, "symbol" | "name">[],
  universe: { symbol: string; name: string; exchange: string }[],
): string {
  const { name } = item;
  const candidates = [
    ...reports.filter((r) => r.symbol === item.symbol || plainSymbol(r.symbol) === item.symbol),
    ...universe
      .filter((u) => u.symbol === item.symbol)
      .map((u) => ({ symbol: finnhubSymbol(u.symbol, u.exchange), name: u.name })),
  ];
  if (name) return candidates.find((c) => looksLike(c.name, name))?.symbol ?? item.symbol;
  const symbols = new Set(candidates.map((c) => c.symbol));
  return symbols.size === 1 ? (candidates[0]?.symbol ?? item.symbol) : item.symbol;
}

/** Whether the score rose or fell since the previous analysis, null when it cannot be said. */
export function scoreTrend(report: Pick<LatestReport, "score" | "previousScore">) {
  const { score, previousScore } = report;
  if (score === null || previousScore === null || score === previousScore) return null;
  return score > previousScore ? "up" : "down";
}

export const WATCHLIST_SORTS = ["added", "score", "analysis"] as const;
export type WatchlistSort = (typeof WATCHLIST_SORTS)[number];

/** Sorts, then keeps the scores from `minimum` up. What was never analysed or rated comes last. */
export function arrangeWatchlist<
  T extends { id: string; created_at: string; report: LatestReport | null },
>(rows: T[], sort: WatchlistSort, ascending: boolean, minimum: number): T[] {
  const valueOf = (row: T): number | null => {
    if (sort === "added") return Date.parse(row.created_at);
    if (sort === "score") return row.report?.score ?? null;
    return row.report ? Date.parse(row.report.date) : null;
  };
  return rows
    .filter((row) => minimum === 0 || (row.report?.score ?? 0) >= minimum)
    .sort((a, b) => {
      const [x, y] = [valueOf(a), valueOf(b)];
      if (x === null || y === null)
        return Number(x === null) - Number(y === null) || a.id.localeCompare(b.id);
      return (ascending ? x - y : y - x) || a.id.localeCompare(b.id);
    });
}
