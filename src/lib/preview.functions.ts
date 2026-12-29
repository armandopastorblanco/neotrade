import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { preferencesSchema, readPreferences, type Preferences } from "@/lib/preferences";
import { isScanned, passesFilters, replaySignals } from "@/lib/scan/evaluate";
import { BENCHMARKS } from "@/lib/scan/exchanges";
import type { Bar } from "@/lib/scan/indicators";
import { readFacts, unpackBars } from "@/lib/scan/market-data";

const DAY = 86_400_000;
const WINDOW_DAYS = 30;
/** Prices older than this say nothing about the last 30 days. */
const FRESH_DAYS = 7;
const PAGE = 50;

const keyOf = (s: { symbol: string; exchange: string }) => `${s.exchange}:${s.symbol}`;
const isoDay = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 10);

export interface SettingsPreview {
  current: number;
  next: number;
  /** Stocks the new settings scan, and how many of them have no recent prices to replay. */
  scanned: number;
  missing: number;
}

/** Replays the rules on the prices of the last 30 days, with the saved settings and with new ones. */
export const previewSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: Preferences) => preferencesSchema.parse(d))
  .handler(async ({ data: draft, context: { supabase } }): Promise<SettingsPreview> => {
    const funds = Object.values(BENCHMARKS);
    const [settings, universe, indices] = await Promise.all([
      supabase.from("settings").select("*").single(),
      supabase.from("universe").select("symbol, exchange, asset_type, benchmark").limit(1000),
      supabase
        .from("market_data")
        .select("symbol, exchange, bars")
        .in(
          "symbol",
          funds.map((f) => f.symbol),
        ),
    ]);
    if (settings.error) throw settings.error;
    if (universe.error) throw universe.error;
    if (indices.error) throw indices.error;

    const next: Preferences = draft;
    const saved = readPreferences(settings.data);
    const indexBars = new Map<string, Bar[]>(
      indices.data.map((row) => [keyOf(row), unpackBars(row.bars)]),
    );
    const stocks = new Map(universe.data.map((s) => [keyOf(s), s]));
    const scanned = universe.data.filter((s) => isScanned(s, next)).length;
    const result: SettingsPreview = { current: 0, next: 0, scanned, missing: scanned };
    const since = isoDay(WINDOW_DAYS);

    // Page by page: a year of prices for every stock at once would be heavy.
    for (let from = 0; ;) {
      const { data: rows, error } = await supabase
        .from("market_data")
        .select("*")
        .gte("bars_on", isoDay(FRESH_DAYS))
        .order("symbol")
        .order("exchange")
        .range(from, from + PAGE - 1);
      if (error) throw error;
      if (rows.length === 0) return result;
      from += rows.length;
      for (const row of rows) {
        const stock = stocks.get(keyOf(row));
        if (!stock) continue;
        if (isScanned(stock, next)) result.missing -= 1;
        const facts = readFacts(stock, row);
        const fund = BENCHMARKS[stock.benchmark];
        const index = (fund && indexBars.get(keyOf(fund))) ?? null;
        const bars = unpackBars(row.bars);
        const count = (p: Preferences) =>
          passesFilters(facts, p) ? replaySignals(bars, index, p, since).length : 0;
        result.current += count(saved);
        result.next += count(next);
      }
    }
  });
