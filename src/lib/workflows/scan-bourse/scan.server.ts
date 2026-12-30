import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { readCompany } from "@/lib/company.server";
import { FinnhubError } from "@/lib/finnhub.server";
import { europeanCountry, finnhubSymbol } from "@/lib/finnhub-symbol";
import { parisNow } from "@/lib/format";
import { readPreferences, type Preferences } from "@/lib/preferences";
import { nextEarnings } from "@/lib/scan/earnings.server";
import { isScanned, passesFilters, ratingOf, type StockFacts } from "@/lib/scan/evaluate";
import { BENCHMARKS } from "@/lib/scan/exchanges";
import { signalOutcome, type Bar } from "@/lib/scan/indicators";
import { packBars, readFacts, unpackBars } from "@/lib/scan/market-data";
import {
  detectSignal,
  earningsAreSoon,
  hasHistory,
  historyDays,
  marketAllows,
} from "@/lib/scan/rules";
import { SIGNAL_HORIZON, signalThesis } from "@/lib/scan/signal-text";
import { fetchDailyBars } from "@/lib/scan/daily-bars.server";
import { sectorOf } from "@/lib/sectors";
import type { Direction } from "@/lib/trading";
import { YahooUnavailable } from "@/lib/yahoo.server";

/** Twelve Data's free plan allows 8 readings a minute, and every paid plan allows more. */
const BATCH_SIZE = 8;
const BATCH_PAUSE_MS = 61_000;
/** Just under the free plan's 800 readings a day, which the indices share. */
const MAX_STOCKS = 790;
/** Trading days on top of what the rules need, so that the settings can replay a month. */
const REPLAY_DAYS = 30;
const FIGURES_DAYS = 7;
/** European figures come from annual reports, which are long to read and change once a year. */
const REPORT_DAYS = 90;
const DAY = 86_400_000;

interface Stock {
  id: string;
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  benchmark: string;
  asset_type: string;
  lei: string | null;
}
interface Batch {
  id: string;
  stocks: Stock[];
}
/** The settings of one person, with the version every signal of this scan refers to. */
interface Person {
  userId: string;
  version: number;
  preferences: Preferences;
}
export interface ScanPlan {
  day: string;
  /** Trading days to read, enough for everyone's rules. */
  days: number;
  people: Person[];
  benchmarks: string[];
  /** European companies whose figures are missing or too old. */
  companies: Stock[];
  batches: Batch[];
}

const symbolOf = (s: Stock) => finnhubSymbol(s.symbol, s.exchange);
const isEuropean = (s: Stock) => europeanCountry(symbolOf(s)) !== undefined;

const keyOf = (s: { symbol: string; exchange: string | null }) => `${s.exchange}:${s.symbol}`;

function twelveDataKey(): string {
  const key = process.env["TWELVE_DATA_API_KEY"];
  if (!key) throw new Error("The Twelve Data API key is missing from the project's secrets.");
  return key;
}

