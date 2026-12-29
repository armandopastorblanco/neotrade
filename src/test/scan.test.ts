import { describe, expect, it } from "vitest";

import { averageTrueRange, signalOutcome, type Bar } from "@/lib/scan/indicators";
import { DEFAULT_RULES, detectSignal, earningsAreSoon, marketIsUp } from "@/lib/scan/rules";
import { positionSize } from "@/lib/trading";

const bar = (close: number, over: Partial<Bar> = {}): Bar => ({
  date: "2026-01-01",
  high: close + 1,
  low: close - 1,
  close,
  volume: 1000,
  ...over,
});
/** 260 days rising by 0.5 a day: the price stays about 12 above its 50-day average. */
const rising = Array.from({ length: 260 }, (_, i) => bar(100 + i * 0.5));
const last = rising.at(-1)!.close;
const with_ = (...days: Bar[]) => [...rising.slice(days.length), ...days];

describe("règles du moteur bourse", () => {
  it("règle 1 : le marché est fermé aux signaux sous la moyenne 200 jours de l'indice", () => {
    expect(marketIsUp(rising, DEFAULT_RULES)).toBe(true);
    expect(marketIsUp(with_(bar(120)), DEFAULT_RULES)).toBe(false);
    expect(marketIsUp(rising.slice(-199), DEFAULT_RULES)).toBeNull();
  });

  it("règle 2 : aucun signal quand la tendance est baissière, même avec un rebond", () => {
    const falling = Array.from({ length: 259 }, (_, i) => bar(300 - i * 0.5));
    expect(detectSignal([...falling, bar(175, { volume: 9000 })], DEFAULT_RULES)).toBeNull();
  });

  it("règle 3 : repli près de la MM50 puis clôture au-dessus du plus haut de la veille", () => {
    const dip = bar(219, { high: 220, low: 217 });
    expect(detectSignal(with_(dip, bar(221)), DEFAULT_RULES)?.type).toBe("repli");
    // Clôture égale au plus haut de la veille : pas de signal.
    expect(detectSignal(with_(dip, bar(220)), DEFAULT_RULES)).toBeNull();
    // Le même rebond, mais dont le creux est resté loin de la MM50.
    expect(detectSignal(with_(bar(228), bar(229.5)), DEFAULT_RULES)).toBeNull();
    // Le creux date de plus de 10 séances.
    const calm = Array.from({ length: 9 }, () => bar(228));
    expect(detectSignal(with_(dip, ...calm, bar(229.5)), DEFAULT_RULES)).toBeNull();
  });

  it("règle 4 : cassure du plus haut de 252 séances avec un volume supérieur à 1,5 fois", () => {
    const high = last + 1;
    const breakout = (close: number, volume: number) =>
      detectSignal([...rising, bar(close, { volume })], DEFAULT_RULES);
    expect(breakout(high + 1, 2000)?.type).toBe("cassure");
    expect(breakout(high, 2000)).toBeNull();
    expect(breakout(high + 1, 1500)).toBeNull();
  });

  it("règle 5 : stop à 2 ATR, objectif à 2 fois le risque", () => {
    const bars = [...rising, bar(last + 2, { volume: 2000 })];
    const atr = averageTrueRange(bars, 14)!;
    const signal = detectSignal(bars, DEFAULT_RULES)!;
    expect(signal.entry_price).toBe(last + 2);
    expect(signal.stop_price).toBeCloseTo(last + 2 - 2 * atr);
    expect(signal.target_price).toBeCloseTo(last + 2 + 4 * atr);
    expect(detectSignal(bars, { ...DEFAULT_RULES, min_reward_risk: 2.5 })).toBeNull();
  });

  it("règle 5 : un titre en USD et un capital en EUR sont convertis", () => {
    // 10 000 € x 1 % = 100 € = 110 $, pour 10 $ de risque par action.
    const r = positionSize({
      capital: 10000,
      riskPercent: 1,
      entry: 100,
      stop: 90,
      wholeUnits: true,
      rate: 1.1,
    });
    expect(r?.size).toBe(11);
    expect(r?.actualRisk).toBeCloseTo(100);
  });

  it("règle 6 : résultats proches jusqu'à 14 jours calendaires", () => {
    expect(earningsAreSoon("2026-02-15", "2026-02-01", DEFAULT_RULES)).toBe(true);
    expect(earningsAreSoon("2026-02-16", "2026-02-01", DEFAULT_RULES)).toBe(false);
    expect(earningsAreSoon(null, "2026-02-01", DEFAULT_RULES)).toBe(false);
  });

  it("repli et cassure le même jour : un seul signal, de type cassure", () => {
    const dip = bar(219, { high: 220, low: 217 });
    const signal = detectSignal(with_(dip, bar(last + 5, { volume: 5000 })), DEFAULT_RULES);
    expect(signal?.type).toBe("cassure");
  });
});

it("un signal se termine au stop ou à l'objectif, et le stop compte si les deux sont touchés", () => {
  const signal = {
    direction: "achat" as const,
    published_on: "2026-03-02",
    entry_price: 100,
    stop_price: 90,
    target_price: 120,
  };
  const day = (date: string, low: number, high: number) => bar(100, { date, low, high });
  expect(signalOutcome(signal, [day("2026-03-01", 80, 130)])).toBeNull();
  expect(signalOutcome(signal, [day("2026-03-02", 95, 120)])?.reason).toBe("objectif");
  expect(signalOutcome(signal, [day("2026-03-02", 89, 121)])?.reason).toBe("stop");
});
