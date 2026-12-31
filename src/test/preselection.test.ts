import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, preferencesSchema } from "@/lib/preferences";
import { preselect, readingBudget } from "@/lib/preselection/rules";
import type { Bar } from "@/lib/scan/indicators";
const rising: Bar[] = Array.from({ length: 300 }, (_, i) => ({
  date: new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10),
  close: 100 + i * 0.1,
  high: 101 + i * 0.1,
  low: 99 + i * 0.1,
  volume: 300000,
}));
const p = DEFAULT_PREFERENCES;
describe("présélection", () => {
  it("reprend la tendance du scan et retient un titre liquide proche de son plus haut", () => {
    expect(preselect(rising, "us", p)?.reason).toBe("high");
  });
  it("exclut un cours inférieur ou égal à 5", () => {
    expect(
      preselect(
        rising.map((b) => ({ ...b, close: 5, high: 5, low: 4 })),
        "us",
        p,
      ),
    ).toBeNull();
  });
  it("exige une liquidité US supérieure à 20 millions", () => {
    expect(
      preselect(
        rising.map((b) => ({ ...b, volume: 100000 })),
        "us",
        p,
      ),
    ).toBeNull();
  });
  it("utilise 5 millions en Europe", () => {
    expect(
      preselect(
        rising.map((b) => ({ ...b, volume: 50000 })),
        "europe",
        p,
      ),
    ).not.toBeNull();
  });
  it("exclut une tendance baissière même avec de la liquidité", () => {
    expect(preselect([...rising].reverse(), "us", p)).toBeNull();
  });
  it("attend un historique de 252 séances et les moyennes du scan", () => {
    expect(preselect(rising.slice(0, 200), "us", p)).toBeNull();
  });
  it("exclut un titre éloigné des deux niveaux", () => {
    const bars = rising.map((b, i) => (i === 299 ? { ...b, close: b.close * 1.15 } : b));
    expect(preselect(bars, "us", p)).toBeNull();
  });
  it("applique les seuils modifiés dans Réglages", () => {
    expect(preselect(rising, "us", { ...p, preselection_us_liquidity: 100000000 })).toBeNull();
    expect(preferencesSchema.safeParse({ ...p, preselection_us_limit: 151.5 }).success).toBe(false);
  });
});
const s = (symbol: string, exchange = "XNAS") => ({ symbol, exchange });
describe("plafond des lectures", () => {
  it("réserve les lectures de l’univers et des indices avant les candidats", () => {
    const r = readingBudget([s("A"), s("B")], [s("C"), s("D"), s("E")], 786);
    expect(r.accepted.map((x) => x.symbol)).toEqual(["C", "D"]);
    expect(r.reduced).toBe(1);
    expect(786 + 10 + r.plannedUs).toBe(800);
  });
  it("ne facture qu’une lecture pour un doublon", () => {
    const r = readingBudget([s("A"), s("A")], [s("A"), s("B"), s("B")], 0);
    expect(r.plannedUs).toBe(2);
    expect(r.accepted).toEqual([s("B")]);
  });
  it("les candidats européens ne consomment pas de lecture Twelve Data", () => {
    const r = readingBudget([s("A")], [s("C"), s("E", "XPAR")], 799);
    expect(r.accepted).toEqual([s("E", "XPAR")]);
    expect(r.reduced).toBe(1);
  });
  it("un budget épuisé reporte aussi les titres fixes sans dépasser 800", () => {
    const r = readingBudget([s("A"), s("E", "XPAR")], [s("B")], 800);
    expect(r.fixedAccepted).toEqual([s("E", "XPAR")]);
    expect(r.fixedDeferred).toBe(1);
    expect(r.plannedUs).toBe(0);
  });
  it("un budget inconnu ou épuisé interdit les candidats US", () => {
    expect(readingBudget([], [s("A")], 800).accepted).toEqual([]);
  });
});
