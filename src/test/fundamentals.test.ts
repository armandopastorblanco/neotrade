import { describe, expect, it } from "vitest";

import {
  DEFAULT_GRID,
  limitsInOrder,
  scoreFigures,
  type Criterion,
  type Figures,
} from "@/lib/fundamentals";

const figures: Figures = {
  per: 12,
  revenueGrowth: 12,
  roe: 12,
  netDebtEbitda: 3,
  payout: 60,
  dividendChange: 5,
  loss: false,
  negativeEbitda: false,
  negativeEquity: false,
  paysDividend: true,
};
const score = (over: Partial<Figures>, sector = "Technology") =>
  scoreFigures({ ...figures, ...over }, sector, DEFAULT_GRID);
const stars = (criterion: Criterion, over: Partial<Figures>, sector?: string) =>
  score(over, sector).scores[criterion].stars;

describe("grille de notation fondamentale", () => {
  it("valorisation : PER, et 1 étoile pour un bénéfice négatif", () => {
    const list = [9, 12, 18, 30, 36].map((per) => stars("valuation", { per }));
    expect(list).toEqual([5, 4, 3, 2, 1]);
    expect(stars("valuation", { per: null, loss: true })).toBe(1);
  });

  it("croissance du chiffre d'affaires", () => {
    const list = [21, 12, 7, 3, -1].map((revenueGrowth) => stars("growth", { revenueGrowth }));
    expect(list).toEqual([5, 4, 3, 2, 1]);
  });

  it("rentabilité : ROE, non noté si les capitaux propres sont négatifs", () => {
    expect([26, 20, 12, 7, -3].map((roe) => stars("profitability", { roe }))).toEqual([
      5, 4, 3, 2, 1,
    ]);
    expect(stars("profitability", { roe: 40, negativeEquity: true })).toBeNull();
  });

  it("solidité : trésorerie nette, EBITDA négatif et sociétés financières", () => {
    const list = [0.4, 1, 2, 3, 5].map((netDebtEbitda) => stars("debt", { netDebtEbitda }));
    expect(list).toEqual([5, 4, 3, 2, 1]);
    expect(stars("debt", { netDebtEbitda: -2 })).toBe(5);
    expect(stars("debt", { netDebtEbitda: null, negativeEbitda: true })).toBe(1);
    for (const sector of ["Banking", "Insurance", "Financial Services"])
      expect(stars("debt", {}, sector)).toBeNull();
  });

  it("dividende : la 5e étoile demande un dividende en hausse", () => {
    const list = [30, 45, 60, 80, 120].map((payout) => stars("dividend", { payout }));
    expect(list).toEqual([5, 4, 3, 2, 1]);
    expect(stars("dividend", { payout: 30, dividendChange: 0 })).toBe(4);
    expect(stars("dividend", { payout: null, loss: true })).toBe(1);
    expect(stars("dividend", { payout: 0, paysDividend: false })).toBeNull();
  });

  it("sur une borne exacte, la note la plus basse s'applique", () => {
    const { scores } = score({ per: 10, revenueGrowth: 0, roe: 25, netDebtEbitda: 4, payout: 40 });
    expect(Object.values(scores).map((s) => s.stars)).toEqual([4, 1, 4, 1, 4]);
  });

  it("note globale : moyenne pondérée des critères notés, à la demi-étoile", () => {
    // 4 + 4 + 3 + 2 + 3 = 16, soit 3,2 en moyenne.
    expect(score({}).global).toBe(3);
    // Sans la dette : 14 / 4 = 3,5.
    expect(score({ netDebtEbitda: null }).global).toBe(3.5);
    const grid = { ...DEFAULT_GRID, debt: { ...DEFAULT_GRID.debt, weight: 6 } };
    expect(scoreFigures(figures, null, grid).global).toBe(2.5);
  });

  it("moins de 3 critères notés : pas de note globale", () => {
    expect(score({ per: null, revenueGrowth: null }).global).not.toBeNull();
    expect(score({ per: null, revenueGrowth: null, roe: null }).global).toBeNull();
  });

  it("refuse des seuils dans le désordre", () => {
    expect(limitsInOrder("valuation", [10, 15, 22, 35])).toBe(true);
    expect(limitsInOrder("valuation", [10, 15, 15, 35])).toBe(false);
    expect(limitsInOrder("growth", [0, 5, 10, 20])).toBe(false);
  });
});
