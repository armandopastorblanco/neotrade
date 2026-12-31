import { z } from "zod";

import type { Opportunity } from "@/lib/data";
import { FILTERS } from "@/lib/scan/evaluate";
import type { Bar } from "@/lib/scan/indicators";
import { paysEnough, readRules, marketReading, type RuleSettings } from "@/lib/scan/rules";

/** What the opportunity card shows, live or copied with an analysis. */
export type OpportunityView = Omit<
  Opportunity,
  | "user_id"
  | "is_demo"
  | "created_at"
  | "settings_version"
  | "reward_risk"
  | "on_demand"
  | "preselected"
> & { preselected?: boolean };

const state = z.enum(["ok", "no", "off", "unknown"]);
export type CheckState = z.infer<typeof state>;
const value = z.number().nullable();

const checksSchema = z.object({
  index: z.object({
    state,
    name: z.string(),
    close: value,
    average: value,
    days: z.number(),
  }),
  trend: z.object({
    state,
    close: z.number(),
    short: z.number(),
    long: z.number(),
    shortDays: z.number(),
    longDays: z.number(),
  }),
  pullback: z.object({
    state,
    gap: z.number(),
    percent: z.number(),
    days: z.number(),
    shortDays: z.number(),
    close: z.number(),
    previousDayHigh: z.number(),
  }),
  breakout: z.object({
    state,
    close: z.number(),
    high: z.number(),
    days: z.number(),
    volume: z.number(),
    threshold: z.number(),
  }),
  earnings: z.object({ state, on: z.string().nullable(), days: z.number() }),
});
export type Checks = z.infer<typeof checksSchema>;

/** Why no signal is created although it could be: a setting, or one that has just ended. */
const blockedSchema = z.enum([...FILTERS, "ratio", "closed"]);
export type Blocked = z.infer<typeof blockedSchema>;

const levelsSchema = z.object({
  entry_price: z.number(),
  stop_price: z.number(),
  target_price: z.number(),
});

export const PRICE_PROBLEMS = [
  "market",
  "plan",
  "symbol",
  "currency",
  "key",
  "limit",
  "unavailable",
  "stale",
  "history",
] as const;
export type PriceProblem = (typeof PRICE_PROBLEMS)[number];

/** State of the recommendation card, kept with each analysis. */
export const cardSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("signal"),
    held: z.boolean(),
    // Copied from rows the database has checked.
    opportunities: z.array(z.custom<OpportunityView>((o) => typeof o === "object" && o !== null)),
  }),
  z.object({
    state: z.literal("none"),
    held: z.boolean(),
    symbol: z.string(),
    name: z.string(),
    currency: z.string(),
    /** Day of the latest close, which the levels start from. */
    closeOn: z.string(),
    rating: value,
    checks: checksSchema,
    blocked: blockedSchema.nullable(),
    levels: levelsSchema.nullable(),
  }),
  z.object({
    state: z.literal("unavailable"),
    held: z.boolean(),
    reason: z.enum(PRICE_PROBLEMS),
    /** Latest known day, when prices are too old. */
    lastOn: z.string().optional(),
    /** Days read and needed, when the history is too short. */
    days: z.number().optional(),
    needed: z.number().optional(),
  }),
]);
export type RecommendationCard = z.infer<typeof cardSchema>;

/** A stock as the scan reads it. */
export interface Listing {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  benchmark: string;
}

/** The card of today, with what the buttons below it need. */
export interface Recommendation {
  card: RecommendationCard;
  /** Null on a market the scan cannot read. */
  listing: Listing | null;
  /** In the list everyone's scan reads. */
  scanned: boolean;
  /** The person waits for a signal on it. */
  awaited: boolean;
}

const pass = (enabled: boolean, ok: boolean): CheckState => (!enabled ? "off" : ok ? "ok" : "no");

/** Every rule with what it saw, or null when there are not enough days. */
export function checkRules({
  bars,
  index,
  benchmark,
  earnings,
  rules: r,
}: {
  bars: Bar[];
  index: Bar[] | null;
  benchmark: string;
  /** Date of the next results, and whether the scan calls them close. */
  earnings: { on: string | null; soon: boolean };
  rules: RuleSettings;
}) {
  const reading = readRules(bars, r);
  if (!reading) return null;
  const market = index && marketReading(index, r);
  const { close } = reading;
  // Same rounding as the opportunities the scan saves.
  const levels = reading.levels && {
    entry_price: reading.levels.entry_price,
    stop_price: Number(reading.levels.stop_price.toFixed(4)),
    target_price: Number(reading.levels.target_price.toFixed(4)),
  };
  const checks: Checks = {
    index: {
      state: r.index_filter && !market ? "unknown" : pass(r.index_filter, market?.up === true),
      name: benchmark,
      close: market?.close ?? null,
      average: market?.average ?? null,
      days: r.long_average_days,
    },
    trend: {
      state: pass(true, reading.trend),
      close,
      short: reading.shortAverage,
      long: reading.longAverage,
      shortDays: r.short_average_days,
      longDays: r.long_average_days,
    },
    pullback: {
      state: pass(r.pullback_enabled, reading.pullback),
      gap: reading.pullbackGap,
      percent: r.pullback_percent,
      days: r.pullback_days,
      shortDays: r.short_average_days,
      close,
      previousDayHigh: reading.previousDayHigh,
    },
    breakout: {
      state: pass(r.breakout_enabled, reading.breakout),
      close,
      high: reading.previousHigh,
      days: r.breakout_days,
      volume: reading.volumeRatio,
      threshold: r.volume_threshold,
    },
    earnings: {
      state: earnings.on === null ? "unknown" : earnings.soon ? "no" : "ok",
      on: earnings.on,
      days: r.earnings_days,
    },
  };
  return { checks, levels, paysEnough: reading.levels !== null && paysEnough(reading.levels, r) };
}

/**
 * Whether prices read at `readAt` are still the latest complete ones: the last day is complete
 * everywhere from 7 in the morning in Paris, when the scan reads it.
 */
export function readSinceMorning(readAt: Date, now: Date): boolean {
  // Moving both clocks back by 7 hours turns "since 7 o'clock" into "the same day".
  const day = (date: Date) =>
    new Date(date.getTime() - 7 * 3_600_000).toLocaleDateString("sv-SE", {
      timeZone: "Europe/Paris",
    });
  return day(readAt) >= day(now);
}
