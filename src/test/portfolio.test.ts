import { describe, expect, it } from "vitest";

import {
  computeBook,
  pastWeeks,
  pricesFit,
  saleStats,
  totalWithDividends,
  valueBook,
} from "@/lib/portfolio/compute";
import { MissingColumns, parseMovements, readAmount, readRate } from "@/lib/portfolio/parse";
import { importedJournal, journalStats, uniqueImported, latentGain } from "@/lib/portfolio/journal";

const HEADER = "Date,Ticker,Type,Quantity,Price per share,Total Amount,Currency,FX Rate";
const parse = (...lines: string[]) => parseMovements([HEADER, ...lines].join("\n"));
const book = (...lines: string[]) => computeBook(parse(...lines).movements);
const D = (day: string) => `2024-${day}T10:00:00.123Z`;

describe("Journal depuis le Sheet", () => {
  it("additionne les gains latents en EUR et refuse un total incomplet", () => {
    expect(latentGain([{ gainEur: 120 }, { gainEur: -50 }])).toBe(70);
    expect(latentGain([{ gainEur: 120 }, { gainEur: null }])).toBeNull();
    expect(latentGain([])).toBe(0);
  });
  const movements = () =>
    parse(
      `${D("01-01")},X,BUY - MARKET,10,USD 10,USD 101,USD,1.1`,
      `${D("01-02")},X,STOCK SPLIT,10,,USD 0,USD,1.1`,
      `${D("01-03")},X,RETURN OF CAPITAL,,,USD 1,USD,1.1`,
      `${D("01-04")},X,SELL - LIMIT,5,USD 8,USD 39,USD,1.2`,
      `${D("01-05")},X,DIVIDEND,,,USD 2,USD,1.2`,
    ).movements;

  it("additionne les dividendes nets au gain et laisse le total indisponible sans cours", () => {
    expect(totalWithDividends(14, 2)).toBe(16);
    expect(totalWithDividends(-20, 5)).toBe(-15);
    expect(totalWithDividends(null, 5)).toBeNull();
  });

  it("partage un dividende entre les actions vendues ensuite et celles encore détenues", () => {
    const entries = importedJournal(
      parse(
        `${D("01-01")},X,BUY - MARKET,100,USD 10,USD 1000,USD,1`,
        `${D("02-01")},X,DIVIDEND,,,USD 110,USD,1.1`,
        `${D("02-02")},X,DIVIDEND TAX (CORRECTION),,,USD -10,USD,1`,
        `${D("03-01")},X,SELL - LIMIT,30,USD 12,USD 360,USD,1`,
        `${D("04-01")},X,SELL - LIMIT,20,USD 12,USD 240,USD,1`,
      ).movements,
      [],
    );
    const share = (size: number) => entries.find((t) => t.size === size);
    expect(share(30)?.dividends).toBeCloseTo(30);
    expect(share(30)?.dividendsEur).toBeCloseTo(27);
    expect(share(20)?.dividends).toBeCloseTo(20);
    expect(share(50)?.dividends).toBeCloseTo(50);
    expect(share(50)?.dividendsEur).toBeCloseTo(45);
  });

  it("n'attribue pas à une vente un dividende versé après elle", () => {
    const [sale, open] = [true, false].map((closed) =>
      importedJournal(movements(), []).find((t) => (t.closed_on !== null) === closed),
    );
    expect(sale?.dividends).toBe(0);
    expect(open?.dividends).toBe(2);
    expect(open?.dividendsEur).toBeCloseTo(2 / 1.2);
  });

  it("un titre racheté repart sans les dividendes de la position soldée", () => {
    const b = book(
      `${D("01-01")},X,BUY - MARKET,10,EUR 10,EUR 100,EUR,1`,
      `${D("02-01")},X,DIVIDEND,,,EUR 8,EUR,1`,
      `${D("03-01")},X,SELL - LIMIT,10,EUR 10,EUR 100,EUR,1`,
      `${D("04-01")},X,BUY - MARKET,5,EUR 10,EUR 50,EUR,1`,
      `${D("05-01")},X,DIVIDEND,,,EUR 3,EUR,1`,
    );
    expect(b.sales[0]?.dividends).toBe(8);
    expect(b.open[0]?.dividends).toBe(3);
  });

  it("un dividende versé après la vente totale va aux ventes du dernier jour, selon leur quantité", () => {
    const b = book(
      `${D("01-01")},X,BUY - MARKET,50,EUR 10,EUR 500,EUR,1`,
      `${D("02-01")},X,SELL - LIMIT,10,EUR 10,EUR 100,EUR,1`,
      `2024-03-01T10:00:00Z,X,SELL - LIMIT,30,EUR 10,EUR 300,EUR,1`,
      `2024-03-01T11:00:00Z,X,SELL - LIMIT,10,EUR 10,EUR 100,EUR,1`,
      `${D("03-10")},X,DIVIDEND,,,EUR 20,EUR,1`,
    );
    expect(b.sales.map((s) => s.dividends)).toEqual([0, 15, 5]);
  });

  it("affiche chaque vente partielle et le solde ouvert, au coût pondéré avec frais, division et retour de capital", () => {
    const entries = importedJournal(movements(), [
      { ticker: "X", currency: "USD", symbol: "XXX", name: "Company" },
    ]);
    expect(entries).toHaveLength(2);
    expect(entries.find((t) => t.closed_on !== null)).toMatchObject({
      symbol: "XXX",
      name: "Company",
      size: 5,
      entry_price: 5,
      exit_price: 7.8,
      result: 14,
      resultEur: 14 / 1.2,
      opened_on: "2024-01-01",
      closed_on: "2024-01-04",
    });
    expect(entries.find((t) => t.closed_on === null)).toMatchObject({
      size: 15,
      entry_price: 5,
      result: null,
    });
  });

  it("compte les ventes en EUR au taux de leur date, sans inclure dividendes ni position ouverte", () => {
    const entries = importedJournal(movements(), []);
    const stats = journalStats([], entries, 1, 0);
    expect(stats.closedCount).toBe(1);
    expect(stats.openCount).toBe(1);
    expect(stats.realized).toBeCloseTo(14 / 1.2);
    expect(stats.averageGain).toBeCloseTo(14 / 1.2);
    expect(stats.winRate).toBe(100);
  });

  it("ne compte pas deux fois une exécution déjà saisie manuellement", () => {
    const entries = importedJournal(movements(), []);
    const sale = entries.find((t) => t.closed_on !== null)!;
    const manual = [{ ...sale, id: "manual" }];
    const unique = uniqueImported(entries, manual);
    expect(unique).toHaveLength(1);
    expect(journalStats(manual, unique, 1.2, 0).realized).toBeCloseTo(14 / 1.2);
    expect(uniqueImported(entries, [{ ...sale, size: 4 }])).toHaveLength(2);
  });

  it("donne des identifiants stables aux ventes et ne devine pas les titres non associés", () => {
    const input = movements().map((m, i) => ({ ...m, id: `movement-${i}` }));
    const a = importedJournal(input, []);
    expect(importedJournal([...input].reverse(), [])).toEqual(a);
    expect(a.find((t) => t.closed_on !== null)?.id).toBe("sheet:movement-3");
    expect(a.every((t) => t.symbol === "X" && t.name === null)).toBe(true);
  });
});

