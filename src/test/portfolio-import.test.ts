import { describe, expect, it } from "vitest";

import { computeBook, type Movement } from "@/lib/portfolio/compute";
import { applyPlan, matchManual, movementWarnings, planImport } from "@/lib/portfolio/match";
import {
  amountOf,
  modelCsv,
  plain,
  readFile,
  readLooseNumber,
  withDayRates,
  type ColumnMapping,
  type FileReading,
} from "@/lib/portfolio/model";

const TODAY = "2026-12-31";
const HEADER =
  "Date;Type;Symbole;Nom;ISIN;Quantité;Prix unitaire;Montant;Devise;Frais;Taux de change vers EUR";
function read(text: string, mapping: ColumnMapping | null = null): FileReading {
  const reading = readFile(text, mapping, TODAY);
  if (reading.format === "a-relier") throw new Error("Columns are not linked");
  return reading;
}
const model = (...lines: string[]) => read([HEADER, ...lines].join("\n"));

describe("modèle NeoTrade", () => {
  it.each(["fr", "en", "es"] as const)("relit son propre modèle, en %s", (lang) => {
    const { format, lines, errors } = read(modelCsv(lang));
    expect(format).toBe("neotrade");
    expect(errors).toEqual([]);
    expect(lines.map((l) => [l.kind, l.quantity, l.amount])).toEqual([
      ["depot", null, 1000],
      ["achat", 10, 533],
      ["dividende", null, 7.9],
      ["vente", 4, 219],
    ]);
    expect(computeBook(lines).cash["EUR"]).toBeCloseTo(1000 - 533 + 7.9 + 219);
  });

  it("reconnaît les huit types et leur sens", () => {
    const { lines } = model(
      "2026-01-01;Dépôt;;;;;;1000;EUR;;",
      "2026-01-02;achat;X;;;10;10;101;EUR;1;",
      "2026-01-03;division;X;;;10;;;EUR;;",
      "2026-01-04;remboursement de capital;X;;;;;5;EUR;;",
      "2026-01-05;dividende;X;;;;;3;EUR;;",
      "2026-01-06;vente;X;;;5;6;29;EUR;1;",
      "2026-01-07;retrait;;;;;;50;EUR;;",
      "2026-01-08;frais;;;;;;2;EUR;;",
    );
    const book = computeBook(lines);
    expect(book.cash["EUR"]).toBeCloseTo(1000 - 101 + 5 + 3 + 29 - 50 - 2);
    expect(book.netDepositsEur).toBe(950);
    expect(book.open[0]).toMatchObject({ ticker: "X", quantity: 15 });
    expect(book.open[0]?.averageCost).toBeCloseTo(96 / 20);
  });

  it("accepte la virgule ou le point-virgule, le point ou la virgule décimale et jj/mm/aaaa", () => {
    const semicolon = model("05/02/2026;achat;X;;;1 200,5;1,5;1.800,75;EUR;;");
    const comma = read(
      `${HEADER.replaceAll(";", ",")}\n2026-02-05,achat,X,,,1200.5,1.5,"1,800.75",EUR,,`,
    );
    for (const { lines } of [semicolon, comma])
      expect(lines[0]).toMatchObject({ quantity: 1200.5, price: 1.5, amount: 1800.75 });
    expect(semicolon.lines[0]?.identity).toBe(comma.lines[0]?.identity);
    expect(readLooseNumber("0,125", ".")).toBe(0.125);
    expect(readLooseNumber("1,234", ".")).toBe(1234);
    expect(readLooseNumber("1,234", ",")).toBe(1.234);
  });

  it("calcule un montant absent, frais compris", () => {
    const { lines } = model(
      "2026-01-02;achat;X;;;10;10;;EUR;1;",
      "2026-01-03;vente;X;;;10;10;;EUR;1;",
    );
    expect(lines.map((l) => l.amount)).toEqual([101, 99]);
    expect(amountOf("vente", 10, 10, 1)).toBe(99);
  });

  it("donne la raison de chaque ligne en erreur et n'importe pas ces lignes", () => {
    const { lines, errors } = model(
      "31/02/2026;achat;X;;;1;1;1;EUR;;",
      "2027-01-01;achat;X;;;1;1;1;EUR;;",
      "2026-01-01;échange;X;;;1;1;1;EUR;;",
      "2026-01-01;achat;;;;1;1;1;EUR;;",
      "2026-01-01;achat;X;;;abc;1;1;EUR;;",
      "2026-01-01;dépôt;;;;;;;EUR;;",
      "2026-01-01;dépôt;;;;;;5;GBP;;",
    );
    expect(lines).toEqual([]);
    expect(errors.map((e) => [e.line, e.reasons])).toEqual([
      [2, ["date"]],
      [3, ["futur"]],
      [4, ["type"]],
      [5, ["titre"]],
      [6, ["quantite"]],
      [7, ["montant"]],
      [8, ["devise"]],
    ]);
  });

  it("signale un montant à plus de 5 % de quantité × prix sans changer la quantité", () => {
    const { lines } = model("2026-01-02;achat;X;;;10;10;120;EUR;;");
    expect(lines[0]).toMatchObject({ quantity: 10, amount: 120, issues: ["ecart"] });
  });

  it("lit le taux en euros pour un dollar, le complète et corrige un taux à l'envers", () => {
    const { lines } = model(
      "2026-01-02;dépôt;;;;;;100;USD;;0,8",
      "2026-01-03;dépôt;;;;;;100;USD;;",
      "2026-01-04;dépôt;;;;;;100;USD;;1,25",
    );
    expect(lines.map((l) => l.fx_rate)).toEqual([1.25, null, 0.8]);
    const fixed = withDayRates(lines, () => 1.25);
    expect(fixed.map((l) => [l.fx_rate, l.issues])).toEqual([
      [1.25, []],
      [1.25, []],
      [1.25, ["taux"]],
    ]);
  });
});

