import { z } from "zod";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { finnhub, FinnhubError } from "@/lib/finnhub.server";
import { europeanCountry, splitSymbol } from "@/lib/finnhub-symbol";
import { parisNow } from "@/lib/format";
import type { Figures } from "@/lib/fundamentals";
import { isHeld } from "@/lib/portfolio/held";
import { DEFAULT_PREFERENCES } from "@/lib/preferences";
import { fetchDailyBars } from "@/lib/scan/daily-bars.server";
import { nextEarnings } from "@/lib/scan/earnings.server";
import { blockingFilter } from "@/lib/scan/evaluate";
import { EXCHANGES } from "@/lib/scan/exchanges";
import type { Bar } from "@/lib/scan/indicators";
import { unpackBars } from "@/lib/scan/market-data";
import {
  checkRules,
  readSinceMorning,
  type OpportunityView,
  type PriceProblem,
  type Recommendation,
  type RecommendationCard,
} from "@/lib/scan/recommendation";
import {
  detectSignal,
  earningsAreSoon,
  hasHistory,
  marketAllows,
  neededDays,
} from "@/lib/scan/rules";
import { TwelveDataStopped } from "@/lib/scan/twelve-data.server";
import {
  closeSignals,
  companyFacts,
  loadPeople,
  publishSignal,
  readIndex,
  saveBars,
  twelveDataKey,
  type Stock,
} from "@/lib/workflows/scan-bourse/scan.server";

const DAY = 86_400_000;
/** Longer than any public holiday: such prices say nothing about today. */
export const STALE_DAYS = 7;
/** A short history is not worth reading again right away. */
const RETRY_MS = 10 * 60_000;

/** The analysed company, as its latest report describes it. */
export interface Analysed {
  symbol: string;
  name: string;
  sector: string | null;
  figures: Figures;
  global: number | null;
}

const exchangeSchema = z.object({ exchange: z.string().nullish() });

/** Market code of an American stock, null when the scan does not cover its market. */
async function americanExchange(symbol: string): Promise<string | null> {
  const { exchange } = await finnhub("/stock/profile2", { symbol }, exchangeSchema);
  if (/nasdaq/i.test(exchange ?? "")) return "XNAS";
  return /^(new york stock exchange|nyse)(,|\s+inc|$)/i.test(exchange ?? "") ? "XNYS" : null;
}

/** The stock in the scanned list, or described from its symbol. Null on an unread market. */
export async function findStock(
  { symbol, name }: Pick<Analysed, "symbol" | "name">,
  userId: string,
): Promise<{ stock: Stock; scanned: boolean } | null> {
  const listed = splitSymbol(symbol);
  if (!listed && europeanCountry(symbol) !== undefined) return null;
  const { data, error } = await supabaseAdmin
    .from("universe")
    .select("id, symbol, name, exchange, currency, benchmark, asset_type, lei")
    .eq("symbol", listed?.symbol ?? symbol)
    .in("exchange", listed ? [listed.exchange] : ["XNAS", "XNYS"])
    .limit(1);
  if (error) throw error;
  if (data[0]) return { stock: data[0], scanned: true };

  const exchange = listed?.exchange ?? (await americanExchange(symbol));
  const market = exchange && EXCHANGES[exchange];
  if (!exchange || !market) return null;
  const { currency, benchmark } = market;
  return {
    scanned: false,
    stock: {
      id: "",
      symbol: listed?.symbol ?? symbol,
      name,
      exchange,
      currency,
      benchmark,
      asset_type: "action",
      lei: null,
      only: [userId],
    },
  };
}

/** A new reading at the source the scan uses. Saves nothing. */
export async function readBars(
  stock: { symbol: string; exchange: string; currency: string },
  days: number,
): Promise<{ bars: Bar[] } | { error: PriceProblem }> {
  if (EXCHANGES[stock.exchange]?.currency === "USD" && !process.env["TWELVE_DATA_API_KEY"])
    return { error: "key" };
  try {
    return await fetchDailyBars(stock, twelveDataKey(), days);
  } catch (failure) {
    if (failure instanceof TwelveDataStopped) return { error: failure.reason };
    throw failure;
  }
}

/** Prices read since this morning, or a new reading at the source the scan uses. */
async function currentBars(
  stock: Stock,
  days: number,
  needed: number,
): Promise<{ bars: Bar[] } | { error: PriceProblem }> {
  const { data: saved, error } = await supabaseAdmin
    .from("market_data")
    .select("bars, bars_on, updated_at")
    .eq("symbol", stock.symbol)
    .eq("exchange", stock.exchange)
    .maybeSingle();
  if (error) throw error;
  if (saved?.bars_on) {
    const readAt = new Date(saved.updated_at);
    const bars = unpackBars(saved.bars);
    const isLong = bars.length >= needed || Date.now() - readAt.getTime() < RETRY_MS;
    if (isLong && readSinceMorning(readAt, new Date())) return { bars };
  }
  const answer = await readBars(stock, days);
  if ("bars" in answer) await saveBars(stock, answer.bars);
  return answer;
}