describe("lecture du Sheet", () => {
  it("retire les séparateurs de milliers de la quantité", () => {
    const { movements } = parse(
      `${D("01-02")},CMAB,BUY - MARKET,"1,200.00000000",EUR 3.82,EUR 4593.17,EUR,1`,
    );
    expect(movements[0]).toMatchObject({ quantity: 1200, price: 3.82, amount: 4593.17 });
  });

  it("sépare la devise du nombre, même négatif", () => {
    expect(readAmount("USD -1200.5")).toEqual({ currency: "USD", value: -1200.5 });
    expect(readAmount("EUR 400")).toEqual({ currency: "EUR", value: 400 });
  });

  it("lit le taux : 1 en euros, divisé par 10 000 au-delà de 100, à vérifier sinon", () => {
    expect(readRate("2000-01-01 0:00:00", "EUR")).toBe(1);
    expect(readRate("9941", "USD")).toBe(0.9941);
    expect(readRate("1.0263", "USD")).toBe(1.0263);
    const { movements } = parse(`${D("01-02")},,CASH TOP-UP,,,USD 10,USD,abc`);
    expect(movements[0]?.issues).toEqual(["taux"]);
  });

  it("écarte et compte les doublons, en gardant la copie la plus précise", () => {
    const { movements, report } = parse(
      `${D("01-02")},NVDA,STOCK SPLIT,438772896,,USD 0,USD,1.0767`,
      `${D("01-02")},NVDA,STOCK SPLIT,4.38772896,,USD 0,USD,1.0767`,
      ",,,,,,,",
    );
    expect(report).toEqual({ lines: 3, blank: 1, duplicates: 1, transfers: 0 });
    expect(movements.map((m) => m.quantity)).toEqual([4.38772896]);
  });

  it("recalcule une quantité qui s'écarte de plus de 5 % du montant", () => {
    const { movements } = parse(
      `${D("01-02")},KO,BUY - MARKET,320528846,USD 62.40,USD 200,USD,1.1`,
    );
    expect(movements[0]?.issues).toEqual(["quantite"]);
    expect(movements[0]?.quantity).toBeCloseTo(200 / 62.4);
  });

  it("ignore le transfert interne et garde un type inconnu à vérifier", () => {
    const { movements, report } = parse(
      `${D("01-02")},PYPL,TRANSFER FROM REVOLUT TRADING LTD TO REVOLUT SECURITIES EUROPE UAB,3,,USD 0,USD,1.1`,
      `${D("01-03")},PYPL,MERGER - STOCK,3,,USD 50,USD,1.1`,
    );
    expect(report.transfers).toBe(1);
    expect(movements.map((m) => m.issues)).toEqual([["type"]]);
    expect(computeBook(movements).cash).toEqual({});
  });

  it("nomme les colonnes absentes", () => {
    try {
      parseMovements("Date,Ticker,Type,Quantity,Price per share,Total Amount,Currency\n");
      expect.unreachable();
    } catch (error) {
      expect((error as MissingColumns).columns).toEqual(["FX Rate"]);
    }
  });
});

