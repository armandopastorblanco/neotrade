import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { nextEarnings } from "@/lib/scan/earnings.server";
import { BENCHMARKS } from "@/lib/scan/exchanges";
import { signalOutcome } from "@/lib/scan/indicators";
import {
  detectSignal,
  earningsAreSoon,
  hasHistory,
  historyDays,
  marketIsUp,
  type RuleSettings,
} from "@/lib/scan/rules";
import { SIGNAL_HORIZON, signalThesis } from "@/lib/scan/signal-text";
import { fetchDailyBars } from "@/lib/scan/twelve-data.server";
import type { Direction } from "@/lib/trading";

/** Twelve Data's free plan allows 8 readings a minute, and every paid plan allows more. */
const BATCH_SIZE = 8;
const BATCH_PAUSE_MS = 61_000;
/** Just under the free plan's 800 readings a day, which the indices share. */
const MAX_STOCKS = 790;

interface Stock {
  id: string;
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  benchmark: string;
}
interface Batch {
  id: string;
  stocks: Stock[];
}
export interface ScanPlan {
  day: string;
  rules: RuleSettings;
  benchmarks: string[];
  batches: Batch[];
}
/** Whether each index is above its long average, or null when it could not be read. */
export type Trends = Record<string, boolean | null>;

const keyOf = (s: { symbol: string; exchange: string | null }) => `${s.exchange}:${s.symbol}`;

function twelveDataKey(): string {
  const key = process.env["TWELVE_DATA_API_KEY"];
  if (!key) throw new Error("The Twelve Data API key is missing from the project's secrets.");
  return key;
}

export async function loadPlan(): Promise<ScanPlan> {
  const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const [stocks, settings, active] = await Promise.all([
    supabaseAdmin
      .from("universe")
      .select("id, symbol, name, exchange, currency, benchmark")
      .order("currency", { ascending: false })
      .order("id")
      .limit(MAX_STOCKS),
    supabaseAdmin.from("scan_settings").select("*").single(),
    supabaseAdmin
      .from("opportunities")
      .select("id, symbol, exchange")
      .not("signal_type", "is", null)
      .is("closed_on", null)
      .limit(1000),
  ]);
  if (stocks.error) throw stocks.error;
  if (settings.error) throw settings.error;
  if (active.error) throw active.error;

  const known = new Set(stocks.data.map(keyOf));
  const orphans = active.data.filter((o) => !known.has(keyOf(o))).map((o) => o.id);
  if (orphans.length > 0) {
    const { error } = await supabaseAdmin
      .from("opportunities")
      .update({ closed_on: day, close_reason: "retire" })
      .in("id", orphans);
    if (error) throw error;
  }

  const { id: _id, updated_at: _updated, ...rules } = settings.data;
  const batches: Batch[] = [];
  for (let i = 0; i < stocks.data.length; i += BATCH_SIZE) {
    const chunk = stocks.data.slice(i, i + BATCH_SIZE);
    batches.push({ id: chunk[0]?.id ?? "", stocks: chunk });
  }
  const benchmarks = [...new Set(stocks.data.map((s) => s.benchmark))];
  return { day, rules, benchmarks, batches };
}

export async function readTrends(plan: ScanPlan): Promise<Trends> {
  const trends: Trends = {};
  for (const name of plan.benchmarks) {
    const fund = BENCHMARKS[name];
    const answer = fund && (await fetchDailyBars(fund, twelveDataKey(), historyDays(plan.rules)));
    trends[name] = answer && "bars" in answer ? marketIsUp(answer.bars, plan.rules) : null;
  }
  return trends;
}

export async function scanBatch(
  batch: Batch,
  scan: { day: string; rules: RuleSettings; trends: Trends },
): Promise<{ read: number; signals: number }> {
  await new Promise((resolve) => setTimeout(resolve, BATCH_PAUSE_MS));
  const total = { read: 0, signals: 0 };
  for (const stock of batch.stocks) {
    const { error, signal, lastBar } = await scanStock(stock, scan);
    if (!error) total.read += 1;
    if (signal) total.signals += 1;
    const { error: saveError } = await supabaseAdmin
      .from("universe")
      .update({ last_error: error, ...(lastBar && { last_bar_on: lastBar }) })
      .eq("id", stock.id);
    if (saveError) throw saveError;
  }
  return total;
}

async function scanStock(
  stock: Stock,
  { day, rules, trends }: { day: string; rules: RuleSettings; trends: Trends },
): Promise<{ error: string | null; signal: boolean; lastBar?: string | undefined }> {
  const answer = await fetchDailyBars(stock, twelveDataKey(), historyDays(rules));
  if ("error" in answer) return { error: answer.error, signal: false };
  const { bars } = answer;
  const lastBar = bars.at(-1)?.date;
  // A public holiday can leave Friday as the latest day: never republish its old signal Tuesday.
  const expectedDay = new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);

  const { data: active, error } = await supabaseAdmin
    .from("opportunities")
    .select("id, direction, entry_price, stop_price, target_price, published_on")
    .eq("symbol", stock.symbol)
    .eq("exchange", stock.exchange)
    .not("signal_type", "is", null)
    .is("closed_on", null);
  if (error) throw error;
  for (const signal of active) {
    const outcome = signalOutcome({ ...signal, direction: signal.direction as Direction }, bars);
    if (!outcome) continue;
    const { error: closeError } = await supabaseAdmin
      .from("opportunities")
      .update({ closed_on: outcome.date, close_reason: outcome.reason })
      .eq("id", signal.id);
    if (closeError) throw closeError;
  }

  if (!hasHistory(bars, rules)) return { error: "history", signal: false, lastBar };
  const marketUp = trends[stock.benchmark] ?? null;
  if (marketUp === null) return { error: "benchmark", signal: false, lastBar };
  const signal = marketUp && lastBar === expectedDay ? detectSignal(bars, rules) : null;
  if (!signal) return { error: null, signal: false, lastBar };

  const thesis = signalThesis(signal, rules);
  const earningsOn = await nextEarnings(stock, day);
  const { error: insertError } = await supabaseAdmin.from("opportunities").insert({
    symbol: stock.symbol,
    name: stock.name,
    exchange: stock.exchange,
    currency: stock.currency,
    asset_type: "action",
    direction: "achat",
    signal_type: signal.type,
    entry_price: signal.entry_price,
    stop_price: Number(signal.stop_price.toFixed(4)),
    target_price: Number(signal.target_price.toFixed(4)),
    published_on: day,
    next_earnings_on: earningsOn,
    earnings_soon: earningsAreSoon(earningsOn, day, rules),
    thesis: thesis.fr,
    thesis_en: thesis.en,
    thesis_es: thesis.es,
    horizon: SIGNAL_HORIZON.fr,
    horizon_en: SIGNAL_HORIZON.en,
    horizon_es: SIGNAL_HORIZON.es,
  });
  // 23505: the same signal is already active, which the database refuses to duplicate.
  if (insertError && insertError.code !== "23505") throw insertError;
  return { error: null, signal: !insertError, lastBar };
}
