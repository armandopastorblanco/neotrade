import { z } from "zod";

import type { Tables } from "@/integrations/supabase/types";
import { CRITERIA, DEFAULT_GRID, gridSchema, readGrid, type Grid } from "@/lib/fundamentals";
import { EXCHANGES } from "@/lib/scan/exchanges";
import { DEFAULT_RULES } from "@/lib/scan/rules";
import { SECTORS } from "@/lib/sectors";
import { CURRENCIES } from "@/lib/trading";

/** Everything one person chooses in the settings. */
export type Preferences = Omit<
  Tables<"settings">,
  "user_id" | "created_at" | "language" | "version" | "fundamental_grid"
> & { fundamental_grid: Grid };

export const EXCHANGE_CODES = Object.keys(EXCHANGES);
export const SCAN_TYPES = ["action", "etf"] as const;
export const CHANNELS = ["app", "email", "push"] as const;
export type Channel = (typeof CHANNELS)[number];
/** The morning scan ends before 8, in Paris. */
export const HOURS = Array.from({ length: 15 }, (_, i) => i + 8);

/** Same limits as the database, and the owner's range for the risk. */
export const LIMITS = {
  calculator_capital: [1, 100_000_000],
  preselection_min_price: [0, 100000],
  preselection_us_liquidity: [0, 1000000000000],
  preselection_europe_liquidity: [0, 1000000000000],
  preselection_distance_percent: [0, 50],
  preselection_us_limit: [1, 790],
  preselection_europe_limit: [1, 400],
  risk_percent: [0.25, 2],
  max_open_positions: [1, 100],
  max_sector_percent: [1, 100],
  min_reward_risk: [0, 20],
  reward_multiple: [0.1, 20],
  atr_multiple: [0.1, 20],
  trailing_atr_multiple: [0.1, 20],
  volume_threshold: [0.1, 20],
  min_market_cap: [0, 10000],
  long_average_days: [20, 500],
  short_average_days: [5, 500],
  pullback_days: [1, 100],
  pullback_percent: [0, 50],
  breakout_days: [5, 1000],
  volume_days: [5, 500],
  atr_days: [2, 100],
  earnings_days: [0, 90],
  min_stars: [0, 5],
  sell_valuation_stars: [1, 5],
  sell_gain_percent: [0, 1000],
  sell_weight_percent: [1, 100],
  sell_star_drop: [0.5, 4],
  sell_min_stars: [0, 5],
  analysis_rsi_threshold: [50, 95],
  analysis_extension_percent: [0, 100],
  notification_hour: [8, 22],
  max_daily_alerts: [1, 50],
} as const satisfies Partial<Record<keyof Preferences, readonly [number, number]>>;
export type NumberKey = keyof typeof LIMITS;

export const isWhole = (key: NumberKey) =>
  key.endsWith("_days") ||
  key.endsWith("_limit") ||
  key === "max_open_positions" ||
  key === "notification_hour" ||
  key === "max_daily_alerts";

const number = (key: NumberKey) => {
  const [min, max] = LIMITS[key];
  const schema = z.number().min(min).max(max);
  return isWhole(key) ? schema.int() : schema;
};

export const preferencesSchema = z.object({
  preselection_us: z.boolean(),
  preselection_europe: z.boolean(),
  preselection_min_price: number("preselection_min_price"),
  preselection_us_liquidity: number("preselection_us_liquidity"),
  preselection_europe_liquidity: number("preselection_europe_liquidity"),
  preselection_distance_percent: number("preselection_distance_percent"),
  preselection_us_limit: number("preselection_us_limit"),
  preselection_europe_limit: number("preselection_europe_limit"),
  capital: z.number().min(0),
  currency: z.enum(CURRENCIES),
  calculator_capital: number("calculator_capital"),
  risk_percent: number("risk_percent"),
  max_open_positions: number("max_open_positions"),
  max_sector_percent: number("max_sector_percent"),
  min_reward_risk: number("min_reward_risk"),
  reward_multiple: number("reward_multiple"),
  atr_multiple: number("atr_multiple"),
  trailing_atr_multiple: number("trailing_atr_multiple"),
  sell_stop_enabled: z.boolean(),
  sell_target_enabled: z.boolean(),
  sell_trend_enabled: z.boolean(),
  sell_valuation_enabled: z.boolean(),
  sell_weight_enabled: z.boolean(),
  sell_fundamentals_enabled: z.boolean(),
  sell_valuation_stars: number("sell_valuation_stars"),
  sell_gain_percent: number("sell_gain_percent"),
  sell_weight_percent: number("sell_weight_percent"),
  sell_star_drop: number("sell_star_drop"),
  sell_min_stars: number("sell_min_stars"),
  analysis_rsi_threshold: number("analysis_rsi_threshold"),
  analysis_extension_percent: number("analysis_extension_percent"),
  scan_exchanges: z.array(z.string().max(10)).max(50),
  scan_crypto: z.boolean(),
  scan_asset_types: z.array(z.enum(SCAN_TYPES)),
  excluded_sectors: z.array(z.enum(SECTORS)),
  pullback_enabled: z.boolean(),
  breakout_enabled: z.boolean(),
  index_filter: z.boolean(),
  volume_threshold: number("volume_threshold"),
  min_market_cap: number("min_market_cap"),
  long_average_days: number("long_average_days"),
  short_average_days: number("short_average_days"),
  pullback_days: number("pullback_days"),
  pullback_percent: number("pullback_percent"),
  breakout_days: number("breakout_days"),
  volume_days: number("volume_days"),
  atr_days: number("atr_days"),
  earnings_days: number("earnings_days"),
  min_stars: number("min_stars"),
  fundamental_grid: gridSchema,
  notification_channels: z.array(z.enum(CHANNELS)),
  notification_hour: number("notification_hour"),
  max_daily_alerts: number("max_daily_alerts"),
}) satisfies z.ZodType<Preferences>;

