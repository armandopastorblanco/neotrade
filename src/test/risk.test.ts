import { describe, expect, it } from "vitest";

import { heldRisk, type RiskPosition, type SavedStop } from "@/lib/portfolio/risk";

const position = (over: Partial<RiskPosition> = {}): RiskPosition => ({
  ticker: "X",
  currency: "EUR",
  quantity: 10,
  averageCost: 100,
  openedOn: "2026-03-01",
  trailingStop: 90,
  ...over,
});
const typed = (stop_price: number, opened_on = "2026-03-01"): SavedStop => ({
  ticker: "X",
  currency: "EUR",
  opened_on,
  stop_price,
});

describe("risque ouvert du portefeuille", () => {
  it("additionne (prix de revient - stop) x quantité, en euros", () => {
    const usd = position({ ticker: "Y", currency: "USD", trailingStop: 80 });
    // 10 x 10 € + 10 x 20 $ à 1,25 $ pour 1 €.
    expect(heldRisk([position(), usd], [], 1.25)).toEqual({ riskEur: 260, withoutStop: 0 });
  });

  it("ne compte aucun risque quand le stop dépasse le prix de revient, sans réduire les autres", () => {
    const safe = position({ ticker: "Y", trailingStop: 130 });
    expect(heldRisk([safe, position()], [], null)).toEqual({ riskEur: 100, withoutStop: 0 });
  });

  it("applique le stop manuel seulement s'il est plus haut et saisi pour cette position", () => {
    expect(heldRisk([position()], [typed(95)], null).riskEur).toBe(50);
    expect(heldRisk([position()], [typed(85)], null).riskEur).toBe(100);
    expect(heldRisk([position()], [typed(95, "2025-01-01")], null).riskEur).toBe(100);
  });

  it("compte à part une position sans stop calculable, jamais pour zéro", () => {
    const unread = position({ ticker: "Y", trailingStop: null });
    expect(heldRisk([position(), unread], [], null)).toEqual({ riskEur: 100, withoutStop: 1 });
    const unconverted = position({ currency: "USD" });
    expect(heldRisk([unconverted], [], null)).toEqual({ riskEur: 0, withoutStop: 1 });
  });
});
