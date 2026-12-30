import { describe, expect, it } from "vitest";

import type { Figures } from "@/lib/fundamentals";
import {
  applyProfile,
  changedFields,
  DEFAULT_PREFERENCES,
  preferencesSchema,
  PROFILES,
  resetPreferences,
  type Preferences,
} from "@/lib/preferences";
import { passesFilters, replaySignals, type StockFacts } from "@/lib/scan/evaluate";
import type { Bar } from "@/lib/scan/indicators";
import { detectSignal, marketAllows } from "@/lib/scan/rules";
import { sectorOf } from "@/lib/sectors";

const prefs = (over: Partial<Preferences> = {}): Preferences => ({
  ...DEFAULT_PREFERENCES,
  ...over,
});
/** Rated 3 stars overall: PER 3, growth 3, ROE 3. */
const figures: Figures = {
  per: 20,
  revenueGrowth: 7,
  roe: 12,
  netDebtEbitda: null,
  payout: null,
  dividendChange: null,
  loss: false,
  negativeEbitda: null,
  negativeEquity: false,
  paysDividend: false,
};
const stock = (over: Partial<StockFacts> = {}): StockFacts => ({
  exchange: "XNAS",
  asset_type: "action",
  industry: "Banking",
  marketCap: 20_000,
  figures,
  ...over,
});

describe("filtres de chaque personne", () => {
  it("un marché ou un type d'actif désactivé ne donne rien", () => {
    expect(passesFilters(stock(), prefs())).toBe(true);
    expect(passesFilters(stock(), prefs({ scan_exchanges: ["XPAR"] }))).toBe(false);
    expect(passesFilters(stock(), prefs({ scan_asset_types: ["etf"] }))).toBe(false);
  });
  it("un secteur exclu ou une capitalisation trop petite est écarté", () => {
    expect(passesFilters(stock(), prefs({ excluded_sectors: ["finance"] }))).toBe(false);
    expect(passesFilters(stock(), prefs({ min_market_cap: 20 }))).toBe(true);
    expect(passesFilters(stock(), prefs({ min_market_cap: 21 }))).toBe(false);
  });
  it("une note sous le minimum est écartée, une note absente est gardée", () => {
    expect(passesFilters(stock(), prefs({ min_stars: 3 }))).toBe(true);
    expect(passesFilters(stock(), prefs({ min_stars: 3.5 }))).toBe(false);
    expect(passesFilters(stock({ figures: null }), prefs({ min_stars: 5 }))).toBe(true);
  });
  it("range les secteurs de Finnhub", () => {
    expect(sectorOf("Semiconductors")).toBe("technology");
    expect(sectorOf("Pharmaceuticals")).toBe("health");
    expect(sectorOf("Aerospace & Defense")).toBe("industrials");
    expect(sectorOf(null)).toBeNull();
  });
});

/** 270 days rising by 0.5, the last one breaking out with three times the usual volume. */
const rising: Bar[] = Array.from({ length: 270 }, (_, i) => {
  const close = 100 + i * 0.5 + (i === 269 ? 5 : 0);
  return {
    date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
    high: close + 1,
    low: close - 1,
    close,
    volume: i === 269 ? 3000 : 1000,
  };
});
const falling = rising.map((b, i) => ({ ...b, close: 300 - i }));

describe("types de signaux", () => {
  it("une cassure désactivée ne crée plus de signal", () => {
    expect(detectSignal(rising, prefs())?.type).toBe("cassure");
    expect(detectSignal(rising, prefs({ breakout_enabled: false }))).toBeNull();
  });
  it("le filtre de l'indice bloque les signaux seulement quand il est actif", () => {
    expect(marketAllows(falling, prefs())).toBe(false);
    expect(marketAllows(null, prefs())).toBe(false);
    expect(marketAllows(falling, prefs({ index_filter: false }))).toBe(true);
  });
});

it("l'aperçu rejoue les règles et ne compte pas deux fois un signal actif", () => {
  const since = rising.at(-5)!.date;
  expect(replaySignals(rising, rising, prefs(), since)).toHaveLength(1);
  expect(replaySignals(rising, rising, prefs({ volume_threshold: 4 }), since)).toHaveLength(0);
  const next = { ...rising.at(-1)!, date: "2026-12-31", close: 241, high: 242, volume: 5000 };
  expect(replaySignals([...rising, next], rising, prefs(), since)).toHaveLength(1);
});

describe("profils", () => {
  const mine = prefs({ capital: 5000, currency: "USD", notification_channels: ["app", "push"] });
  it("chaque profil est enregistrable, distinct, et garde le capital et les canaux", () => {
    for (const name of PROFILES) {
      const next = applyProfile(mine, name);
      expect(preferencesSchema.safeParse(next).success).toBe(true);
      expect(changedFields(mine, next)).not.toEqual([]);
      expect(next).toMatchObject({
        capital: 5000,
        currency: "USD",
        notification_channels: ["app", "push"],
      });
      // Un ratio minimum au-dessus de l'objectif interdirait tout signal.
      expect(next.min_reward_risk).toBeLessThanOrEqual(next.reward_multiple);
    }
  });
  it("le capital du calculateur vaut 2 000 par défaut et survit à un profil", () => {
    expect(DEFAULT_PREFERENCES.calculator_capital).toBe(2000);
    const own = prefs({ capital: 47_000, calculator_capital: 3500 });
    for (const name of PROFILES) expect(applyProfile(own, name).calculator_capital).toBe(3500);
    expect(preferencesSchema.safeParse(prefs({ calculator_capital: 0 })).success).toBe(false);
  });
  it("réinitialiser revient aux règles d'origine sans toucher au capital", () => {
    const reset = resetPreferences(applyProfile(mine, "dynamique"));
    expect(changedFields(prefs({ capital: 5000, currency: "USD" }), reset)).toEqual([]);
  });
});