describe("calculs du portefeuille", () => {
  it("prix de revient moyen pondéré et plus-value de chaque vente, dans l'ordre des dates", () => {
    const b = book(
      `${D("03-01")},AI,SELL - LIMIT,5,EUR 30,EUR 150,EUR,1`,
      `${D("01-01")},AI,BUY - MARKET,10,EUR 10,EUR 100,EUR,1`,
      `${D("02-01")},AI,BUY - LIMIT,10,EUR 20,EUR 200,EUR,1`,
    );
    expect(b.open[0]).toMatchObject({ quantity: 15, averageCost: 15, openedOn: "2024-01-01" });
    expect(b.sales[0]?.result).toBe(75);
    expect(b.cash["EUR"]).toBe(-150);
  });

  it("une division ajoute des titres sans coût, un retour de capital baisse le coût", () => {
    const b = book(
      `${D("01-01")},X,BUY - MARKET,10,EUR 10,EUR 100,EUR,1`,
      `${D("02-01")},X,STOCK SPLIT,90,,EUR 0,EUR,1`,
      `${D("03-01")},X,RETURN OF CAPITAL,,,EUR 20,EUR,1`,
    );
    expect(b.open[0]).toMatchObject({ quantity: 100, cost: 80 });
    expect(b.cash["EUR"]).toBe(-80);
  });

  it("position clôturée : résultat, durée et statistiques des ventes", () => {
    const b = book(
      `${D("01-01")},X,BUY - MARKET,2,USD 50,USD 100,USD,1`,
      `${D("01-31")},X,SELL - STOP,2,USD 40,USD 80,USD,1.25`,
    );
    expect(b.open).toEqual([]);
    expect(b.closed[0]).toMatchObject({ days: 30, result: -20, resultEur: -16, percent: -20 });
    expect(saleStats(b.sales)).toEqual({
      wins: 0,
      losses: 1,
      averageGain: null,
      averageLoss: -16,
    });
  });

  it("signale une quantité vendue sans avoir été achetée", () => {
    const b = book(`${D("01-01")},X,SELL - MARKET,2,EUR 50,EUR 100,EUR,1`);
    expect(b.titles[0]?.remaining).toBe(-2);
    expect(b.realizedEur).toBe(0);
  });

  it("le gain total est la valeur moins les dépôts nets, et son détail en fait la somme", () => {
    const b = book(
      `${D("01-01")},,CASH TOP-UP,,,USD 1100,USD,1.1`,
      `${D("01-02")},X,BUY - MARKET,10,USD 50,USD 500,USD,1.1`,
      `${D("02-01")},X,DIVIDEND,,,USD 11,USD,1.1`,
      `${D("02-02")},X,DIVIDEND TAX (CORRECTION),,,USD -1.1,USD,1.1`,
      `${D("02-03")},,CUSTODY FEE,,,USD -2.2,USD,1.1`,
      `${D("03-01")},,CASH WITHDRAWAL,,,USD -110,USD,1.1`,
    );
    const v = valueBook(b, () => 60, 1);
    expect(b.netDepositsEur).toBeCloseTo(900);
    expect(v.totalEur).toBeCloseTo(600 + 497.7);
    expect(v.gain?.total).toBeCloseTo(197.7);
    expect(v.gain?.dividends).toBeCloseTo(9);
    expect(v.gain?.fees).toBeCloseTo(-2);
    expect(v.gain?.latent).toBeCloseTo(100);
  });

  it("ne donne aucun total tant qu'une position n'a pas de cours", () => {
    const b = book(
      `${D("01-01")},GZF,BUY - MARKET,10,EUR 10,EUR 100,EUR,1`,
      `${D("01-01")},,CASH TOP-UP,,,EUR 300,EUR,1`,
    );
    const v = valueBook(b, () => null, 1);
    expect(v.totalEur).toBeNull();
    expect(v.gain).toBeNull();
    expect(v.missing).toEqual([{ ticker: "GZF", currency: "EUR" }]);
  });

  it("reconstitue chaque lundi avec la dernière clôture de la semaine précédente", () => {
    const { movements } = parse(
      "2024-01-03T10:00:00Z,,CASH TOP-UP,,,EUR 100,EUR,1",
      "2024-01-03T11:00:00Z,X,BUY - MARKET,10,EUR 10,EUR 100,EUR,1",
    );
    const usd: [string, number][] = [
      ["2024-01-01", 1.1],
      ["2024-01-08", 1.1],
    ];
    const points = pastWeeks(movements, () => [["2024-01-01", 12]], usd, "2024-01-29");
    expect(points).toEqual([
      { week_on: "2024-01-08", value_eur: 120, net_deposits_eur: 100 },
      { week_on: "2024-01-15", value_eur: 120, net_deposits_eur: 100 },
      { week_on: "2024-01-22", value_eur: null, net_deposits_eur: 100 },
    ]);
  });
});