/** The owner's rules, with no other filter. "Reset" comes back to them. */
export const DEFAULT_PREFERENCES: Preferences = {
  ...DEFAULT_RULES,
  preselection_us: true,
  preselection_europe: true,
  preselection_min_price: 5,
  preselection_us_liquidity: 20000000,
  preselection_europe_liquidity: 5000000,
  preselection_distance_percent: 3,
  preselection_us_limit: 150,
  preselection_europe_limit: 100,
  capital: 0,
  currency: "EUR",
  calculator_capital: 2000,
  risk_percent: 1,
  max_open_positions: 10,
  max_sector_percent: 30,
  trailing_atr_multiple: 3,
  sell_stop_enabled: true,
  sell_target_enabled: true,
  sell_trend_enabled: true,
  sell_valuation_enabled: true,
  sell_weight_enabled: true,
  sell_fundamentals_enabled: true,
  sell_valuation_stars: 1,
  sell_gain_percent: 30,
  sell_weight_percent: 15,
  sell_star_drop: 1,
  sell_min_stars: 2.5,
  analysis_rsi_threshold: 75,
  analysis_extension_percent: 15,
  scan_exchanges: EXCHANGE_CODES,
  scan_crypto: false,
  scan_asset_types: [...SCAN_TYPES],
  excluded_sectors: [],
  min_market_cap: 0,
  min_stars: 0,
  fundamental_grid: DEFAULT_GRID,
  notification_channels: ["app"],
  notification_hour: 8,
  max_daily_alerts: 5,
};

export function readPreferences(row: Tables<"settings">): Preferences {
  const { user_id: _u, created_at: _c, language: _l, version: _v, fundamental_grid, ...rest } = row;
  const [min, max] = LIMITS.risk_percent;
  return {
    ...rest,
    risk_percent: Math.min(max, Math.max(min, rest.risk_percent)),
    fundamental_grid: readGrid(fundamental_grid),
  };
}

export const PROFILES = ["prudent", "equilibre", "dynamique"] as const;
export type Profile = (typeof PROFILES)[number];

const PROFILE_VALUES: Record<Profile, Partial<Preferences>> = {
  prudent: {
    risk_percent: 0.5,
    max_open_positions: 5,
    max_sector_percent: 20,
    atr_multiple: 2.5,
    breakout_enabled: false,
    volume_threshold: 2,
    min_market_cap: 50,
    min_stars: 3.5,
    max_daily_alerts: 3,
  },
  equilibre: {
    max_open_positions: 8,
    max_sector_percent: 30,
    min_market_cap: 10,
    min_stars: 3,
  },
  dynamique: {
    risk_percent: 2,
    max_open_positions: 12,
    max_sector_percent: 40,
    min_reward_risk: 1.5,
    atr_multiple: 1.5,
    scan_crypto: true,
    index_filter: false,
    volume_threshold: 1.2,
    min_stars: 2,
    max_daily_alerts: 10,
  },
};
/** Weights in the order of CRITERIA: valuation, growth, profitability, debt, dividend. */
const PROFILE_WEIGHTS: Record<Profile, number[]> = {
  prudent: [1, 0.5, 1.5, 2, 1.5],
  equilibre: [1, 1, 1, 1, 1],
  dynamique: [0.5, 2, 1.5, 1, 0.5],
};

/** Fills every field except both capitals, their currency, the channels and the star limits. */
export function applyProfile(current: Preferences, profile: Profile): Preferences {
  const grid = Object.fromEntries(
    CRITERIA.map((c, i) => [
      c,
      { ...current.fundamental_grid[c], weight: PROFILE_WEIGHTS[profile][i] ?? 1 },
    ]),
  ) as Grid;
  return {
    ...DEFAULT_PREFERENCES,
    ...PROFILE_VALUES[profile],
    capital: current.capital,
    currency: current.currency,
    calculator_capital: current.calculator_capital,
    notification_channels: current.notification_channels,
    fundamental_grid: grid,
  };
}

export const resetPreferences = (current: Preferences): Preferences => ({
  ...DEFAULT_PREFERENCES,
  capital: current.capital,
  currency: current.currency,
});

/** Adds or removes a choice and keeps the order of the full list, so that equal choices compare equal. */
export function toggled(all: readonly string[], chosen: string[], values: string[], on: boolean) {
  return all.filter((v) => (values.includes(v) ? on : chosen.includes(v)));
}

/** Fields whose value differs. The order of a list of choices does not count. */
export function changedFields(before: Preferences, after: Preferences): (keyof Preferences)[] {
  const keys = Object.keys(DEFAULT_PREFERENCES) as (keyof Preferences)[];
  const text = (p: Preferences, key: keyof Preferences) => {
    const value = p[key];
    if (key === "fundamental_grid")
      return JSON.stringify(CRITERIA.map((c) => [p[key][c].limits, p[key][c].weight]));
    return JSON.stringify(Array.isArray(value) ? [...value].sort() : value);
  };
  return keys.filter((key) => text(before, key) !== text(after, key));
}