describe("association de colonnes", () => {
  const file = [
    "Jour,Opération,Produit,ISIN,Titres,Cours,Total",
    "02/01/2026,Achat comptant,Air Liquide,FR0000120073,10,160.5,1605",
    "05/01/2026,Virement,,,,,300",
  ].join("\n");
  const mapping: ColumnMapping = {
    columns: {
      date: "Jour",
      type: "Opération",
      nom: "Produit",
      isin: "ISIN",
      quantite: "Titres",
      prix: "Cours",
      montant: "Total",
    },
    currency: "EUR",
    types: { "achat comptant": "achat", virement: "depot" },
  };

  it("demande de relier un format inconnu, avec les libellés de la colonne du type", () => {
    const reading = readFile(file, null, TODAY);
    if (reading.format !== "a-relier") throw new Error("The columns were not asked for");
    expect(reading.request.values["Opération"]).toEqual(["Achat comptant", "Virement"]);
    expect(reading.request.suggestion.columns).toMatchObject({ date: "Jour", isin: "ISIN" });
  });

  it("lit le fichier une fois relié, l'ISIN tenant lieu de symbole absent", () => {
    const { format, lines, errors } = read(file, mapping);
    expect(format).toBe("autre");
    expect(errors).toEqual([]);
    expect(lines[0]).toMatchObject({
      kind: "achat",
      ticker: "FR0000120073",
      name: "Air Liquide",
      quantity: 10,
      amount: 1605,
      currency: "EUR",
    });
    expect(lines[1]).toMatchObject({ kind: "depot", amount: 300, ticker: null });
  });

  it("redemande quand un libellé est nouveau, sauf pour la synchronisation du lundi", () => {
    const next = `${file}\n06/01/2026,Vente comptant,Air Liquide,FR0000120073,2,170,340`;
    expect(readFile(next, mapping, TODAY).format).toBe("a-relier");
    const alone = readFile(next, mapping, TODAY, { canAsk: false });
    expect(alone).toMatchObject({ format: "autre", errors: [{ line: 4, reasons: ["type"] }] });
  });

  it("ignore les libellés que la personne a écartés", () => {
    const types = { ...mapping.types, [plain("Virement")]: "ignorer" as const };
    const { lines, report } = read(file, { ...mapping, types });
    expect(lines).toHaveLength(1);
    expect(report.transfers).toBe(1);
  });
});

