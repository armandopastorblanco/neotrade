import type { Preferences } from "@/lib/preferences";
import { mean, type Bar } from "@/lib/scan/indicators";
import { readRules } from "@/lib/scan/rules";

export type Market = "us" | "europe";
export function preselect(bars: Bar[], market: Market, p: Preferences) {
  const reading = readRules(bars, p);
  const last = bars.at(-1);
  if (!reading?.trend || !last || last.close <= p.preselection_min_price || bars.length < 252)
    return null;
  const liquidity = mean(bars.slice(-50).map((b) => b.volume)) * last.close;
  const threshold = market === "us" ? p.preselection_us_liquidity : p.preselection_europe_liquidity;
  if (liquidity <= threshold) return null;
  const high = Math.max(...bars.slice(-252).map((b) => b.high));
  const nearAverage = Math.abs(last.close / reading.shortAverage - 1) * 100;
  const nearHigh = Math.abs(last.close / high - 1) * 100;
  if (Math.min(nearAverage, nearHigh) >= p.preselection_distance_percent) return null;
  return { liquidity, reason: nearAverage <= nearHigh ? "average" : "high" };
}
/** Existing readings get priority; the same ticker/exchange consumes just one reading. */
export function readingBudget<T extends { symbol: string; exchange: string }>(
  fixed: T[],
  candidates: T[],
  used: number,
  limit = 800,
  reserve = 10,
) {
  const key = (s: T) => `${s.exchange}:${s.symbol}`;
  const known = new Set(fixed.map(key));
  const extra = candidates.filter((c) => !known.has(key(c)) && !!known.add(key(c)));
  let slots = Math.max(0, limit - used - reserve);
  let fixedDeferred = 0;
  const baseKeys = new Set<string>();
  const fixedAccepted = fixed.filter((s) => {
    if (baseKeys.has(key(s))) return false;
    baseKeys.add(key(s));
    if (!["XNAS", "XNYS"].includes(s.exchange)) return true;
    if (slots <= 0) {
      fixedDeferred += 1;
      return false;
    }
    slots -= 1;
    return true;
  });
  const fixedUs = fixedAccepted.filter((s) => ["XNAS", "XNYS"].includes(s.exchange)).length;
  let remaining = slots;
  let reduced = 0;
  const accepted = extra.filter((c) => {
    if (!["XNAS", "XNYS"].includes(c.exchange)) return true;
    if (remaining <= 0) {
      reduced += 1;
      return false;
    }
    remaining -= 1;
    return true;
  });
  return {
    accepted,
    reduced,
    fixedAccepted,
    fixedDeferred,
    plannedUs: fixedUs + accepted.filter((s) => ["XNAS", "XNYS"].includes(s.exchange)).length,
  };
}
