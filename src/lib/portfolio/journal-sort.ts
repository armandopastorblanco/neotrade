export const JOURNAL_SORTS = ["gain", "market", "date", "sector"] as const;
export type JournalSort = (typeof JOURNAL_SORTS)[number];

export const JOURNAL_GROUPS = ["none", "stock", "market", "sector", "year"] as const;
export type JournalGrouping = (typeof JOURNAL_GROUPS)[number];

/** Weighted performance, not the average of individual trade percentages. */
export function journalGroupPercent(
  rows: {
    gain: number | null;
    latent: number | null;
    dividends: number;
    open: boolean;
    costEur: number | null;
  }[],
) {
  const totals = journalGroupTotal(rows);
  const closed = rows.filter((row) => !row.open);
  const percent = (gain: number | null, entries: typeof rows) => {
    if (gain === null || entries.some((row) => row.costEur === null)) return null;
    const cost = entries.reduce((sum, row) => sum + (row.costEur ?? 0), 0);
    return cost > 0 ? (gain / cost) * 100 : null;
  };
  return { realized: percent(totals.realized, closed), total: percent(totals.total, rows) };
}

/** Amounts are already converted to EUR; an unknown result must not become zero. */
export function journalGroupTotal(
  rows: { gain: number | null; latent: number | null; dividends: number; open: boolean }[],
) {
  const closed = rows.filter((row) => !row.open);
  const opened = rows.filter((row) => row.open);
  const realized = closed.some((row) => row.gain === null)
    ? null
    : closed.reduce((sum, row) => sum + (row.gain ?? 0), 0);
  const latent = opened.some((row) => row.latent === null)
    ? null
    : opened.reduce((sum, row) => sum + (row.latent ?? 0), 0);
  const dividends = rows.reduce((sum, row) => sum + row.dividends, 0);
  return {
    realized,
    latent,
    dividends,
    total: realized === null || latent === null ? null : realized + latent + dividends,
  };
}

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
