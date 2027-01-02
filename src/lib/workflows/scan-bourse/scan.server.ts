import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { readCompany } from "@/lib/company.server";
import { FinnhubError } from "@/lib/finnhub.server";
import { europeanCountry, finnhubSymbol, splitSymbol } from "@/lib/finnhub-symbol";
import { parisNow } from "@/lib/format";
import { readPreferences, type Preferences } from "@/lib/preferences";
import { nextEarnings } from "@/lib/scan/earnings.server";
import { isScanned, passesFilters, ratingOf, type StockFacts } from "@/lib/scan/evaluate";
import { BENCHMARKS, EXCHANGES } from "@/lib/scan/exchanges";
import { signalOutcome, type Bar } from "@/lib/scan/indicators";
import { packBars, readFacts, unpackBars } from "@/lib/scan/market-data";
import {
  detectSignal,
  earningsAreSoon,
  hasHistory,
  historyDays,
  marketAllows,
  type Signal,
} from "@/lib/scan/rules";
import { SIGNAL_HORIZON, signalThesis } from "@/lib/scan/signal-text";
import { fetchDailyBars } from "@/lib/scan/daily-bars.server";
import { TwelveDataStopped } from "@/lib/scan/twelve-data.server";
import { sectorOf } from "@/lib/sectors";
import type { Direction } from "@/lib/trading";
import { readingBudget } from "@/lib/preselection/rules";
import { YahooUnavailable } from "@/lib/yahoo.server";

/** Only the shared list has a `universe` row, whose id is a uuid. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A Supabase error is a plain object: String() turns it into "[object Object]". */
export function describe(failure: unknown): string {
  if (failure instanceof Error) return failure.message;
  try {
    return JSON.stringify(failure);
  } catch {
    return String(failure);
  }
}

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

