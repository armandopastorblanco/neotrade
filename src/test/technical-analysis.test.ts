import { describe, expect, it } from "vitest";

import type { Bar } from "@/lib/scan/indicators";
import {
  computeTechnicalFigures,
  periodPerformance,
  rsi14,
  technicalVerdict,
  type TechnicalFigures,
} from "@/lib/technical-analysis";

const bar = (date: string, close: number, volume = 1000): Bar => ({
  date,
  high: close + 1,
  low: close - 1,
  close,
  volume,
});

const figures = (over: Partial<TechnicalFigures> = {}): TechnicalFigures => ({
  symbol: "X",
  name: "Example",
  currency: "EUR",
  close: 110,
  closeOn: "2026-06-30",
  shortAverage: 105,
  longAverage: 100,
  shortGap: 4.76,
  longGap: 10,
  longSlope20: 2,
  rsi14: 60,
  performance: { "1": 1, "3": 3, "6": 6, "12": 12 },
  relative: { "3": 1, "6": 2, "12": 3 },
  benchmark: { name: "S&P 500", close: 100, longAverage: 95, aboveLong: true },
  high52: 120,
  high52Distance: -8.33,
  low52: 80,
  low52Distance: 37.5,
  support20: 100,
  support60: 90,
  resistance20: 115,
  resistance60: 118,
  atr14: 3,
  atrPercent: 2.73,
  volume: 1000,
  volumeAverage50: 1000,
  volumeRatio: 1,
  limits: { rsi: 75, extensionPercent: 15, weightPercent: 15 },
  position: {
    averageCost: 100,
    gainPercent: 10,
    weightPercent: 10,
    stop: 90,
    stopKind: "trailing",
    stopDistancePercent: 22.22,
    target: 130,
    sellSignals: [],
    activeBuySignal: null,
    nextEarningsOn: null,
  },
  ...over,
});

describe("indicateurs de l’analyse technique", () => {
  it("calcule le RSI de Wilder et marque les séries trop courtes", () => {
    const rising = Array.from({ length: 20 }, (_, i) => bar(`2026-01-${String(i + 1).padStart(2, "0")}`, 100 + i));
    const falling = rising.map((b, i) => ({ ...b, close: 120 - i }));
    expect(rsi14(rising.slice(0, 14))).toBeNull();
    expect(rsi14(rising)).toBe(100);
    expect(rsi14(falling)).toBe(0);
    expect(rsi14(rising.map((b) => ({ ...b, close: 100 })))).toBe(50);
  });

  it("utilise des mois calendaires pour les performances et exige l’historique", () => {
    const bars = [
      bar("2025-06-13", 100),
      bar("2025-06-16", 100),
      bar("2025-12-16", 110),
      bar("2026-03-16", 120),
      bar("2026-05-15", 125),
      bar("2026-06-15", 132),
    ];
    expect(periodPerformance(bars, 12)).toBeCloseTo(32);
    expect(periodPerformance(bars, 3)).toBeCloseTo(10);
    expect(periodPerformance(bars, 1)).toBeCloseTo(5.6);
    expect(periodPerformance(bars.slice(1), 12)).toBeNull();
  });

  it("calcule les moyennes, niveaux, volume et position avec les mêmes indicateurs que le scan", () => {
    const bars = Array.from({ length: 320 }, (_, i) =>
      bar(new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), 100 + i * 0.1, 1000 + i),
    );
    const result = computeTechnicalFigures({
      symbol: "X",
      name: "Example",
      currency: "EUR",
      bars,
      benchmarkName: "S&P 500",
      benchmarkBars: bars,
      rules: {
        short_average_days: 50,
        long_average_days: 200,
        volume_days: 50,
        atr_days: 14,
        analysis_rsi_threshold: 75,
        analysis_extension_percent: 15,
        sell_weight_percent: 15,
      },
      position: {
        averageCost: 100,
        weightPercent: 10,
        stop: 120,
        stopKind: "trailing",
        target: 150,
        sellSignals: [],
        activeBuySignal: null,
        nextEarningsOn: null,
      },
    });
    expect(result.figures.close).toBeCloseTo(131.9);
    expect(result.figures.shortAverage).not.toBeNull();
    expect(result.figures.longAverage).not.toBeNull();
    expect(result.figures.atr14).not.toBeNull();
    expect(result.figures.volumeRatio).toBeCloseTo(1.019, 2);
    expect(result.figures.position.stopDistancePercent).toBeCloseTo(9.92, 1);
    expect(result.verdict.value).toBe("conserver");
  });
});

describe("verdict déterministe", () => {
  it("applique le stop avant tous les autres signaux", () => {
    const f = figures({ close: 80, position: { ...figures().position, stop: 90, weightPercent: 30 } });
    expect(technicalVerdict(f)).toEqual({ value: "vendre", rule: "stop" });
  });

  it("distingue tendance cassée, simple passage sous la MM200 et poids excessif", () => {
    expect(technicalVerdict(figures({ close: 90, shortAverage: 95, longAverage: 100 }))).toEqual({
      value: "vendre",
      rule: "trendDown",
    });
    expect(technicalVerdict(figures({ close: 90, shortAverage: 110, longAverage: 100 }))).toEqual({
      value: "alleger",
      rule: "belowLong",
    });
    expect(
      technicalVerdict(figures({ position: { ...figures().position, weightPercent: 16 } })),
    ).toEqual({ value: "alleger", rule: "weight" });
  });

  it("exige RSI et extension pour la surchauffe, puis les quatre conditions pour renforcer", () => {
    expect(technicalVerdict(figures({ rsi14: 80, shortGap: 16 }))).toEqual({
      value: "alleger",
      rule: "overbought",
    });
    expect(technicalVerdict(figures({ rsi14: 80, shortGap: 10 })).value).toBe("conserver");
    expect(
      technicalVerdict(
        figures({ position: { ...figures().position, activeBuySignal: "cassure" } }),
      ),
    ).toEqual({ value: "renforcer", rule: "buySignal" });
    expect(
      technicalVerdict(
        figures({
          position: { ...figures().position, activeBuySignal: "cassure" },
          benchmark: { ...figures().benchmark, aboveLong: false },
        }),
      ).value,
    ).toBe("conserver");
  });

  it("marque Surveiller quand les moyennes essentielles manquent", () => {
    expect(technicalVerdict(figures({ longAverage: null }))).toEqual({
      value: "surveiller",
      rule: "missing",
    });
  });
});