describe("empreinte des mouvements", () => {
  it("la même date en millisecondes ou microsecondes donne la même identité", () => {
    const a = parse("2026-01-01T10:00:00.123Z,X,BUY - MARKET,10,EUR 10,EUR 100,EUR,1");
    const b = parse("2026-01-01T10:00:00.123000Z,X,BUY - MARKET,10.000,EUR 10.0,EUR 100.00,EUR,1");
    expect(a.movements[0]?.identity).toBe(b.movements[0]?.identity);
  });
  it("un ajustement positif et négatif reste deux mouvements", () => {
    const b = book(
      `${D("01-01")},X,DIVIDEND TAX (CORRECTION),,,EUR 5,EUR,1`,
      `${D("01-01")},X,DIVIDEND TAX (CORRECTION),,,EUR -5,EUR,1`,
    );
    expect(b.dividends).toHaveLength(2);
    expect(b.dividendsEur).toBe(0);
  });
});

describe("répartitions du portefeuille", () => {
  it("compte les espèces et la devise pour que chaque répartition fasse 100 %", async () => {
    const { breakdowns } = await import("@/lib/portfolio/breakdown");
    const b = book(
      `${D("01-01")},,CASH TOP-UP,,,EUR 1000,EUR,1`,
      `${D("01-02")},X,BUY - MARKET,10,EUR 50,EUR 500,EUR,1`,
    );
    const v = valueBook(b, () => 50, 1);
    const parts = breakdowns(v, b.cash, 1, () => "technology");
    expect(parts.currency).toEqual([{ key: "EUR", valueEur: 1000, share: 100 }]);
    expect(parts.market.map((p) => p.share)).toEqual([50, 50]);
    expect(parts.sector.map((p) => p.share)).toEqual([50, 50]);
    expect(parts.topFive).toBe(50);
  });
});

describe("titre associé à un ticker", () => {
  const { movements } = parse(
    `${D("04-15")},RNL,BUY - MARKET,45,EUR 31.05,EUR 1402.84,EUR,1`,
    `${D("05-08")},RNL,BUY - MARKET,50,EUR 28.65,EUR 1441.81,EUR,1`,
  );
  const renault = { ticker: "RNL", currency: "EUR" };

  it("refuse l'obligation Renault à 330 € quand l'action a été achetée vers 30 €", () => {
    expect(pricesFit(movements, renault, { price: 330, closes: [["2024-12-30", 330]] })).toBe(
      false,
    );
  });

  it("compare aux cours de l'époque, même si l'action a beaucoup monté depuis", () => {
    const closes: [string, number][] = [
      ["2024-04-15", 31.4],
      ["2024-05-06", 28.9],
      ["2024-12-30", 120],
    ];
    expect(pricesFit(movements, renault, { price: 120, closes })).toBe(true);
  });
});
