import { describe, expect, it } from "vitest";

import { isComplete, matchOrders, type PlacedOrder } from "@/lib/order-match";
import {
  needsAnswer,
  orderFigures,
  orderQuantity,
  orderWarnings,
  ordersOf,
  quantityForAmount,
  quantityProblem,
  revolutTickers,
  saleQuantity,
  type OrderFigures,
} from "@/lib/orders";
import type { Movement } from "@/lib/portfolio/compute";
import { positionSize } from "@/lib/trading";

describe("quantité d'un ordre", () => {
  it("arrondit un ordre limite à l'entier inférieur, jamais au supérieur", () => {
    expect(orderQuantity(12.99, "limite")).toBe(12);
    expect(orderQuantity(0.8, "limite")).toBe(0);
    expect(orderQuantity(0.1 * 3 * 10, "limite")).toBe(3);
  });

  it("préremplit un achat au nombre entier le plus proche du montant investi visé", () => {
    expect(quantityForAmount(2000, 100)).toBe(20);
    expect(quantityForAmount(2000, 110)).toBe(18);
    expect(quantityForAmount(2000, 65)).toBe(31);
    expect(quantityForAmount(2050, 100)).toBe(21);
  });

  it("vise le montant dans la devise de l'ordre et garde au moins une action", () => {
    // 2 000 € à 1,2 $ pour 1 € : 2 400 $ investis, soit 24 actions à 100 $.
    expect(quantityForAmount(2000 * 1.2, 100)).toBe(24);
    expect(quantityForAmount(2000, 5000)).toBe(1);
    expect(quantityForAmount(2000, 0)).toBeNull();
  });

  it("garde la fraction d'un ordre au marché", () => {
    expect(orderQuantity(12.345, "marche")).toBe(12.345);
    expect(orderQuantity(0.12345678, "marche")).toBe(0.12345678);
  });

  it("refuse une décimale en ordre limite et l'accepte au marché", () => {
    expect(quantityProblem(2.5, "limite")).toBe("whole");
    expect(quantityProblem(2.5, "marche")).toBeNull();
    expect(quantityProblem(2, "limite")).toBeNull();
    expect(quantityProblem(0, "limite")).toBe("positive");
    expect(quantityProblem(Number.NaN, "limite")).toBe("positive");
  });

  it("propose 25, 50 et 100 % de la quantité détenue", () => {
    expect([25, 50, 100].map((p) => saleQuantity(10.5, p, "limite"))).toEqual([2, 5, 10]);
    expect([25, 50, 100].map((p) => saleQuantity(10.5, p, "marche"))).toEqual([2.625, 5.25, 10.5]);
  });

  it("recalcule le montant et le risque avec la quantité affichée", () => {
    const size = positionSize({
      capital: 10_000,
      riskPercent: 1,
      entry: 120,
      stop: 90,
      wholeUnits: false,
      rate: 1.2,
    })!.size;
    const figures = (quantity: number) =>
      orderFigures({
        direction: "achat",
        quantity,
        price: 120,
        stop: 90,
        held: null,
        rate: 1.2,
        capitalEur: 10_000,
      });
    // 100 € at risk, 25 € per share: 4 shares exactly.
    expect(size).toBeCloseTo(4);
    expect(figures(4)).toMatchObject({ amount: 480, amountEur: 400, riskEur: 100, riskPercent: 1 });
    expect(figures(3)).toMatchObject({ amountEur: 300, riskEur: 75, riskPercent: 0.75 });
  });

  it("compte pour une vente le risque des actions gardées", () => {
    const sale = (quantity: number, stop: number | null) =>
      orderFigures({
        direction: "vente",
        quantity,
        price: 130,
        stop,
        held: { quantity: 10, averageCost: 100 },
        rate: 1,
        capitalEur: 10_000,
      }).riskEur;
    expect(sale(4, 90)).toBe(60);
    expect(sale(4, null)).toBeNull();
    expect(sale(10, null)).toBe(0);
  });
});

