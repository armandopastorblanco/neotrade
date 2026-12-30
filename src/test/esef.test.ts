import { describe, expect, it } from "vitest";

import { annualFigures, isOutdated, withSplits, type AnnualYear } from "@/lib/annual-figures";
import { isSameCompany, namePattern } from "@/lib/company-name";
import { createFactReader } from "@/lib/esef/facts";
import { readAccounts, WANTED_CONCEPTS } from "@/lib/esef/report";
import { DEFAULT_GRID, scoreFigures } from "@/lib/fundamentals";

type Row = [concept: string, year: number, value: number, over?: Record<string, unknown>];
const BALANCES = /Borrowings|Bonds|^Equity|^CashAnd/;

/** An xBRL-JSON report, laid out as filings.xbrl.org writes it. */
function report(rows: Row[]) {
  const facts = rows.map(([concept, year, value, over = {}], i) => {
    const { decimals = -6, ...dimensions } = over;
    const end = `${year + 1}-01-01T00:00:00`;
    return [
      `f-${i}`,
      {
        value: String(value),
        decimals,
        dimensions: {
          concept: `ifrs-full:${concept}`,
          entity: "scheme:TEST",
          period: BALANCES.test(concept) ? end : `${year}-01-01T00:00:00/${end}`,
          unit: concept.endsWith("PerShare") ? "iso4217:EUR/xbrli:shares" : "iso4217:EUR",
          ...dimensions,
        },
      },
    ];
  });
  return JSON.stringify(
    { documentInfo: { namespaces: { a: "b{" } }, facts: Object.fromEntries(facts) },
    null,
    1,
  );
}
/** Reads a report cut into small pieces, as it arrives from the network. */
function read(text: string, size = 7) {
  const reader = createFactReader(WANTED_CONCEPTS);
  for (let i = 0; i < text.length; i += size) reader.push(text.slice(i, i + size));
  return reader.finish();
}
const accounts = (...reports: Row[][]) => readAccounts(reports.map((r) => read(report(r)) ?? []));
const latest = (rows: Row[]) => accounts(rows)?.years[0];

const base: Row[] = [
  ["Revenue", 2025, 1331e6],
  ["ProfitLossAttributableToOwnersOfParent", 2025, 100e6],
  ["ProfitLoss", 2025, 110e6],
  ["EquityAttributableToOwnersOfParent", 2025, 500e6],
  ["Equity", 2025, 900e6],
  ["LongtermBorrowings", 2025, 300e6],
  ["CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings", 2025, 100e6],
  ["CashAndCashEquivalents", 2025, 150e6],
  ["ProfitLossFromOperatingActivities", 2025, 180e6],
  ["AdjustmentsForDepreciationAndAmortisationExpense", 2025, 70e6],
  ["DividendsPaidClassifiedAsFinancingActivities", 2025, 60e6],
  ["BasicEarningsLossPerShare", 2025, 2, { decimals: 2 }],
];
const without = (...names: string[]) => base.filter(([name]) => !names.includes(name));

describe("lecture des rapports annuels", () => {
  it("lit les huit postes, part du groupe pour le résultat et les capitaux propres", () => {
    expect(latest(base)).toEqual({
      end: "2025-12-31",
      revenue: 1331e6,
      netIncome: 100e6,
      equity: 500e6,
      debt: 400e6,
      cash: 150e6,
      operatingIncome: 180e6,
      depreciation: 70e6,
      dividends: 60e6,
      shares: 50e6,
    });
  });

  it("calcule les cinq critères à partir des postes", () => {
    const years = accounts(base, [
      ["ProfitLoss", 2022, 1],
      ["Revenue", 2022, 1000e6],
    ])?.years;
    const { figures, marketCap } = annualFigures(years ?? [], 30) ?? {};
    expect(marketCap).toBe(1500e6);
    // 1 500 / 100 ; (1 331 / 1 000)^(1/3) ; 100 / 500 ; (400 - 150) / (180 + 70) ; 60 / 100.
    expect(figures).toMatchObject({
      per: 15,
      revenueGrowth: 10,
      roe: 20,
      netDebtEbitda: 1,
      payout: 60,
    });
  });

  it("un poste absent donne un critère non noté, jamais une estimation", () => {
    const missing: [string, string][] = [
      ["Revenue", "growth"],
      ["CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings", "debt"],
      ["AdjustmentsForDepreciationAndAmortisationExpense", "debt"],
      ["DividendsPaidClassifiedAsFinancingActivities", "dividend"],
    ];
    for (const [name, criterion] of missing) {
      const { figures } = annualFigures(accounts(without(name))?.years ?? [], 30) ?? {};
      const { scores } = scoreFigures(figures!, "Industrials", DEFAULT_GRID);
      expect(scores[criterion as "debt"]).toEqual({ stars: null, reason: "missing" });
    }
  });

  it("deux valeurs contradictoires rendent le poste ambigu, un arrondi non", () => {
    const again = (value: number, over = {}): Row[] => [...base, ["Revenue", 2025, value, over]];
    expect(latest(again(1400e6))?.revenue).toBeNull();
    expect(latest(again(1300e6, { decimals: -8 }))?.revenue).toBe(1331e6);
  });

  it("ignore le détail par activité et les demi-années", () => {
    const noise: Row[] = [
      ...base,
      ["Revenue", 2025, 5e6, { "ifrs-full:SegmentsAxis": "x:Europe" }],
      ["Revenue", 2025, 6e6, { period: "2025-07-01T00:00:00/2026-01-01T00:00:00" }],
    ];
    expect(latest(noise)?.revenue).toBe(1331e6);
  });

  it("ne mélange pas le résultat du groupe et les capitaux propres totaux", () => {
    expect(latest(without("EquityAttributableToOwnersOfParent"))?.equity).toBeNull();
  });

  it("prend une année comparée dans le rapport le plus récent", () => {
    const recent: Row[] = [...base, ["Revenue", 2024, 1200e6], ["ProfitLoss", 2024, 1]];
    const older: Row[] = [
      ["Revenue", 2024, 1250e6],
      ["ProfitLoss", 2024, 1],
    ];
    expect(accounts(recent, older)?.years[1]?.revenue).toBe(1200e6);
  });

  it("refuse un rapport coupé pendant le téléchargement", () => {
    expect(read(report(base).slice(0, -40))).toBeNull();
  });
});