export interface Stock {
  id: string;
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  benchmark: string;
  asset_type: string;
  lei: string | null;
  /** Outside the shared list: only these people get its signals. */
  only?: string[];
  preselected?: boolean;
  watchers?: string[];
}
interface Batch {
  id: string;
  stocks: Stock[];
}
/** The settings of one person, with the version every signal of this scan refers to. */
export interface Person {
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

export function twelveDataKey(): string {
  const key = process.env["TWELVE_DATA_API_KEY"];
  if (!key) throw new Error("The Twelve Data API key is missing from the project's secrets.");
  return key;
}

/** Everyone's settings, and enough days of prices for all of them. */
export async function loadPeople(): Promise<{ people: Person[]; days: number }> {
  const { data, error } = await supabaseAdmin
    .from("settings")
    .select("*")
    .order("user_id")
    .limit(1000);
  if (error) throw error;
  const people = data.map((row) => ({
    userId: row.user_id,
    version: row.version,
    preferences: readPreferences(row),
  }));
  const days = Math.max(250, ...people.map((p) => historyDays(p.preferences))) + REPLAY_DAYS;
  return { people, days };
}

/** Whether a person's signals can come from this stock. */
const isFor = (stock: Stock, p: Person) =>
  (!stock.only || stock.only.includes(p.userId)) && isScanned(stock, p.preferences);

/**
 * With `onDemand`, the scan also reads the stocks outside the shared list that someone waits for,
 * or that still have a signal found while analysing them.
 */
export async function loadPlan({ onDemand = false } = {}): Promise<ScanPlan> {
  const { day } = parisNow();
  const [stocks, { people, days }, active, fresh, alerts] = await Promise.all([
    supabaseAdmin
      .from("universe")
      .select("id, symbol, name, exchange, currency, benchmark, asset_type, lei")
      .order("currency", { ascending: false })
      .order("id")
      .limit(MAX_STOCKS),
    loadPeople(),
    supabaseAdmin
      .from("opportunities")
      .select("id, symbol, exchange, name, asset_type, on_demand, user_id, preselected")
      .not("signal_type", "is", null)
      .is("closed_on", null)
      .limit(1000),
    supabaseAdmin
      .from("market_data")
      .select("symbol, exchange")
      .gt("fundamentals_until", new Date().toISOString())
      .limit(1000),
    supabaseAdmin
      .from("signal_alerts")
      .select("id, user_id, symbol, exchange, name")
      .order("created_at")
      .limit(1000),
  ]);
  if (stocks.error) throw stocks.error;
  if (alerts.error) throw alerts.error;
  if (active.error) throw active.error;
  if (fresh.error) throw fresh.error;

  const known = new Set(stocks.data.map(keyOf));

  const extras = new Map<string, Stock>();
  const addExtra = (
    row: { id: string; symbol: string; exchange: string | null; name: string },
    asset_type: string,
  ) => {
    const key = keyOf(row);
    const market = row.exchange && EXCHANGES[row.exchange];
    if (!row.exchange || !market || known.has(key)) return null;
    const { id, symbol, exchange, name } = row;
    const { currency, benchmark } = market;
    const extra = extras.get(key) ?? {
      id,
      symbol,
      exchange,
      name,
      asset_type,
      currency,
      benchmark,
      lei: null,
      only: [],
    };
    extras.set(key, extra);
    return extra;
  };
  const [watched, held, selected] = await Promise.all([
    supabaseAdmin
      .from("watchlist")
      .select("id,user_id,symbol,name,asset_type")
      .neq("asset_type", "crypto")
      .order("id")
      .limit(1000),
    supabaseAdmin
      .from("portfolio_positions")
      .select("user_id,symbol,name,currency")
      .not("symbol", "is", null)
      .order("user_id")
      .order("ticker")
      .limit(1000),
    supabaseAdmin
      .from("candidates")
      .select("user_id,symbol,exchange,name,liquidity")
      .eq("date", day)
      .order("liquidity", { ascending: false })
      .order("exchange")
      .order("symbol")
      .limit(1000),
  ]);
  for (const response of [watched, held, selected]) if (response.error) throw response.error;
  const requested = [
    ...(watched.data ?? []).map((r) => r.symbol),
    ...(held.data ?? []).flatMap((r) => (r.symbol ? [r.symbol] : [])),
  ];
  const references = await supabaseAdmin
    .from("market_reference")
    .select("symbol,exchange")
    .in("symbol", requested.length ? requested : [""])
    .eq("active", true)
    .limit(1000);
  if (references.error) throw references.error;
  const exchangeOf = (symbol: string) =>
    splitSymbol(symbol) ??
    stocks.data.find((s) => s.symbol === symbol) ??
    references.data.find((r) => r.symbol === symbol);
  for (const o of active.data) {
    const extra = addExtra(o, o.asset_type);
    if (extra && o.user_id) {
      extra.only?.push(o.user_id);
      extra.preselected = o.preselected;
    }
  }
  if (onDemand) for (const a of alerts.data) addExtra(a, "action")?.only?.push(a.user_id);
  for (const row of watched.data ?? []) {
    const match = exchangeOf(row.symbol);
    if (!match) continue;
    const extra = addExtra(
      { id: row.id, symbol: match.symbol, exchange: match.exchange, name: row.name ?? row.symbol },
      row.asset_type,
    );
    if (extra) {
      extra.only?.push(row.user_id);
      extra.watchers = [...(extra.watchers ?? []), row.user_id];
    }
  }
  for (const row of held.data ?? []) {
    if (!row.symbol) continue;
    const match = exchangeOf(row.symbol);
    if (!match) continue;
    addExtra(
      {
        id: `held-${match.exchange}-${match.symbol}`,
        symbol: match.symbol,
        exchange: match.exchange,
        name: row.name ?? row.symbol,
      },
      "action",
    )?.only?.push(row.user_id);
  }
  const fixedExtras = new Set(extras.keys());
  for (const row of selected.data ?? []) {
    const extra = addExtra({ id: `candidate-${row.exchange}-${row.symbol}`, ...row }, "action");
    if (extra) {
      extra.only?.push(row.user_id);
      extra.preselected = true;
    }
  }
  const waiting = new Set(active.data.map(keyOf));
  const desired = [...stocks.data, ...extras.values()].filter(
    (s) => waiting.has(keyOf(s)) || people.some((p) => isFor(s, p)),
  );
  const base = desired.filter((s) => known.has(keyOf(s)) || fixedExtras.has(keyOf(s)));
  const candidates = desired.filter((s) => !known.has(keyOf(s)) && !fixedExtras.has(keyOf(s)));
  let used = 800;
  try {
    const response = await fetch("https://api.twelvedata.com/api_usage", {
      headers: { Authorization: `apikey ${twelveDataKey()}` },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });
    const info: unknown = await response.json();
    if (
      response.ok &&
      typeof info === "object" &&
      info !== null &&
      "daily_usage" in info &&
      typeof info.daily_usage === "number"
    )
      used = info.daily_usage + 1;
    else if (
      response.ok &&
      typeof info === "object" &&
      info !== null &&
      "plan_category" in info &&
      info.plan_category !== "basic"
    )
      used = 0;
  } catch {
    /* Unknown budget: no optional US readings. Fixed scan remains unchanged. */
  }
  // Active signals get first claim on the day's credits; a deferred signal is never closed.
  base.sort((a, b) => Number(waiting.has(keyOf(b))) - Number(waiting.has(keyOf(a))));
  const budget = readingBudget(base, candidates, used);
  const wanted = [...budget.fixedAccepted, ...budget.accepted];
  if (budget.reduced > 0 || budget.fixedDeferred > 0) {
    const ids = new Set(budget.accepted.map(keyOf));
    for (const person of people) {
      const refused = (selected.data ?? []).filter(
        (s) =>
          s.user_id === person.userId &&
          !ids.has(keyOf(s)) &&
          !known.has(keyOf(s)) &&
          !fixedExtras.has(keyOf(s)) &&
          ["XNAS", "XNYS"].includes(s.exchange),
      ).length;
      const report = await supabaseAdmin
        .from("preselection_runs")
        .update({
          reduced: refused,
          ...(budget.fixedDeferred > 0 ? { state: "partial", reason: "budget" } : {}),
        })
        .eq("user_id", person.userId)
        .eq("market", "us")
        .eq("date", day);
      if (report.error) throw report.error;
    }
  }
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
    days,
    people,
    benchmarks: [...new Set(wanted.map((s) => s.benchmark))],
    companies,
    batches,
  };
}

