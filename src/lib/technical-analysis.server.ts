import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { Database, Json } from "@/integrations/supabase/types";
import type { Lang } from "@/lib/i18n";
import { BENCHMARKS } from "@/lib/scan/exchanges";
import { manualStop, readStockSource, targetPrice } from "@/lib/scan/chart.server";
import { heldStop, trailingStop } from "@/lib/scan/chart";
import type { Bar } from "@/lib/scan/indicators";
import { unpackBars } from "@/lib/scan/market-data";
import { readBars, STALE_DAYS } from "@/lib/scan/recommendation.server";
import { nextEarnings } from "@/lib/scan/earnings.server";
import { saleSignalsSchema } from "@/lib/sales";
import { parisNow } from "@/lib/format";
import { DEFAULT_PREFERENCES, readPreferences } from "@/lib/preferences";
import { historyDays } from "@/lib/scan/rules";
import {
  computeTechnicalFigures,
  type TechnicalAnalysis,
  type TechnicalComment,
  type TechnicalFigures,
  type VerdictRule,
} from "@/lib/technical-analysis";
import { technicalCommentSchema, writeTechnicalComment } from "@/lib/technical-analysis-ai.server";
import type { SignalType } from "@/lib/trading";

type Db = SupabaseClient<Database>;

export interface TechnicalRequest {
  ticker: string;
  currency: "EUR" | "USD" | "CHF" | "GBP";
  language: Lang;
}

export type TechnicalResponse =
  | { state: "ready"; analysis: TechnicalAnalysis; history: TechnicalAnalysis[] }
  | {
      state: "unavailable";
      reason: "position" | "prices" | "history";
      analysis: null;
      history: TechnicalAnalysis[];
    };