export async function loadPlan(): Promise<ScanPlan> {
  const { day } = parisNow();
  const [stocks, settings, active, fresh] = await Promise.all([
    supabaseAdmin
      .from("universe")
      .select("id, symbol, name, exchange, currency, benchmark, asset_type, lei")
      .order("currency", { ascending: false })
      .order("id")
      .limit(MAX_STOCKS),
    supabaseAdmin.from("settings").select("*").order("user_id").limit(1000),
    supabaseAdmin
      .from("opportunities")
      .select("id, symbol, exchange")
      .not("signal_type", "is", null)
      .is("closed_on", null)
      .limit(1000),
    supabaseAdmin
      .from("market_data")
      .select("symbol, exchange")
      .gt("fundamentals_until", new Date().toISOString())
      .limit(1000),
  ]);
  if (stocks.error) throw stocks.error;
  if (settings.error) throw settings.error;
  if (active.error) throw active.error;
  if (fresh.error) throw fresh.error;

  const known = new Set(stocks.data.map(keyOf));
  const orphans = active.data.filter((o) => !known.has(keyOf(o))).map((o) => o.id);
  if (orphans.length > 0) {
    const { error } = await supabaseAdmin
      .from("opportunities")
      .update({ closed_on: day, close_reason: "retire" })
      .in("id", orphans);
    if (error) throw error;
  }

  const people = settings.data.map((row) => ({
    userId: row.user_id,
    version: row.version,
    preferences: readPreferences(row),
  }));
  // A market nobody scans is only read where a signal still waits for its stop or its target.
  const waiting = new Set(active.data.map(keyOf));
  const wanted = stocks.data.filter(
    (s) => waiting.has(keyOf(s)) || people.some((p) => isScanned(s, p.preferences)),
  );
  const upToDate = new Set(fresh.data.map(keyOf));
  const companies = wanted.filter(
    (s) => isEuropean(s) && s.asset_type === "action" && !upToDate.has(keyOf(s)),
  );
  const batches: Batch[] = [];
  for (let i = 0; i < wanted.length; i += BATCH_SIZE) {
    const chunk = wanted.slice(i, i + BATCH_SIZE);
    batches.push({ id: chunk[0]?.id ?? "", stocks: chunk });
  }
  return {
    day,
    days: Math.max(250, ...people.map((p) => historyDays(p.preferences))) + REPLAY_DAYS,
    people,
    benchmarks: [...new Set(wanted.map((s) => s.benchmark))],
    companies,
    batches,
  };
}

async function saveBars(stock: { symbol: string; exchange: string }, bars: Bar[]) {
  const { error } = await supabaseAdmin.from("market_data").upsert(
    {
      symbol: stock.symbol,
      exchange: stock.exchange,
      bars: packBars(bars) ?? [],
      bars_on: bars.at(-1)?.date ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "symbol,exchange" },
  );
  if (error) throw error;
}

/** Keeps the prices of the index funds, and returns the indices that could be read. */
export async function readIndices(plan: ScanPlan): Promise<string[]> {
  const read: string[] = [];
  for (const name of plan.benchmarks) {
    const fund = BENCHMARKS[name];
    const answer = fund && (await fetchDailyBars(fund, twelveDataKey(), plan.days));
    if (!fund || !answer || "error" in answer) continue;
    await saveBars(fund, answer.bars);
    read.push(name);
  }
  return read;
}

interface Scan {
  day: string;
  days: number;
  people: Person[];
  readable: string[];
}

export async function scanBatch(
  batch: Batch,
  scan: Scan,
): Promise<{ read: number; signals: number }> {
  await new Promise((resolve) => setTimeout(resolve, BATCH_PAUSE_MS));
  const indices = new Map<string, Bar[]>();
  for (const name of new Set(batch.stocks.map((s) => s.benchmark))) {
    const fund = BENCHMARKS[name];
    if (!fund || !scan.readable.includes(name)) continue;
    const { data, error } = await supabaseAdmin
      .from("market_data")
      .select("bars")
      .eq("symbol", fund.symbol)
      .eq("exchange", fund.exchange)
      .single();
    if (error) throw error;
    indices.set(name, unpackBars(data.bars));
  }

  const total = { read: 0, signals: 0 };
  for (const stock of batch.stocks) {
    const index = indices.get(stock.benchmark) ?? null;
    const { error, signals, lastBar } = await scanStock(stock, index, scan);
    if (!error) total.read += 1;
    total.signals += signals;
    const { error: saveError } = await supabaseAdmin
      .from("universe")
      .update({ last_error: error, ...(lastBar && { last_bar_on: lastBar }) })
      .eq("id", stock.id);
    if (saveError) throw saveError;
  }
  return total;
}

/** Closes every signal of this stock whose stop or target was reached, whoever it belongs to. */
async function closeSignals(stock: Stock, bars: Bar[]) {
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
}

