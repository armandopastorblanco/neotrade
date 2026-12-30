import { describe, expect, it } from "vitest";

import { DEFAULT_PREFERENCES } from "@/lib/preferences";
import {
  carryOver,
  detectSales,
  isActiveSale,
  saleCategory,
  type AnsweredCard,
  type SaleFacts,
} from "@/lib/sales";

const calm: SaleFacts = {
  close: 100,
  stop: { price: 90, manual: false },
  target: 120,
  longAverage: 95,
  gainPercent: 10,
  weightPercent: 5,
  valuationStars: 3,
  score: 3.5,
  previousScore: 3.5,
};
const kinds = (facts: Partial<SaleFacts>, rules = {}) =>
  detectSales({ ...calm, ...facts }, { ...DEFAULT_PREFERENCES, ...rules }).map((s) => s.kind);

describe("signaux de vente", () => {
  it("ne dit rien d'un titre sans raison de vendre, ni de chiffres inconnus", () => {
    expect(kinds({})).toEqual([]);
    expect(
      kinds({
        stop: null,
        target: null,
        longAverage: null,
        gainPercent: null,
        weightPercent: null,
        valuationStars: 1,
        score: null,
      }),
    ).toEqual([]);
  });
  it("stop touché, objectif atteint et tendance cassée suivent la clôture", () => {
    expect(kinds({ stop: { price: 100, manual: false } })).toEqual([]);
    expect(kinds({ stop: { price: 100.01, manual: true } })).toEqual(["stop"]);
    expect(kinds({ target: 100 })).toEqual(["target"]);
    expect(kinds({ longAverage: 100.01 })).toEqual(["trend"]);
  });
  it("valorisation tendue demande 1 étoile et plus de 30 % de plus-value", () => {
    expect(kinds({ valuationStars: 1, gainPercent: 30 })).toEqual([]);
    expect(kinds({ valuationStars: 2, gainPercent: 50 })).toEqual([]);
    expect(kinds({ valuationStars: 1, gainPercent: 30.1 })).toEqual(["valuation"]);
  });
  it("position trop lourde au-delà de 15 % du portefeuille", () => {
    expect(kinds({ weightPercent: 15 })).toEqual([]);
    expect(kinds({ weightPercent: 15.1 })).toEqual(["weight"]);
  });
  it("fondamentaux dégradés : 1 étoile perdue, ou moins de 2,5", () => {
    expect(kinds({ score: 3, previousScore: 3.5 })).toEqual([]);
    expect(kinds({ score: 3, previousScore: 4 })).toEqual(["fundamentals"]);
    expect(kinds({ score: 2.5, previousScore: null })).toEqual([]);
    expect(kinds({ score: 2, previousScore: null })).toEqual(["fundamentals"]);
  });
  it("chaque signal se désactive et suit son seuil", () => {
    expect(kinds({ weightPercent: 20 }, { sell_weight_enabled: false })).toEqual([]);
    expect(kinds({ weightPercent: 20 }, { sell_weight_percent: 25 })).toEqual([]);
    expect(kinds({ longAverage: 110 }, { sell_trend_enabled: false })).toEqual([]);
  });
  it("classe la carte en Protection dès qu'un signal protège", () => {
    expect(saleCategory(["target", "weight", "valuation"])).toBe("benefices");
    for (const kind of ["stop", "trend", "fundamentals"] as const)
      expect(saleCategory(["target", kind])).toBe("protection");
  });
});

describe("carte déjà ignorée ou vendue", () => {
  const card: AnsweredCard = {
    opened_on: "2026-01-02",
    published_on: "2026-03-01",
    answer: "ignoree",
    answered_kinds: ["weight"],
    kinds: ["weight"],
  };
  const next = (list: AnsweredCard["kinds"], openedOn = card.opened_on) => {
    const answers = carryOver(card, { openedOn, kinds: list }, "2026-03-10");
    return { ...answers, active: isActiveSale({ ...answers, kinds: list }) };
  };
  it("ne revient pas pour le même signal", () => {
    expect(next(["weight"])).toMatchObject({ active: false, published_on: "2026-03-01" });
  });
  it("revient à la date du jour avec un nouveau signal, ou pour une nouvelle position", () => {
    expect(next(["weight", "stop"])).toMatchObject({ active: true, published_on: "2026-03-10" });
    expect(next(["weight"], "2026-03-09")).toMatchObject({ active: true, answer: null });
  });
});
