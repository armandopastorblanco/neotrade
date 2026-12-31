import { describe, expect, it } from "vitest";
import {
  groupJournal,
  journalGroupTotal,
  journalGroupPercent,
  sortJournal,
  type JournalSortRow,
} from "@/lib/portfolio/journal-sort";

const rows: JournalSortRow[] = [
  { id: "a", gain: -20, market: "États-Unis", sector: "Technologie", date: "2026-01-02" },
  { id: "b", gain: 100, market: "Europe", sector: "Finance", date: "2026-02-02" },
  { id: "open", gain: null, market: null, sector: null, date: null },
  { id: "c", gain: 10, market: "Europe", sector: "Énergie", date: "2026-01-01" },
];
const ids = (result: JournalSortRow[]) => result.map((row) => row.id);

describe("total du groupe", () => {
  it("calcule les pourcentages pondérés sur les coûts vendus et globaux", () => {
    expect(
      journalGroupPercent([
        { gain: 100, latent: null, dividends: 10, open: false, costEur: 1000 },
        { gain: -20, latent: null, dividends: 5, open: false, costEur: 3000 },
        { gain: null, latent: -30, dividends: 15, open: true, costEur: 1000 },
      ]),
    ).toEqual({ realized: 2, total: 1.6 });
  });
  it("garde le signe des pertes et refuse les pourcentages sans coût positif", () => {
    expect(
      journalGroupPercent([{ gain: -20, latent: null, dividends: 5, open: false, costEur: 100 }]),
    ).toEqual({ realized: -20, total: -15 });
    for (const costEur of [null, 0])
      expect(
        journalGroupPercent([{ gain: 20, latent: null, dividends: 0, open: false, costEur }]),
      ).toEqual({ realized: null, total: null });
  });
  it("additionne les ventes partielles, les dividendes attribués et le latent sans double compte", () => {
    expect(
      journalGroupTotal([
        { gain: 100, latent: null, dividends: 10, open: false },
        { gain: -20, latent: null, dividends: 5, open: false },
        { gain: null, latent: -30, dividends: 15, open: true },
      ]),
    ).toEqual({ realized: 80, latent: -30, dividends: 30, total: 80 });
  });
  it("ne compte pas un cours manquant comme zéro", () => {
    expect(
      journalGroupTotal([
        { gain: 100, latent: null, dividends: 10, open: false },
        { gain: null, latent: null, dividends: 5, open: true },
      ]),
    ).toEqual({ realized: 100, latent: null, dividends: 15, total: null });
  });
  it("totalise un groupe entièrement vendu et signale un résultat manquant", () => {
    expect(journalGroupTotal([{ gain: -20, latent: null, dividends: 5, open: false }])).toEqual({
      realized: -20,
      latent: 0,
      dividends: 5,
      total: -15,
    });
    expect(
      journalGroupTotal([{ gain: null, latent: null, dividends: 5, open: false }]).total,
    ).toBeNull();
  });
});

describe("regroupement du Journal", () => {
  const entries = rows.map((row) => ({ ...row, stock: row.id === "b" ? "BNP" : "AAPL" }));
  it("réunit les ventes partielles et la position ouverte sans modifier les cartes ni leur ordre", () => {
    const sorted = sortJournal(entries, "gain", false, "fr");
    expect(groupJournal(sorted, "stock").map((g) => [g.key, ids(g.entries)])).toEqual([
      ["BNP", ["b"]],
      ["AAPL", ["c", "a", "open"]],
    ]);
    expect(ids(groupJournal(sorted, "none")[0]?.entries ?? [])).toEqual(ids(sorted));
  });
  it("réunit les marchés et conserve les inconnus", () => {
    expect(groupJournal(entries, "market").map((g) => [g.key, ids(g.entries)])).toEqual([
      ["États-Unis", ["a"]],
      ["Europe", ["b", "c"]],
      ["", ["open"]],
    ]);
  });
  it("réunit les secteurs et conserve les inconnus", () => {
    const sameSector = entries.map((row) => ({
      ...row,
      sector: row.id === "c" ? "Finance" : row.sector,
    }));
    expect(groupJournal(sameSector, "sector").map((g) => [g.key, ids(g.entries)])).toEqual([
      ["Technologie", ["a"]],
      ["Finance", ["b", "c"]],
      ["", ["open"]],
    ]);
  });
  it("utilise l'année de vente et sépare les positions encore ouvertes", () => {
    const years = entries.map((row) => ({
      ...row,
      date: row.id === "a" ? "2025-12-31" : row.date,
    }));
    expect(groupJournal(years, "year").map((g) => [g.key, ids(g.entries)])).toEqual([
      ["2025", ["a"]],
      ["2026", ["b", "c"]],
      ["", ["open"]],
    ]);
  });
});

describe("tri du Journal", () => {
  it("trie les gains réalisés numériquement, positions ouvertes en dernier", () => {
    expect(ids(sortJournal(rows, "gain", false, "fr"))).toEqual(["b", "c", "a", "open"]);
    expect(ids(sortJournal(rows, "gain", true, "fr"))).toEqual(["a", "c", "b", "open"]);
  });
  it("trie par marché sans perdre les marchés inconnus", () => {
    expect(ids(sortJournal(rows, "market", true, "fr"))).toEqual(["a", "b", "c", "open"]);
  });
  it("trie par date de vente, sans inventer de date pour les positions ouvertes", () => {
    expect(ids(sortJournal(rows, "date", false, "fr"))).toEqual(["b", "a", "c", "open"]);
  });
  it("trie les secteurs dans la langue affichée, inconnus en dernier", () => {
    expect(ids(sortJournal(rows, "sector", true, "fr"))).toEqual(["c", "b", "a", "open"]);
    expect(ids(sortJournal(rows, "sector", false, "fr"))).toEqual(["a", "b", "c", "open"]);
    expect(rows[0]?.id).toBe("a");
  });
});
