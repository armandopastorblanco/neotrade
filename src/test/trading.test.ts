import { describe, expect, it } from "vitest";

import {
  computeAlerts,
  computeStats,
  capitalOf,
  journalHoldings,
  limitAlerts,
  parseDecimal,
  positionSize,
  riskReward,
  tradePnl,
  type Alert,
  type TradeLike,
} from "@/lib/trading";

let n = 0;
function trade(over: Partial<TradeLike>): TradeLike {
  n += 1;
  return {
    id: `t${n}`,
    symbol: "AI",
    direction: "achat",
    entry_price: 100,
    exit_price: null,
    stop_price: 95,
    size: 10,
    opened_on: "2026-01-01",
    closed_on: null,
    created_at: `2026-01-01T00:00:${String(n).padStart(2, "0")}Z`,
    ...over,
  };
}
const closed = (exit: number, day: string) =>
  trade({ exit_price: exit, closed_on: `2026-02-${day}` });

describe("ratio gains / pertes réalisés", () => {
  it("calcule le ratio des moyennes indépendamment du nombre de ventes gagnantes", () => {
    const stats = computeStats(
      [closed(120, "01"), closed(110, "02"), closed(90, "03"), trade({})],
      0,
    );
    expect(stats.averageGain).toBe(150);
    expect(stats.averageLoss).toBe(-100);
    expect(stats.payoffRatio).toBe(1.5);
    expect(stats.profitFactor).toBe(3);
  });
  it("gère le ratio moyen sans ventes, sans pertes et sans gains", () => {
    expect(computeStats([], 0).payoffRatio).toBeNull();
    expect(computeStats([closed(110, "01")], 0).payoffRatio).toBe(Infinity);
    expect(computeStats([closed(90, "01")], 0).payoffRatio).toBe(0);
    expect(computeStats([closed(100, "01")], 0).payoffRatio).toBeNull();
  });
  it("divise les gains cumulés par les pertes absolues, sans les positions ouvertes", () => {
    const stats = computeStats(
      [closed(120, "01"), closed(110, "02"), closed(90, "03"), trade({})],
      0,
    );
    expect(stats.realized).toBe(200);
    expect(stats.profitFactor).toBe(3);
  });
  it("distingue aucune vente, aucune perte et aucune vente gagnante", () => {
    expect(computeStats([], 0).profitFactor).toBeNull();
    expect(computeStats([closed(110, "01")], 0).profitFactor).toBe(Infinity);
    expect(computeStats([closed(90, "01")], 0).profitFactor).toBe(0);
    expect(computeStats([closed(100, "01")], 0).profitFactor).toBeNull();
  });
});

describe("calculateur", () => {
  it("taille = capital × risque ÷ distance au stop", () => {
    const r = positionSize({
      capital: 10000,
      riskPercent: 1,
      entry: 50,
      stop: 46,
      wholeUnits: true,
    });
    expect(r).toMatchObject({ size: 25, maxRisk: 100, actualRisk: 100, value: 1250 });
  });
  it("arrondit vers le bas pour ne jamais dépasser le risque", () => {
    const r = positionSize({
      capital: 1000,
      riskPercent: 1,
      entry: 50,
      stop: 47,
      wholeUnits: true,
    });
    expect(r?.size).toBe(3);
  });
  it("ne perd pas une unité à cause des arrondis binaires", () => {
    const r = positionSize({
      capital: 10000,
      riskPercent: 1,
      entry: 100,
      stop: 99.9,
      wholeUnits: true,
    });
    expect(r?.size).toBe(1000);
  });
  it("refuse un stop égal à l'entrée", () => {
    expect(
      positionSize({ capital: 1000, riskPercent: 1, entry: 50, stop: 50, wholeUnits: true }),
    ).toBeNull();
  });
});

it("calcule le ratio gain/risque dans les deux sens", () => {
  expect(riskReward({ entry_price: 100, stop_price: 90, target_price: 130 })).toBe(3);
  expect(riskReward({ entry_price: 100, stop_price: 110, target_price: 80 })).toBe(2);
});