async function activeSignals(stock: Stock, userId: string): Promise<OpportunityView[]> {
  const { data, error } = await supabaseAdmin
    .from("opportunities")
    .select("*")
    .eq("user_id", userId)
    .eq("symbol", stock.symbol)
    .eq("exchange", stock.exchange)
    .not("signal_type", "is", null)
    .is("closed_on", null)
    .order("published_on", { ascending: false })
    .order("id");
  if (error) throw error;
  if (data.length === 0) return [];
  const statuses = await supabaseAdmin
    .from("opportunity_statuses")
    .select("opportunity_id, status")
    .eq("user_id", userId)
    .in(
      "opportunity_id",
      data.map((o) => o.id),
    );
  if (statuses.error) throw statuses.error;
  const statusOf = new Map(statuses.data.map((s) => [s.opportunity_id, s.status]));
  return data.map((row) => {
    const {
      user_id: _u,
      is_demo: _d,
      created_at: _c,
      settings_version: _v,
      reward_risk: _r,
      on_demand: _o,
      ...shown
    } = row;
    return { ...shown, status: statusOf.get(row.id) ?? "nouvelle" } as OpportunityView;
  });
}

/**
 * State of the recommendation card for one person, with the rules, the prices and the settings of
 * the scan. A signal seen here is created exactly as the scan would create it.
 */
export async function readRecommendation(
  company: Analysed,
  userId: string,
): Promise<Recommendation> {
  const positions = await supabaseAdmin
    .from("portfolio_positions")
    .select("symbol, name")
    .eq("user_id", userId)
    .limit(1000);
  if (positions.error) throw positions.error;
  const heldAs = (stock: { symbol: string; name: string; exchange: string | null }) =>
    isHeld(stock, positions.data);

  let found: Awaited<ReturnType<typeof findStock>>;
  try {
    found = await findStock(company, userId);
  } catch (failure) {
    if (!(failure instanceof FinnhubError)) throw failure;
    const held = heldAs({ ...company, exchange: null });
    const reason = failure.reason === "limit" ? "limit" : "unavailable";
    return {
      card: { state: "unavailable", held, reason },
      listing: null,
      scanned: false,
      awaited: false,
    };
  }
  if (!found) {
    const held = heldAs({ ...company, exchange: null });
    return {
      card: { state: "unavailable", held, reason: "market" },
      listing: null,
      scanned: false,
      awaited: false,
    };
  }
  const { stock, scanned } = found;
  const [awaited, card] = await Promise.all([
    supabaseAdmin
      .from("signal_alerts")
      .select("id")
      .eq("user_id", userId)
      .eq("symbol", stock.symbol)
      .eq("exchange", stock.exchange)
      .maybeSingle(),
    readCard(stock, company, userId, heldAs(stock) || heldAs({ ...company, exchange: null })),
  ]);
  if (awaited.error) throw awaited.error;
  const { symbol, name, exchange, currency, benchmark } = stock;
  return {
    card,
    listing: { symbol, name, exchange, currency, benchmark },
    scanned,
    awaited: awaited.data !== null,
  };
}

async function readCard(
  stock: Stock,
  company: Analysed,
  userId: string,
  held: boolean,
): Promise<RecommendationCard> {
  const { day } = parisNow();
  const { people, days } = await loadPeople();
  const person = people.find((p) => p.userId === userId) ?? {
    userId,
    version: 1,
    preferences: DEFAULT_PREFERENCES,
  };
  const rules = person.preferences;
  const needed = neededDays(rules);

  const answer = await currentBars(stock, days, needed);
  if ("bars" in answer) await closeSignals(stock, answer.bars);
  const active = await activeSignals(stock, userId);
  // A signal found earlier stays valid when today's prices are out of reach.
  if (active.length > 0) return { state: "signal", held, opportunities: active };
  if ("error" in answer) return { state: "unavailable", held, reason: answer.error };

  const { bars } = answer;
  const lastOn = bars.at(-1)?.date;
  if (!lastOn || !hasHistory(bars, rules))
    return { state: "unavailable", held, reason: "history", days: bars.length, needed };
  if (Date.parse(day) - Date.parse(lastOn) > STALE_DAYS * DAY)
    return { state: "unavailable", held, reason: "stale", lastOn };

  const [index, kept, earningsOn] = await Promise.all([
    readIndex(stock.benchmark, days),
    companyFacts(stock),
    nextEarnings(stock, day),
  ]);
  // A European stock the scan has not read yet: the analysis has just found the same figures.
  const facts = kept.figures
    ? kept
    : { ...kept, industry: kept.industry ?? company.sector, figures: company.figures };
  const checked = checkRules({
    bars,
    index,
    rules,
    benchmark: stock.benchmark,
    earnings: { on: earningsOn, soon: earningsAreSoon(earningsOn, day, rules) },
  });
  if (!checked) return { state: "unavailable", held, reason: "history", days: bars.length, needed };

  const filter = blockingFilter(facts, rules);
  const signal = marketAllows(index, rules) ? detectSignal(bars, rules) : null;
  if (signal && !filter) {
    await publishSignal({ stock, person, signal, facts, earningsOn, day });
    const created = await activeSignals(stock, userId);
    if (created.length > 0) return { state: "signal", held, opportunities: created };
  }
  return {
    state: "none",
    held,
    symbol: stock.symbol,
    name: stock.name,
    currency: stock.currency,
    closeOn: lastOn,
    rating: company.global,
    checks: checked.checks,
    // Every rule passed and still no signal: the same one ended today.
    blocked: filter ?? (checked.paysEnough ? (signal ? "closed" : null) : "ratio"),
    levels: checked.levels,
  };
}

/** Same reading, but nothing here may keep an analysis from being shown or saved. */
export async function safeRecommendation(
  company: Analysed,
  userId: string,
): Promise<Recommendation> {
  try {
    return await readRecommendation(company, userId);
  } catch (error) {
    console.error("The recommendation could not be computed", company.symbol, error);
    return {
      card: { state: "unavailable", held: false, reason: "unavailable" },
      listing: null,
      scanned: false,
      awaited: false,
    };
  }
}
