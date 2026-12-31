export const JOURNAL_SORTS = ["gain", "market", "date", "sector"] as const;
export type JournalSort = (typeof JOURNAL_SORTS)[number];

export const JOURNAL_GROUPS = ["none", "stock", "market", "sector", "year"] as const;
export type JournalGrouping = (typeof JOURNAL_GROUPS)[number];

/** Keep the selected sort inside each group; never split a stock across pages. */
export function groupJournal<T extends JournalSortRow & { stock: string }>(
  rows: T[],
  grouping: JournalGrouping,
): { key: string; entries: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key =
      grouping === "none"
        ? ""
        : grouping === "year"
          ? (row.date?.slice(0, 4) ?? "")
          : (row[grouping] ?? "");
    const entries = groups.get(key) ?? [];
    entries.push(row);
    groups.set(key, entries);
  }
  return [...groups].map(([key, entries]) => ({ key, entries }));
}

export interface JournalSortRow {
  id: string;
  gain: number | null;
  market: string | null;
  sector: string | null;
  date: string | null;
}

/** Sort all entries before pagination; missing values always come last. */
export function sortJournal<T extends JournalSortRow>(
  rows: T[],
  sort: JournalSort,
  ascending: boolean,
  locale: string,
): T[] {
  return [...rows].sort((a, b) => {
    const x = a[sort];
    const y = b[sort];
    if (x === null && y !== null) return 1;
    if (y === null && x !== null) return -1;
    const comparison =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : typeof x === "string" && typeof y === "string"
          ? x.localeCompare(y, locale)
          : 0;
    return (ascending ? comparison : -comparison) || a.id.localeCompare(b.id);
  });
}