/** Reads a company again and keeps its industry, size and figures for the next scans. */
async function refreshCompany(stock: Stock) {
  const found = await readCompany(symbolOf(stock), stock);
  const company = found?.company;
  const facts = {
    industry: company?.sector ?? null,
    market_cap: company?.marketCap ?? null,
    figures: company?.figures ?? null,
  };
  const days = company?.temporary ? 1 : isEuropean(stock) ? REPORT_DAYS : FIGURES_DAYS;
  const { error } = await supabaseAdmin.from("market_data").upsert(
    {
      symbol: stock.symbol,
      exchange: stock.exchange,
      ...facts,
      fundamentals_at: new Date().toISOString(),
      fundamentals_until: new Date(Date.now() + days * DAY).toISOString(),
    },
    { onConflict: "symbol,exchange" },
  );
  if (error) throw error;
  if (found?.lei && !stock.lei) {
    const { error: leiError } = await supabaseAdmin
      .from("universe")
      .update({ lei: found.lei })
      .eq("id", stock.id);
    if (leiError) throw leiError;
  }
  return facts;
}

/** Reads one European company. A source that does not answer never stops the scan. */
export async function refreshEuropean(stock: Stock): Promise<{ read: boolean }> {
  try {
    const { figures } = await refreshCompany(stock);
    return { read: figures !== null };
  } catch (failure) {
    if (!(failure instanceof YahooUnavailable)) throw failure;
    return { read: false };
  }
}

/** Industry, size and figures of a company. Funds have none. */
export async function companyFacts(stock: Stock): Promise<StockFacts> {
  if (stock.asset_type !== "action") return readFacts(stock, null);
  const { data: saved, error } = await supabaseAdmin
    .from("market_data")
    .select("industry, market_cap, figures, fundamentals_until")
    .eq("symbol", stock.symbol)
    .eq("exchange", stock.exchange)
    .maybeSingle();
  if (error) throw error;
  // European companies have their own step, because four annual reports take long to download.
  if (isEuropean(stock) || (saved?.fundamentals_until ?? "") > new Date().toISOString())
    return readFacts(stock, saved);
  try {
    return readFacts(stock, await refreshCompany(stock));
  } catch (failure) {
    if (!(failure instanceof FinnhubError)) throw failure;
    console.error("Figures unknown", stock.symbol, failure.reason);
    return readFacts(stock, saved); // Old figures are better than none.
  }
}

async function scanStock(
  stock: Stock,
  index: Bar[] | null,
  { day, days, people }: Scan,
  options?: { anyDay?: boolean },
): Promise<{ error: string | null; signals: number; lastBar?: string | undefined }> {
  const answer = await fetchDailyBars(stock, twelveDataKey(), days);
  if ("error" in answer) return { error: answer.error, signals: 0 };
  const { bars } = answer;
  const lastBar = bars.at(-1)?.date;
  await saveBars(stock, bars);
  await closeSignals(stock, bars);
  const facts = await companyFacts(stock);

  const interested = people.filter((p) => isScanned(stock, p.preferences));
  if (interested.length === 0) return { error: null, signals: 0, lastBar };
  const ready = interested.filter((p) => hasHistory(bars, p.preferences));
  if (ready.length === 0) return { error: "history", signals: 0, lastBar };
  if (index === null && ready.every((p) => p.preferences.index_filter))
    return { error: "benchmark", signals: 0, lastBar };

  // A public holiday can leave Friday as the latest day: never republish its old signal Tuesday.
  const expectedDay = new Date(Date.parse(day) - DAY).toISOString().slice(0, 10);
  if (!options?.anyDay && lastBar !== expectedDay) return { error: null, signals: 0, lastBar };

  let signals = 0;
  let earningsOn: string | null | undefined;
  for (const { userId, version, preferences } of ready) {
    if (!passesFilters(facts, preferences) || !marketAllows(index, preferences)) continue;
    const signal = detectSignal(bars, preferences);
    if (!signal) continue;
    if (earningsOn === undefined) earningsOn = await nextEarnings(stock, day);
    const thesis = signalThesis(signal, preferences);
    const { error } = await supabaseAdmin.from("opportunities").insert({
      user_id: userId,
      settings_version: version,
      symbol: stock.symbol,
      name: stock.name,
      exchange: stock.exchange,
      currency: stock.currency,
      asset_type: stock.asset_type,
      direction: "achat",
      signal_type: signal.type,
      entry_price: signal.entry_price,
      stop_price: Number(signal.stop_price.toFixed(4)),
      target_price: Number(signal.target_price.toFixed(4)),
      published_on: day,
      sector: sectorOf(facts.industry),
      fundamental_score: ratingOf(facts, preferences),
      next_earnings_on: earningsOn,
      earnings_soon: earningsAreSoon(earningsOn, day, preferences),
      thesis: thesis.fr,
      thesis_en: thesis.en,
      thesis_es: thesis.es,
      horizon: SIGNAL_HORIZON.fr,
      horizon_en: SIGNAL_HORIZON.en,
      horizon_es: SIGNAL_HORIZON.es,
    });
    // 23505: the same signal is already active, which the database refuses to duplicate.
    if (error && error.code !== "23505") throw error;
    if (!error) signals += 1;
  }
  return { error: null, signals, lastBar };
}

