export const CHART_RANGES = ["annees", "mois", "jours"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];

export function isChartRange(value: string): value is ChartRange {
  return CHART_RANGES.some((range) => range === value);
}

/** Keep all points, or only the last 24 calendar months / 90 calendar days. */
export function filterSnapshotsByRange<T extends { week_on: string }>(
  snapshots: T[],
  range: ChartRange,
  now: Date,
): T[] {
  if (range === "annees") return snapshots;

  // Compare calendar days, not the time of day at which the page was opened.
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (range === "mois") start.setUTCMonth(start.getUTCMonth() - 24);
  else start.setUTCDate(start.getUTCDate() - 90);

  const cutoff = start.getTime();
  return snapshots.filter(({ week_on }) => Date.parse(week_on) >= cutoff);
}
