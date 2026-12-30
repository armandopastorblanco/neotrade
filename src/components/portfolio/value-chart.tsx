import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Tables } from "@/integrations/supabase/types";
import { formatDate, formatMoney } from "@/lib/format";
import { getLocale, useI18n } from "@/lib/i18n";
import {
  CHART_RANGES,
  filterSnapshotsByRange,
  isChartRange,
  type ChartRange,
} from "@/lib/portfolio/chart-range";

type Snapshot = Pick<
  Tables<"portfolio_snapshots">,
  "week_on" | "value_eur" | "net_deposits_eur" | "rebuilt"
>;

const SERIES = [
  { key: "value_eur", label: "value", color: "var(--chart-1)", dash: "" },
  { key: "net_deposits_eur", label: "deposits", color: "var(--chart-4)", dash: "5 4" },
] as const;

/** First Monday of each year, for the marks of the axis. */
const yearMarks = (points: { time: number }[]) => {
  const years = new Map<number, number>();
  for (const { time } of points) {
    const year = new Date(time).getUTCFullYear();
    if (!years.has(year)) years.set(year, time);
  }
  return [...years.values()].slice(1);
};

/** One mark per month, then keep every `step` months to avoid crowding. */
const monthMarks = (points: { time: number }[], step: number) => {
  const months = new Map<string, number>();
  for (const { time } of points) {
    const date = new Date(time);
    const key = `${date.getUTCFullYear()}-${date.getUTCMonth()}`;
    if (!months.has(key)) months.set(key, time);
  }
  return [...months.values()].filter((_, index) => index % step === 0).slice(1);
};

export function ValueChart({
  snapshots,
  range,
  onRangeChange,
}: {
  snapshots: Snapshot[];
  range: ChartRange;
  onRangeChange: (range: ChartRange) => void;
}) {
  const { m } = useI18n();
  const c = m.portfolio.chart;
  const points = filterSnapshotsByRange(snapshots, range, new Date()).map((s) => ({
    ...s,
    time: Date.parse(s.week_on),
  }));
  const gaps = points.filter((p) => p.value_eur === null).length;
  const marks = range === "annees" ? yearMarks(points) : monthMarks(points, range === "mois" ? 3 : 1);
  const short = new Intl.NumberFormat(getLocale(), { notation: "compact" });
  const monthTick = new Intl.DateTimeFormat(getLocale(), {
    month: "short",
    ...(range === "mois" ? { year: "2-digit" } : {}),
  });

  return (
    <section
      aria-labelledby="evolution"
      className="flex min-w-0 flex-col rounded-xl border bg-card p-4 md:p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 id="evolution" className="text-sm font-medium text-muted-foreground">
          {c.title}
        </h2>
        <ToggleGroup
          type="single"
          value={range}
          onValueChange={(value) => {
            if (isChartRange(value)) onRangeChange(value);
          }}
          aria-label={c.rangeLabel}
          className="grid w-full grid-cols-3 gap-1 rounded-lg bg-muted p-1 sm:w-auto"
        >
          {CHART_RANGES.map((value) => (
            <ToggleGroupItem
              key={value}
              value={value}
              className="h-8 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground sm:px-3"
            >
              {c.ranges[value]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <p className="text-xs text-muted-foreground">{c.rangeDetails[range]}</p>
        <ul className="flex gap-4 text-xs">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <svg width="18" height="4" aria-hidden="true">
                <line
                  x1="0"
                  x2="18"
                  y1="2"
                  y2="2"
                  stroke={s.color}
                  strokeWidth="2.5"
                  strokeDasharray={s.dash}
                />
              </svg>
              {c[s.label]}
            </li>
          ))}
        </ul>
      </div>
      {points.length > 1 ? (
        <div
          role="img"
          aria-label={c.label}
          className="mt-4 h-64 min-h-64 flex-1 text-xs [&_.recharts-surface]:outline-hidden"
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="time"
                type="number"
                domain={["dataMin", "dataMax"]}
                ticks={marks}
                tickFormatter={(time: number) =>
                  range === "annees"
                    ? String(new Date(time).getUTCFullYear())
                    : monthTick.format(new Date(time))
                }
                tickLine={false}
                axisLine={false}
                tick={{ fill: "var(--muted-foreground)" }}
              />
              <YAxis
                width={44}
                tickFormatter={(value: number) => short.format(value)}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "var(--muted-foreground)" }}
              />
              <Tooltip
                cursor={{ stroke: "var(--muted-foreground)" }}
                content={({ active, payload }) => {
                  const point = payload?.[0]?.payload as (typeof points)[number] | undefined;
                  if (!active || !point) return null;
                  return (
                    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
                      <p className="mb-1 font-medium">{formatDate(point.week_on)}</p>
                      {SERIES.map((s) => (
                        <p key={s.key} className="flex justify-between gap-4">
                          <span className="text-muted-foreground">{c[s.label]}</span>
                          <span className="font-semibold tabular-nums">
                            {point[s.key] === null ? "–" : formatMoney(point[s.key] ?? 0, "EUR")}
                          </span>
                        </p>
                      ))}
                    </div>
                  );
                }}
              />
              {SERIES.map((s) => (
                <Line
                  key={s.key}
                  dataKey={s.key}
                  type={s.dash ? "stepAfter" : "linear"}
                  stroke={s.color}
                  strokeWidth={2}
                  strokeDasharray={s.dash}
                  dot={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="mt-4 text-sm">{c.later}</p>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        {points.some((p) => p.rebuilt) && c.rebuilt} {gaps > 0 && c.gaps(gaps)}
      </p>
    </section>
  );
}
