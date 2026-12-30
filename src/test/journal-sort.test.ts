import { describe, expect, it } from "vitest";
import { sortJournal, type JournalSortRow } from "@/lib/portfolio/journal-sort";

const rows: JournalSortRow[] = [
  { id: "a", gain: -20, market: "États-Unis", sector: "Technologie", date: "2026-01-02" },
  { id: "b", gain: 100, market: "Europe", sector: "Finance", date: "2026-02-02" },
  { id: "open", gain: null, market: null, sector: null, date: null },
  { id: "c", gain: 10, market: "Europe", sector: "Énergie", date: "2026-01-01" },
];
const ids = (result: JournalSortRow[]) => result.map((row) => row.id);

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
