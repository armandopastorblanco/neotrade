import { describe, expect, it } from "vitest";

import { DEFAULT_PREFERENCES } from "@/lib/preferences";
import { chartPoints, heldStop, periodStart, trailingStop } from "@/lib/scan/chart";
import { positionTarget } from "@/lib/portfolio/targets";
import { averageTrueRange, movingAverage, type Bar } from "@/lib/scan/indicators";
import { otherMarket, TRADINGVIEW_PATTERN, tradingViewSymbol } from "@/lib/tradingview";

const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
/** Every day moves by 2 between its low and its high, so the ATR is 2. */
const flat = (closes: number[]): Bar[] =>
  closes.map((close, i) => ({
    date: day(i),
    high: close + 1,
    low: close - 1,
    close,
    volume: 1000,
  }));
const rules = DEFAULT_PREFERENCES;

describe("graphique des niveaux", () => {
  it("trace les moyennes du scan, et rien avant qu'elles existent", () => {
    const bars = flat(Array.from({ length: 210 }, (_, i) => 100 + i));
    const points = chartPoints(bars, 50, 200);
    expect(points[48]?.short).toBeNull();
    expect(points[49]?.short).toBeCloseTo(124.5);
    expect(points[198]?.long).toBeNull();
    expect(points.at(-1)?.long).toBe(movingAverage(bars, 200));
  });

  it("commence chaque période à la première séance connue", () => {
    const points = flat(Array.from({ length: 150 }, () => 100));
    // The last day is 30 May: 30 February does not exist, so the period starts on 2 March.
    expect(periodStart(points, "3m")).toBe("2026-03-02");
    expect(periodStart(points, "1y")).toBe(points[0]?.date);
    expect(periodStart(points, "all")).toBe(points[0]?.date);
  });
});

describe("stop suiveur", () => {
  it("vaut la plus haute clôture depuis l'achat moins 3 x ATR 14 par défaut", () => {
    // 150 was reached before the purchase, so it does not count.
    const bars = flat([150, ...Array.from({ length: 60 }, () => 100)]);
    const settled = averageTrueRange(bars, 14)!;
    expect(trailingStop(bars, day(60), rules)).toBeCloseTo(100 - 3 * settled);
  });

  it("suit son propre réglage, pas celui du stop d'entrée", () => {
    const bars = flat(Array.from({ length: 60 }, () => 100));
    const wide = { ...rules, atr_multiple: 9 };
    expect(trailingStop(bars, day(30), wide)).toBeCloseTo(94);
    expect(trailingStop(bars, day(30), { ...rules, trailing_atr_multiple: 4 })).toBeCloseTo(92);
  });

  it("monte avec le cours et ne redescend jamais", () => {
    const rise = Array.from({ length: 30 }, (_, i) => 100 + i);
    const crash = [90, 120, 80, 110, 70];
    const bars = flat([...Array.from({ length: 20 }, () => 100), ...rise, ...crash]);
    const stops = bars.map((_, i) => trailingStop(bars.slice(0, i + 1), day(0), rules) ?? 0);
    stops.slice(1).forEach((stop, i) => expect(stop).toBeGreaterThanOrEqual(stops[i] ?? 0));
    expect(stops[49]).toBeGreaterThan(stops[20] ?? 0);
  });

  it("cède la place au stop manuel seulement quand il est plus haut", () => {
    expect(heldStop(94, 96)).toEqual({ kind: "manualStop", price: 96 });
    expect(heldStop(94, 90)).toEqual({ kind: "trailing", price: 94 });
    expect(heldStop(94, null)).toEqual({ kind: "trailing", price: 94 });
  });
});

describe("objectif d'un titre détenu", () => {
  const position = {
    ticker: "ABBV",
    currency: "USD",
    openedOn: "2026-03-10",
    symbol: "ABBV",
    name: "AbbVie",
  };
  const signal = {
    symbol: "ABBV",
    name: "AbbVie",
    exchange: "XNYS",
    currency: "USD",
    direction: "achat" as const,
    signal_type: "repli",
    published_on: "2026-03-01",
    closed_on: null,
    target_price: 316,
  };
  const typed = { ticker: "ABBV", currency: "USD", opened_on: "2026-03-10", target_price: 330 };

  it("reste vide tant que rien n'est saisi ni suivi", () => {
    expect(positionTarget(position, [], [])).toBeNull();
  });
  it("reprend l'objectif de l'opportunité suivie dont vient la position", () => {
    expect(positionTarget(position, [], [signal])).toEqual({ price: 316, from: "opportunity" });
  });
  it("ignore une opportunité parue après l'achat, déjà terminée ou fictive", () => {
    for (const other of [
      { ...signal, published_on: "2026-03-11" },
      { ...signal, closed_on: "2026-03-05" },
      { ...signal, signal_type: null },
      { ...signal, symbol: "ABT", name: "Abbott" },
    ])
      expect(positionTarget(position, [], [other])).toBeNull();
  });
  it("préfère l'objectif saisi, même vidé, mais pas celui d'une ancienne position", () => {
    expect(positionTarget(position, [typed], [signal])?.price).toBe(330);
    expect(positionTarget(position, [{ ...typed, target_price: null }], [signal])).toBeNull();
    const older = { ...typed, opened_on: "2025-01-05" };
    expect(positionTarget(position, [older], [signal])?.price).toBe(316);
  });
});

describe("symbole TradingView", () => {
  it("suit la place de cotation", () => {
    const expected = {
      XNAS: "NASDAQ:A",
      XNYS: "NYSE:A",
      XPAR: "EURONEXT:A",
      XAMS: "EURONEXT:A",
      XBRU: "EURONEXT:A",
      XLIS: "EURONEXT:A",
      XETR: "XETR:A",
      XMAD: "BME:A",
    };
    for (const [exchange, symbol] of Object.entries(expected)) {
      expect(tradingViewSymbol("A", exchange)).toBe(symbol);
      expect(symbol).toMatch(TRADINGVIEW_PATTERN);
    }
  });
  it("connaît les petites places du portefeuille, sans confondre une classe d'actions", () => {
    expect(otherMarket("BYG.F")?.tradingView).toBe("FWB:BYG");
    expect(otherMarket("1VRA.HA")?.tradingView).toBe("HAN:1VRA");
    expect(otherMarket("BRK.B")).toBeNull();
  });
});