function parseComment(value: unknown): TechnicalComment | null {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const parsed = technicalCommentSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Rows are written by this server only; the figures are the same shape as the pure function. */
function toAnalysis(row: {
  id: string;
  ticker: string;
  currency: string;
  opened_on: string;
  symbol: string;
  name: string;
  verdict: string;
  rule: string;
  figures: Json;
  comment: string | null;
  language: string;
  analyzed_on: string;
  settings_version: number;
  created_at: string;
}): TechnicalAnalysis {
  return {
    ...row,
    verdict: row.verdict as TechnicalAnalysis["verdict"],
    rule: row.rule as VerdictRule,
    language: row.language as Lang,
    figures: row.figures as unknown as TechnicalFigures,
    comment: parseComment(row.comment),
  };
}

async function readHistory(db: Db, userId: string, ticker: string, currency: string) {
  const { data, error } = await db
    .from("technical_analyses")
    .select(
      "id, ticker, currency, opened_on, symbol, name, verdict, rule, figures, comment, language, analyzed_on, settings_version, created_at",
    )
    .eq("user_id", userId)
    .eq("ticker", ticker)
    .eq("currency", currency)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(20);
  if (error) throw error;
  return data.map(toAnalysis);
}

/** Read the benchmark without saving anything: the same provider as the scan, on demand if needed. */
async function readBenchmark(db: Db, benchmark: string, days: number): Promise<Bar[] | null> {
  const fund = BENCHMARKS[benchmark];
  if (!fund) return null;
  const { data, error } = await db
    .from("market_data")
    .select("bars, bars_on")
    .eq("symbol", fund.symbol)
    .eq("exchange", fund.exchange)
    .maybeSingle();
  if (error) throw error;
  const kept = data?.bars_on ? unpackBars(data.bars) : [];
  const age = data?.bars_on ? Date.now() - Date.parse(data.bars_on) : Infinity;
  if (kept.length > 0 && age <= STALE_DAYS * 86_400_000) return kept;
  const answer = await readBars(fund, days);
  return "bars" in answer ? answer.bars : kept.length > 0 ? kept : null;
}

function activeBuySignal(value: string | null): SignalType | null {
  return value === "repli" || value === "cassure" ? value : null;
}

/** Compute, word and save one analysis. Prices and levels are never modified by this function. */
export async function runTechnicalAnalysis(
  db: Db,
  userId: string,
  input: TechnicalRequest,
): Promise<TechnicalResponse> {
  const { ticker, currency, language } = input;
  const previous = await readHistory(db, userId, ticker, currency);
  const { data: position, error: positionError } = await db
    .from("portfolio_positions")
    .select("ticker, currency, symbol, name, quantity, average_cost, opened_on")
    .eq("user_id", userId)
    .eq("ticker", ticker)
    .eq("currency", currency)
    .maybeSingle();
  if (positionError) throw positionError;
  if (!position?.symbol) return { state: "unavailable", reason: "position", analysis: null, history: previous };

  const { data: settingsRow, error: settingsError } = await db
    .from("settings")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (settingsError) throw settingsError;
  const rules = settingsRow ? readPreferences(settingsRow) : DEFAULT_PREFERENCES;
  const days = Math.max(320, historyDays(rules) + 30);
  const source = await readStockSource(
    db,
    { symbol: position.symbol, name: position.name, type: "action", currency: position.currency },
    userId,
    days,
  );
  if (!source.listing || "problem" in source.prices)
    return { state: "unavailable", reason: "prices", analysis: null, history: previous };
  const bars = source.prices.bars;
  if (bars.length === 0) return { state: "unavailable", reason: "history", analysis: null, history: previous };
  const day = parisNow().day;
  const listing = source.listing;

  const [sync, listed, manual, target, card, signal, earningsOn] = await Promise.all([
    db
      .from("portfolio_sync")
      .select("total_eur, usd_rate")
      .eq("user_id", userId)
      .maybeSingle(),
    db.from("universe").select("benchmark").eq("symbol", listing.symbol).eq("exchange", listing.exchange).maybeSingle(),
    manualStop(db, { ticker, currency, opened_on: position.opened_on }, userId),
    targetPrice(
      db,
      { ticker, currency, openedOn: position.opened_on, symbol: position.symbol, name: position.name },
      userId,
    ),
    db
      .from("sell_cards")
      .select("signals, answered_kinds")
      .eq("user_id", userId)
      .eq("ticker", ticker)
      .eq("currency", currency)
      .maybeSingle(),
    db
      .from("opportunities")
      .select("signal_type, next_earnings_on")
      .eq("user_id", userId)
      .eq("symbol", listing.symbol)
      .eq("exchange", listing.exchange)
      .eq("direction", "achat")
      .not("signal_type", "is", null)
      .is("closed_on", null)
      .order("published_on", { ascending: false })
      .limit(1)
      .maybeSingle(),
    nextEarnings(listing, day),
  ]);
  for (const result of [sync, listed, card, signal]) {
    if (result.error) throw result.error;
  }

  const benchmarkName = listed.data?.benchmark ?? "";
  const benchmarkBars = benchmarkName ? await readBenchmark(db, benchmarkName, days) : null;
  const close = bars.at(-1)!.close;
  const trailing = trailingStop(bars, position.opened_on, rules);
  const stop = heldStop(trailing, manual);
  const stopKind = stop?.kind === "manualStop" ? "manualStop" : stop?.kind === "trailing" ? "trailing" : null;
  const valueEur =
    currency === "EUR"
      ? position.quantity * close
      : sync.data?.usd_rate
        ? (position.quantity * close) / sync.data.usd_rate
        : null;
  const weightPercent =
    valueEur !== null && sync.data?.total_eur
      ? (valueEur / sync.data.total_eur) * 100
      : null;
  const parsedSignals = card.data ? saleSignalsSchema.safeParse(card.data.signals) : null;
  const sellSignals = parsedSignals?.success
    ? parsedSignals.data
        .filter((signal) => !card.data!.answered_kinds.includes(signal.kind))
        .map((signal) => signal.kind)
    : [];
  const { figures, verdict } = computeTechnicalFigures({
    symbol: listing.symbol,
    name: position.name ?? source.name ?? ticker,
    currency,
    bars,
    benchmarkName,
    benchmarkBars,
    rules,
    position: {
      averageCost: position.average_cost,
      weightPercent,
      stop: stop?.price ?? null,
      stopKind,
      target,
      sellSignals,
      activeBuySignal: activeBuySignal(signal.data?.signal_type ?? null),
      nextEarningsOn: signal.data?.next_earnings_on ?? earningsOn,
    },
  });
  const comment = await writeTechnicalComment(figures, verdict, language);
  const { data: inserted, error: insertError } = await db
    .from("technical_analyses")
    .insert({
      user_id: userId,
      ticker,
      currency,
      opened_on: position.opened_on,
      symbol: listing.symbol,
      name: figures.name,
      verdict: verdict.value,
      rule: verdict.rule,
      figures: figures as unknown as NonNullable<Json>,
      comment: comment === null ? null : JSON.stringify(comment),
      language,
      analyzed_on: day,
      settings_version: settingsRow?.version ?? 1,
    })
    .select(
      "id, ticker, currency, opened_on, symbol, name, verdict, rule, figures, comment, language, analyzed_on, settings_version, created_at",
    )
    .single();
  if (insertError) throw insertError;
  const analysis = toAnalysis(inserted);
  return { state: "ready", analysis, history: [analysis, ...previous].slice(0, 20) };
}