describe("anti-doublon entre saisie et import", () => {
  const move = (id: string, day: string, quantity: number, more: Partial<Movement> = {}) => ({
    id,
    fingerprint: id,
    occurred_at: `${day}T12:00:00Z`,
    ticker: "RNL",
    kind: "achat" as const,
    quantity,
    amount: quantity * 40,
    currency: "EUR",
    fx_rate: 1,
    issues: [],
    ...more,
  });
  const none = () => null;

  it("remplace un mouvement à 1 jour et 2 % près, sans ajouter de seconde ligne", () => {
    const typed = move("m", "2026-03-10", 50);
    const line = move("l", "2026-03-11", 50.9);
    const plan = planImport([line], new Set(), [typed], none, {});
    expect(plan).toMatchObject({ add: [], questions: [], replace: [{ id: "m" }] });
    const [position] = computeBook(applyPlan([typed], plan)).open;
    expect(position?.quantity).toBe(50.9);
  });

  it("garde les deux au-delà de 1 jour, de 2 %, ou pour un autre sens ou un autre titre", () => {
    const typed = [move("m", "2026-03-10", 50)];
    for (const other of [
      move("l", "2026-03-12", 50),
      move("l", "2026-03-10", 51.1),
      move("l", "2026-03-10", 50, { kind: "vente" }),
      move("l", "2026-03-10", 50, { ticker: "BNP" }),
      move("l", "2026-03-10", 50, { currency: "USD" }),
    ])
      expect(planImport([other], new Set(), typed, none, {}).add).toHaveLength(1);
  });

  it("reconnaît le même titre sous un autre code quand les deux sont associés", () => {
    const typed = move("m", "2026-03-10", 50, { ticker: "RNO.PA" });
    const line = move("l", "2026-03-10", 50);
    expect(matchManual([line], [typed], () => "RNO.PA").get(line)).toEqual({
      state: "found",
      id: "m",
    });
  });

  it("ne choisit pas entre deux mouvements saisis ni entre deux lignes, et attend la réponse", () => {
    const typed = [move("a", "2026-03-10", 50), move("b", "2026-03-11", 50)];
    const line = move("l", "2026-03-10", 50);
    const asked = planImport([line], new Set(), typed, none, {});
    expect(asked).toMatchObject({ add: [], replace: [], questions: [{ ids: ["a", "b"] }] });
    expect(planImport([line], new Set(), typed, none, { l: "b" }).replace[0]?.id).toBe("b");
    expect(planImport([line], new Set(), typed, none, { l: null }).add).toHaveLength(1);

    const lines = [move("x", "2026-03-10", 50), move("y", "2026-03-10", 50)];
    expect(planImport(lines, new Set(), [typed[0]!], none, {}).questions).toHaveLength(2);
    // The same typed movement cannot be replaced twice.
    const twice = planImport(lines, new Set(), [typed[0]!], none, { x: "a", y: "a" });
    expect([twice.replace.length, twice.questions.length]).toEqual([1, 1]);
  });

  it("compare le montant quand il n'y a pas de quantité", () => {
    const cash = { ticker: null, quantity: null, kind: "depot" as const };
    const typed = [move("m", "2026-03-10", 1, { ...cash, amount: 1000 })];
    const same = move("l", "2026-03-11", 1, { ...cash, amount: 1000 });
    const other = move("l", "2026-03-11", 1, { ...cash, amount: 900 });
    expect(planImport([same], new Set(), typed, none, {}).replace).toHaveLength(1);
    expect(planImport([other], new Set(), typed, none, {}).add).toHaveLength(1);
  });

  it("n'ajoute que les lignes nouvelles d'un fichier plus complet", () => {
    const first = model("2026-01-02;achat;X;;;10;10;100;EUR;;");
    const second = model(
      "03/01/2026;vente;X;;;5;12;60;EUR;;",
      "02/01/2026;Achat;x;Nom ajouté;;10,0;10,00;100;EUR;;",
    );
    const known = new Set(first.lines.map((l) => l.identity));
    const lines = second.lines.map((l) => ({ ...l, fingerprint: l.identity }));
    const plan = planImport(lines, known, [], none, {});
    expect(plan.known).toBe(1);
    expect(plan.add.map((l) => l.kind)).toEqual(["vente"]);
  });
});

describe("contrôles d'une saisie", () => {
  const typed = (more: Partial<Movement>) => ({
    occurred_at: "2026-03-10T12:00:00Z",
    ticker: "X",
    kind: "achat" as const,
    quantity: 10,
    amount: 100,
    currency: "EUR",
    fx_rate: 1,
    issues: [],
    fees: null,
    ...more,
  });
  const held = [
    { ...typed({ kind: "depot", ticker: null, quantity: null, amount: 1000 }), id: "d" },
    { ...typed({}), id: "a" },
  ];
  const kinds = (more: Partial<Movement>, expected: number | null = null) =>
    movementWarnings(typed(more), held, expected, () => null).map((w) => w.kind);

  it("signale une vente supérieure à la quantité détenue à cette date", () => {
    expect(kinds({ kind: "vente", quantity: 11 })).toEqual(["oversell"]);
    expect(kinds({ kind: "vente", quantity: 10 })).toEqual([]);
    expect(kinds({ kind: "vente", occurred_at: "2026-03-09T12:00:00Z" })).toEqual(["oversell"]);
  });

  it("signale un montant incohérent et un mouvement déjà présent", () => {
    expect(kinds({ quantity: 20, amount: 100 }, 200)).toEqual(["gap"]);
    expect(kinds({ occurred_at: "2026-03-11T12:00:00Z" }, 100)).toEqual(["twin"]);
  });
});