describe("avertissements", () => {
  const figures: OrderFigures = { amount: 1000, amountEur: 1000, riskEur: 50, riskPercent: 0.5 };
  const base = {
    direction: "achat" as const,
    type: "limite" as const,
    quantity: 10,
    figures,
    held: null,
    fromPosition: false,
    allowed: 10,
    oneShare: { amount: 100, amountEur: 100, riskEur: 150, riskPercent: 1.5 },
    riskLimit: 1,
    positions: { count: 3, limit: 10 },
    sector: null,
    capitalEur: 10_000,
    cashEur: 5000,
    earningsOn: null,
    pending: 0,
  };
  const kinds = (change: Partial<Parameters<typeof orderWarnings>[0]>) =>
    orderWarnings({ ...base, ...change }).map((w) => w.kind);

  it("ne dit rien d'un ordre dans les limites", () => {
    expect(kinds({})).toEqual([]);
  });

  it("propose la fraction ou une action quand une seule dépasse le risque autorisé", () => {
    expect(orderWarnings({ ...base, quantity: 0, allowed: 0.66 })).toEqual([
      { kind: "tooBig", fraction: 0.66, riskEur: 150, riskPercent: 1.5 },
    ]);
  });

  it("signale les limites, les espèces, le titre détenu et le ticket en cours", () => {
    expect(kinds({ positions: { count: 10, limit: 10 } })).toEqual(["positions"]);
    expect(kinds({ sector: { sector: "finance", share: 15, limit: 25 } })).toEqual([]);
    expect(kinds({ sector: { sector: "finance", share: 16, limit: 25 } })).toEqual(["sector"]);
    expect(kinds({ cashEur: 999 })).toEqual(["cash"]);
    expect(kinds({ held: { quantity: 1, averageCost: 1 } })).toEqual(["held"]);
    expect(kinds({ pending: 1, earningsOn: "2026-01-10" })).toEqual(["earnings", "pending"]);
  });

  it("indique la fraction que laisse une vente en ordre limite", () => {
    const sale = { direction: "vente" as const, held: { quantity: 10.45, averageCost: 100 } };
    expect(orderWarnings({ ...base, ...sale })).toEqual([{ kind: "fraction", rest: 0.45 }]);
    expect(kinds({ ...sale, type: "marche", quantity: 10.45 })).toEqual([]);
    expect(kinds({ ...sale, quantity: 11 })).toEqual(["oversell"]);
  });
});

describe("ticker Revolut", () => {
  const rows = [
    { ticker: "BYG", currency: "EUR", symbol: "BYG.F", name: "Bouygues SA" },
    { ticker: "GZF", currency: "EUR", symbol: null, name: null },
  ];
  it("vient de l'association, jamais d'une supposition", () => {
    const eur = (symbol: string, name: string) =>
      revolutTickers({ symbol, name, currency: "EUR" }, rows);
    expect(eur("BYG.F", "Bouygues")).toEqual(["BYG"]);
    expect(eur("EN.PA", "Bouygues")).toEqual(["BYG"]);
    expect(eur("ENGI.PA", "Engie")).toEqual([]);
    expect(revolutTickers({ symbol: "ABBV", name: "AbbVie", currency: "USD" }, rows)).toEqual([
      "ABBV",
    ]);
  });
});

