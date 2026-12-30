import type { Valuation, ValuedPosition } from "@/lib/portfolio/compute";
import type { Sector } from "@/lib/sectors";

export interface Slice<K extends string> {
  key: K;
  valueEur: number;
  /** Percent of the whole portfolio. */
  share: number;
}

/** Parts of the total for each value of `keyOf`, largest first. */
function slices<K extends string>(
  { positions, totalEur }: Valuation,
  keyOf: (p: ValuedPosition) => K,
  extra: Partial<Record<K, number>>,
): Slice<K>[] {
  const sums = new Map<K, number>(Object.entries(extra) as [K, number][]);
  for (const p of positions) sums.set(keyOf(p), (sums.get(keyOf(p)) ?? 0) + (p.valueEur ?? 0));
  return [...sums]
    .filter(([, valueEur]) => Math.abs(valueEur) >= 0.005)
    .map(([key, valueEur]) => ({
      key,
      valueEur,
      share: totalEur ? (valueEur / totalEur) * 100 : 0,
    }))
    .sort((a, b) => b.valueEur - a.valueEur);
}

export interface Breakdowns {
  currency: Slice<string>[];
  market: Slice<"us" | "europe" | "cash">[];
  sector: Slice<Sector | "unknown" | "cash">[];
  /** Weight of the five largest positions together. */
  topFive: number;
}

/** Every breakdown counts the cash, so that each one adds up to 100 %. */
export function breakdowns(
  valuation: Valuation,
  cash: Record<string, number>,
  usdRate: number,
  sectorOf: (p: ValuedPosition) => Sector | null,
): Breakdowns {
  const cashEur = Object.fromEntries(
    Object.entries(cash).map(([c, v]) => [c, c === "USD" ? v / usdRate : v]),
  );
  return {
    currency: slices(valuation, (p) => p.currency, cashEur),
    market: slices<"us" | "europe" | "cash">(valuation, (p) => (p.currency === "USD" ? "us" : "europe"), {
      cash: valuation.cashEur,
    }),
    sector: slices<Sector | "unknown" | "cash">(valuation, (p) => sectorOf(p) ?? "unknown", { cash: valuation.cashEur }),
    topFive: valuation.positions.slice(0, 5).reduce((sum, p) => sum + (p.weight ?? 0), 0),
  };
}