export async function saveBars(stock: { symbol: string; exchange: string }, bars: Bar[]) {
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
): Promise<{ read: number; signals: number; failures: string[] }> {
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
    if (error) throw new Error(`Index ${name}: ${describe(error)}`);
    indices.set(name, unpackBars(data.bars));
  }

  const total = { read: 0, signals: 0, failures: [] as string[] };
  for (const stock of batch.stocks) {
    const index = indices.get(stock.benchmark) ?? null;
    try {
      const { error, signals, lastBar } = await scanStock(stock, index, scan);
      if (!error) total.read += 1;
      total.signals += signals;
      if (!UUID.test(stock.id)) continue;
      const { error: saveError } = await supabaseAdmin
        .from("universe")
        .update({ last_error: error, ...(lastBar && { last_bar_on: lastBar }) })
        .eq("id", stock.id);
      if (saveError) throw saveError;
    } catch (failure) {
      // The key or the credits concern every stock: the batch still stops, as before.
      if (failure instanceof TwelveDataStopped) throw failure;
      const message = `${stock.exchange}:${stock.symbol} (${stock.id}) ${describe(failure)}`;
      console.error("Stock scan failed", message);
      total.failures.push(message);
    }
  }
  return total;
}

/** Closes every signal of this stock whose stop or target was reached, whoever it belongs to. */
export async function closeSignals(stock: Stock, bars: Bar[]) {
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
  if (found?.lei && !stock.lei && UUID.test(stock.id)) {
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
  let answer: { bars: Bar[] } | { error: string };
  const reuse =
    stock.currency === "EUR"
      ? await supabaseAdmin
          .from("market_ingestion")
          .select("updated_at,state")
          .eq("market", "europe")
          .maybeSingle()
      : null;
  if (reuse?.error) throw reuse.error;
  const saved =
    reuse?.data?.updated_at.slice(0, 10) === day
      ? await supabaseAdmin
          .from("market_history")
          .select("date,high,low,close,volume")
          .eq("market", "europe")
          .eq("symbol", stock.symbol)
          .eq("exchange", stock.exchange)
          .order("date", { ascending: false })
          .limit(Math.min(days, 1000))
      : null;
  if (saved?.error) throw saved.error;
  answer =
    saved?.data.length && saved.data.length >= Math.min(days, 300)
      ? { bars: saved.data.reverse() }
      : await fetchDailyBars(stock, twelveDataKey(), days);
  if ("error" in answer) return { error: answer.error, signals: 0 };
  const { bars } = answer;
  const lastBar = bars.at(-1)?.date;
  await saveBars(stock, bars);
  await closeSignals(stock, bars);
  const facts = await companyFacts(stock);

  const interested = people.filter((p) => isFor(stock, p));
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
  for (const person of ready) {
    const { preferences } = person;
    if (!passesFilters(facts, preferences) || !marketAllows(index, preferences)) continue;
    const signal = detectSignal(bars, preferences);
    if (!signal) continue;
    if (earningsOn === undefined) earningsOn = await nextEarnings(stock, day);
    if (await publishSignal({ stock, person, signal, facts, earningsOn, day })) signals += 1;
  }
  return { error: null, signals, lastBar };
}

/** Creates the opportunity of one person. False when the same signal is already active. */
export async function publishSignal({
  stock,
  person: { userId, version, preferences },
  signal,
  facts,
  earningsOn,
  day,
}: {
  stock: Stock;
  person: Person;
  signal: Signal;
  facts: StockFacts;
  earningsOn: string | null;
  day: string;
}): Promise<boolean> {
  const thesis = signalThesis(signal, preferences);
  const { error } = await supabaseAdmin.from("opportunities").insert({
    user_id: userId,
    settings_version: version,
    symbol: stock.symbol,
    name: stock.name,
    exchange: stock.exchange,
    currency: stock.currency,
    asset_type: stock.asset_type,
    on_demand: stock.only !== undefined,
    preselected: stock.preselected === true && !(stock.watchers ?? []).includes(userId),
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
  return !error;
}

/** Prices of an index: today's when already read, else a new reading, else the last ones kept. */
export async function readIndex(benchmark: string, days: number): Promise<Bar[] | null> {
  const fund = BENCHMARKS[benchmark];
  if (!fund) return null;
  const { data: saved, error } = await supabaseAdmin
    .from("market_data")
    .select("bars, updated_at")
    .eq("symbol", fund.symbol)
    .eq("exchange", fund.exchange)
    .maybeSingle();
  if (error) throw error;
  const kept = saved && unpackBars(saved.bars);
  if (kept && saved.updated_at.slice(0, 10) === parisNow().day) return kept;
  try {
    const answer = await fetchDailyBars(fund, twelveDataKey(), days);
    if ("error" in answer) return kept;
    await saveBars(fund, answer.bars);
    return answer.bars;
  } catch (failure) {
    console.error("Benchmark read failed", benchmark, failure);
    return kept;
  }
}

/** Manual sync for a single stock in the universe, runnable at any time. */
export async function scanSingleStock(
  id: string,
): Promise<{ error: string | null; signals: number; lastBar: string | null }> {
  const { day } = parisNow();
  const [{ data: stock, error }, { people, days }] = await Promise.all([
    supabaseAdmin
      .from("universe")
      .select("id, symbol, name, exchange, currency, benchmark, asset_type, lei")
      .eq("id", id)
      .maybeSingle(),
    loadPeople(),
  ]);
  if (error) throw error;
  if (!stock) return { error: "symbol", signals: 0, lastBar: null };
  const index = await readIndex(stock.benchmark, days);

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