describe("confirmation par la synchronisation", () => {
  const order = (id: string, change: Partial<PlacedOrder> = {}): PlacedOrder => ({
    id,
    ticker: "ABBV",
    currency: "USD",
    direction: "achat",
    quantity: 100,
    executed_quantity: 0,
    created_at: "2026-03-10T15:00:00+00:00",
    declined_movement_ids: [],
    ...change,
  });
  const move = (id: string, change: Partial<Movement> = {}): Movement => ({
    id,
    occurred_at: "2026-03-10T14:00:00Z",
    ticker: "ABBV",
    kind: "achat",
    quantity: 100,
    amount: 20_000,
    currency: "USD",
    fx_rate: 1.1,
    issues: [],
    ...change,
  });
  const match = (orders: PlacedOrder[], moves: Movement[], used: string[] = []) =>
    Object.fromEntries(matchOrders(orders, moves, new Set(used)));
  const found = (movementId: string) => ({ state: "found", movementId });

  it("accepte le jour du ticket et les suivants, pas la veille", () => {
    expect(match([order("t")], [move("m")])).toEqual({ t: found("m") });
    expect(match([order("t")], [move("m", { occurred_at: "2026-03-20T09:00:00Z" })])).toEqual({
      t: found("m"),
    });
    expect(match([order("t")], [move("m", { occurred_at: "2026-03-09T23:00:00Z" })])).toEqual({});
  });

  it("exige le même ticker, la même devise et le même sens", () => {
    for (const change of [{ ticker: "ABT" }, { currency: "EUR" }, { kind: "vente" as const }])
      expect(match([order("t")], [move("m", change)])).toEqual({});
  });

  it("accepte 2 % d'écart de quantité, pas davantage au-dessus", () => {
    expect(match([order("t")], [move("m", { quantity: 98 })])).toEqual({ t: found("m") });
    expect(isComplete(100, 98)).toBe(true);
    expect(match([order("t")], [move("m", { quantity: 102 })])).toEqual({ t: found("m") });
    expect(match([order("t")], [move("m", { quantity: 103 })])).toEqual({});
  });

  it("lit une quantité plus petite comme une exécution partielle, puis attend le reste", () => {
    expect(match([order("t")], [move("m", { quantity: 40 })])).toEqual({ t: found("m") });
    expect(isComplete(100, 40)).toBe(false);
    const rest = order("t", { executed_quantity: 40 });
    const moves = [move("m", { quantity: 40 }), move("n", { quantity: 60 })];
    expect(match([rest], moves, ["m"])).toEqual({ t: found("n") });
  });

  it("ne choisit pas entre plusieurs mouvements", () => {
    const ask = { state: "ask", movementIds: ["m", "n"] };
    expect(match([order("t")], [move("m"), move("n")])).toEqual({ t: ask });
    const parts = [move("m", { quantity: 40 }), move("n", { quantity: 30 })];
    expect(match([order("t")], parts)).toEqual({ t: ask });
    expect(match([order("t", { declined_movement_ids: ["m"] })], [move("m"), move("n")])).toEqual({
      t: found("n"),
    });
  });

  it("ne confirme qu'un ticket avec un mouvement", () => {
    expect(match([order("t")], [move("m")], ["m"])).toEqual({});
    const ask = { state: "ask", movementIds: ["m"] };
    expect(match([order("t"), order("u")], [move("m")])).toEqual({ t: ask, u: ask });
    // The fraction sold apart is the second ticket, not a part of the first.
    expect(
      match([order("t"), order("u", { quantity: 0.4 })], [move("m", { quantity: 0.4 })]),
    ).toEqual({ u: found("m") });
  });

  it("interroge le propriétaire après 14 jours, puis 14 jours après sa réponse", () => {
    const at = (day: number) => Date.UTC(2026, 2, day);
    const placed = { status: "passe" as const, placed_at: "2026-03-01T00:00:00Z", asked_at: null };
    expect(needsAnswer(placed, at(14))).toBe(false);
    expect(needsAnswer(placed, at(15))).toBe(true);
    expect(needsAnswer({ ...placed, asked_at: "2026-03-15T00:00:00Z" }, at(20))).toBe(false);
    expect(needsAnswer({ ...placed, status: "confirme" }, at(30))).toBe(false);
  });
});

describe("ordres dans le Journal", () => {
  it("rattache la vente à son mouvement et l'achat à sa position", () => {
    const title = { ticker: "ABBV", currency: "USD" };
    const buy = { ...title, id: "b", direction: "achat" as const, executed_on: "2026-03-10" };
    const sell = { ...title, id: "s", direction: "vente" as const, executed_on: "2026-04-10" };
    const later = { ...buy, id: "l", executed_on: "2026-05-01" };
    const links = [{ movement_id: "m", ticket_id: "s" }];
    const ids = (entry: { id: string; opened_on: string; closed_on: string | null }) =>
      ordersOf({ ...title, ...entry }, [buy, sell, later], links).map((o) => o.id);
    expect(ids({ id: "sheet:m", opened_on: "2026-03-10", closed_on: "2026-04-10" })).toEqual([
      "b",
      "s",
    ]);
    expect(ids({ id: "sheet:open:x", opened_on: "2026-05-01", closed_on: null })).toEqual(["l"]);
  });
});