it("lit les nombres selon la langue choisie", () => {
  expect(parseDecimal("1 250,50", "fr")).toBe(1250.5);
  expect(parseDecimal("1.250", "fr")).toBe(1.25);
  expect(parseDecimal("1,250", "en")).toBe(1250);
  expect(parseDecimal("1,250.50", "en")).toBe(1250.5);
  expect(parseDecimal("0,512", "en")).toBe(0.512);
  expect(parseDecimal("1.250", "es")).toBe(1250);
  expect(parseDecimal("1.250,50", "es")).toBe(1250.5);
  expect(parseDecimal("abc", "fr")).toBeNull();
  expect(parseDecimal("", "fr")).toBeNull();
});

it("une vente gagne quand le prix baisse", () => {
  expect(tradePnl({ direction: "vente", entry_price: 100, exit_price: 90, size: 2 })).toBe(20);
});

describe("statistiques du journal", () => {
  it("taux de réussite, gain moyen, perte moyenne et drawdown", () => {
    // Résultats dans l'ordre de clôture : +200, −300, −150, +100 ; saisis dans le désordre.
    const s = computeStats(
      [closed(110, "09"), closed(120, "01"), closed(85, "05"), closed(70, "03"), trade({})],
      1000,
    );
    expect(s.winRate).toBe(50);
    expect(s.averageGain).toBe(150);
    expect(s.averageLoss).toBe(-225);
    expect(s.drawdown).toBe(450);
    expect(s.drawdownPercent).toBeCloseTo(37.5);
    expect(s.openCount).toBe(1);
  });
});

describe("alertes", () => {
  const base = {
    opportunities: [],
    awaited: [],
    watchlist: [],
    capital: 10000,
    riskPercent: 1,
    maxPositions: 10,
    maxSectorPercent: 100,
    holdings: [],
  };
  it("signale un risque au-dessus de la limite, pas à la limite", () => {
    expect(computeAlerts({ ...base, trades: [trade({ size: 20 })] })).toEqual([]);
    expect(computeAlerts({ ...base, trades: [trade({ size: 21 })] })[0]?.kind).toBe("risque");
  });
  it("signale plus de positions ouvertes que la limite, pas à la limite", () => {
    const open = (n: number) => Array.from({ length: n }, () => trade({}));
    const kinds = (n: number) =>
      computeAlerts({
        ...base,
        maxPositions: 2,
        trades: open(n),
        holdings: journalHoldings(open(n), {}, base.capital),
      }).map((a) => a.kind);
    expect(kinds(2)).not.toContain("positions");
    expect(kinds(3)).toContain("positions");
  });
  it("signale un secteur au-dessus de son exposition maximale", () => {
    // 2 trades de 1 000 sur un capital de 10 000 : 20 %.
    const trades = [trade({}), trade({})];
    const holdings = journalHoldings(trades, { AI: "technology" }, base.capital);
    const input = { ...base, trades, holdings };
    expect(computeAlerts({ ...input, maxSectorPercent: 20 })).toEqual([]);
    const [alert] = computeAlerts({ ...input, maxSectorPercent: 15 });
    expect(alert).toMatchObject({ kind: "secteur", sector: "technology", share: 20 });
  });
  it("respecte le nombre d'alertes par jour et l'heure d'envoi", () => {
    const alert = (id: string, date: string): Alert => ({ id, date, kind: "stop", symbol: id });
    const alerts = [alert("a", "2026-03-03"), alert("b", "2026-03-03"), alert("c", "2026-03-02")];
    const ids = (hour: number) =>
      limitAlerts(alerts, { max: 1, hour: 9 }, { day: "2026-03-03", hour }).map((a) => a.id);
    expect(ids(9)).toEqual(["a", "c"]);
    expect(ids(8)).toEqual(["c"]);
  });
  it("mesure les limites sur les positions réelles, pas sur le journal", () => {
    const held = { sector: "energy" as const, share: 18, date: "2026-01-05" };
    const alerts = computeAlerts({
      ...base,
      trades: [],
      maxPositions: 1,
      maxSectorPercent: 30,
      holdings: [held, held],
    });
    expect(alerts.map((a) => a.kind).sort()).toEqual(["positions", "secteur"]);
  });
  it("n'ajoute pas les résultats du journal à la valeur du portefeuille", () => {
    const trades = [closed(110, "01")]; // +100
    expect(capitalOf(trades, 5000, true)).toEqual({ start: 4900, now: 5000 });
    expect(capitalOf(trades, 5000, false)).toEqual({ start: 5000, now: 5100 });
  });
  it("signale une position ouverte sans stop", () => {
    expect(computeAlerts({ ...base, trades: [trade({ stop_price: null })] })[0]?.kind).toBe("stop");
  });
});