/** Manual sync for a single stock in the universe, runnable at any time. */
export async function scanSingleStock(
  id: string,
): Promise<{ error: string | null; signals: number; lastBar: string | null }> {
  const { day } = parisNow();
  const [stockRes, settingsRes] = await Promise.all([
    supabaseAdmin
      .from("universe")
      .select("id, symbol, name, exchange, currency, benchmark, asset_type, lei")
      .eq("id", id)
      .maybeSingle(),
    supabaseAdmin.from("settings").select("*").order("user_id").limit(1000),
  ]);
  if (stockRes.error) throw stockRes.error;
  if (settingsRes.error) throw settingsRes.error;
  const stock = stockRes.data;
  if (!stock) return { error: "symbol", signals: 0, lastBar: null };

  const people = settingsRes.data.map((row) => ({
    userId: row.user_id,
    version: row.version,
    preferences: readPreferences(row),
  }));
  const days = Math.max(250, ...people.map((p) => historyDays(p.preferences))) + REPLAY_DAYS;

  let index: Bar[] | null = null;
  const fund = BENCHMARKS[stock.benchmark];
  if (fund) {
    const { data: saved, error: savedError } = await supabaseAdmin
      .from("market_data")
      .select("bars, updated_at")
      .eq("symbol", fund.symbol)
      .eq("exchange", fund.exchange)
      .maybeSingle();
    if (savedError) throw savedError;
    const freshToday = saved?.updated_at?.slice(0, 10) === day;
    if (saved && freshToday) {
      index = unpackBars(saved.bars);
    } else {
      try {
        const answer = await fetchDailyBars(fund, twelveDataKey(), days);
        if (!("error" in answer)) {
          await saveBars(fund, answer.bars);
          index = answer.bars;
        } else if (saved) {
          index = unpackBars(saved.bars);
        }
      } catch (failure) {
        console.error("Benchmark read failed during manual sync", stock.benchmark, failure);
        if (saved) index = unpackBars(saved.bars);
      }
    }
  }

  let result: { error: string | null; signals: number; lastBar?: string | undefined };
  try {
    result = await scanStock(
      stock,
      index,
      { day, days, people, readable: index ? [stock.benchmark] : [] },
      { anyDay: true },
    );
  } catch (failure) {
    console.error("Manual stock sync failed", stock.symbol, failure);
    result = { error: "unavailable", signals: 0 };
  }

  const { error: saveError } = await supabaseAdmin
    .from("universe")
    .update({ last_error: result.error, ...(result.lastBar && { last_bar_on: result.lastBar }) })
    .eq("id", stock.id);
  if (saveError) throw saveError;

  return { error: result.error, signals: result.signals, lastBar: result.lastBar ?? null };
}