const year = (over: Partial<AnnualYear>): AnnualYear => ({
  end: "2025-12-31",
  revenue: null,
  netIncome: 100,
  equity: 500,
  debt: null,
  cash: null,
  operatingIncome: null,
  depreciation: null,
  dividends: null,
  shares: 10,
  ...over,
});

describe("calculs sur les comptes annuels", () => {
  it("une perte ou un EBITDA négatif garde sa note d'une étoile", () => {
    const loss = year({ netIncome: -5, debt: 9, cash: 1, operatingIncome: -4, depreciation: 1 });
    const { figures } = annualFigures([{ ...loss, dividends: 3 }], 30) ?? {};
    const { scores } = scoreFigures(figures!, null, DEFAULT_GRID);
    expect([scores.valuation.stars, scores.debt.stars, scores.dividend.stars]).toEqual([1, 1, 1]);
  });

  it("dividende par action : hausse retenue seulement au-delà de l'arrondi", () => {
    const change = (now: number) =>
      annualFigures([year({ dividends: now }), year({ end: "2024-12-31", dividends: 40 })], 30)
        ?.figures.dividendChange;
    expect(change(44)).toBe(10);
    expect(change(40.2)).toBeNull();
  });

  it("une division d'actions après les comptes ajuste le nombre d'actions", () => {
    const split = (date: string) => [{ date, ratio: 1.1 }];
    expect(withSplits([year({})], split("2026-06-08"), true)[0]?.shares).toBeCloseTo(11);
    expect(withSplits([year({})], split("2025-06-08"), true)[0]?.shares).toBe(10);
    // Before the report is out, or at Yahoo, nobody says whether the split is already counted.
    expect(withSplits([year({})], split("2026-02-01"), true)[0]?.shares).toBeNull();
    expect(withSplits([year({})], split("2026-06-08"), false)[0]?.shares).toBeNull();
  });

  it("avertit quand l'exercice a plus de 15 mois", () => {
    expect(isOutdated("2024-12-31", new Date("2026-03-30"))).toBe(false);
    expect(isOutdated("2024-12-31", new Date("2026-04-02"))).toBe(true);
  });
});

describe("recherche de la société par son nom", () => {
  it("ignore accents et forme juridique, pas un mot de plus", () => {
    expect(isSameCompany("L'Oréal S.A.", "L'OREAL")).toBe(true);
    expect(isSameCompany("KBC Group NV", "KBC GROEP")).toBe(true);
    expect(
      isSameCompany("L'Air Liquide S.A.", "L'AIR LIQUIDE SOCIETE ANONYME POUR L'ETUDE ET"),
    ).toBe(true);
    expect(isSameCompany("ING Groep N.V.", "ING BANK N.V.")).toBe(false);
    expect(isSameCompany("KBC Group NV", "KBC ANCORA")).toBe(false);
  });
  it("laisse toute lettre à la place d'un accent", () => {
    expect(namePattern("Hermès International Société en commandite par actions")).toBe(
      "HERM_S%INTERNATIONAL%",
    );
  });
});
