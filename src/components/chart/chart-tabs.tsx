import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";

import { LevelsChart, LINE_STYLES } from "@/components/chart/levels-chart";
import { TradingViewChart } from "@/components/chart/trading-view-chart";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { getChart } from "@/lib/chart.functions";
import { chartKey } from "@/lib/data";
import { formatNumber, formatPrice } from "@/lib/format";
import { getLang, getLocale, useI18n } from "@/lib/i18n";
import {
  CHART_PERIODS,
  type ChartData,
  type ChartLine,
  type ChartPeriod,
  type ChartStock,
} from "@/lib/scan/chart";

const longDay = (iso: string) =>
  new Date(`${iso}T00:00:00`)
    .toLocaleDateString(getLocale(), { day: "numeric", month: "long", year: "numeric" })
    .replace(/^1 (?=\p{L}+ \d)/u, getLang() === "fr" ? "1er " : "1 ");

export default function ChartTabs({ stock, isExample }: { stock: ChartStock; isExample: boolean }) {
  const { m } = useI18n();
  const t = m.chart;
  const read = useServerFn(getChart);
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: [...chartKey, stock.symbol, stock.type, stock.currency, stock.name],
    queryFn: () => read({ data: stock }),
    // A stock the scan does not follow costs a reading each time.
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const panel = (show: (data: ChartData) => ReactNode) =>
    isPending || (isFetching && (isError || data?.problem)) ? (
      <>
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          {t.working}
        </p>
        <Skeleton className="min-h-60 flex-1" aria-hidden="true" />
      </>
    ) : isError ? (
      <Problem text={t.failed} onRetry={() => void refetch()} />
    ) : (
      show(data)
    );

  return (
    <Tabs
      defaultValue="levels"
      className="mt-3 flex min-h-0 flex-1 flex-col px-4 pb-4 roomy:px-6 roomy:pb-5"
    >
      <TabsList className="grid h-11 w-full shrink-0 grid-cols-2 roomy:w-auto roomy:self-start">
        <TabsTrigger value="levels" className="h-full px-2 roomy:px-5">
          {t.tabs.levels}
        </TabsTrigger>
        <TabsTrigger value="technical" className="h-full px-2 roomy:px-5">
          {t.tabs.technical}
        </TabsTrigger>
      </TabsList>
      <TabsContent
        value="levels"
        className="mt-3 min-h-0 flex-1 overflow-y-auto data-[state=active]:flex data-[state=active]:flex-col"
      >
        {panel((chart) =>
          chart.problem ? (
            <Problem
              text={
                chart.problem === "history" || chart.problem === "stale"
                  ? t.failed
                  : m.recommendation.problems[chart.problem]
              }
              {...(chart.problem !== "market" && { onRetry: () => void refetch() })}
            />
          ) : (
            <Levels chart={chart} name={stock.name ?? stock.symbol} isExample={isExample} />
          ),
        )}
      </TabsContent>
      {/* Radix only mounts the open tab, so TradingView is contacted from here on, not before. */}
      <TabsContent
        value="technical"
        className="mt-3 min-h-0 flex-1 data-[state=active]:flex data-[state=active]:flex-col"
      >
        {panel((chart) => (
          <TradingViewChart symbol={chart.tradingView} />
        ))}
      </TabsContent>
    </Tabs>
  );
}

function Problem({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const { m } = useI18n();
  return (
    <div className="py-6">
      <p role="alert" className="max-w-prose">
        {text}
      </p>
      {onRetry && (
        <Button variant="outline" className="mt-4" onClick={onRetry}>
          {m.common.retry}
        </Button>
      )}
    </div>
  );
}

function Levels({
  chart,
  name,
  isExample,
}: {
  chart: ChartData;
  name: string;
  isExample: boolean;
}) {
  const { m } = useI18n();
  const t = m.chart;
  const [period, setPeriod] = useState<ChartPeriod>("6m");
  const [hovered, setHovered] = useState<string | null>(null);
  const { points, lines } = chart;
  const point = points.find((p) => p.date === hovered) ?? points.at(-1);
  const price = (value: number) => formatPrice(value, chart.currency ?? undefined);
  const nameOf = (line: ChartLine) =>
    line.signal
      ? `${t.lines[line.kind]} (${m.opportunities.signal[line.signal].toLowerCase()})`
      : t.lines[line.kind];
  const averages = (
    [
      ["short", chart.shortDays, "bg-chart-4"],
      ["long", chart.longDays, "bg-chart-6"],
    ] as const
  ).map(([key, days, color]) => ({ key, color, name: t.average(days) }));
  const late = averages.flatMap(({ key, name: average }) => {
    const first = points.find((p) => p[key] !== null);
    if (!first) return [t.noAverage(average)];
    return key === "long" ? [t.lateAverage(average, longDay(first.date))] : [];
  });

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <ToggleGroup
          type="single"
          value={period}
          onValueChange={(value) => {
            const next = CHART_PERIODS.find((p) => p === value);
            if (next) setPeriod(next);
          }}
          aria-label={t.periodLabel}
          className="grid w-full grid-cols-4 gap-1 rounded-lg bg-muted p-1 roomy:order-2 roomy:w-auto"
        >
          {CHART_PERIODS.map((value) => (
            <ToggleGroupItem
              key={value}
              value={value}
              className="h-9 px-2 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground roomy:h-8 roomy:px-3"
            >
              {t.periods[value]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {point && (
          <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
            <Reading label={t.close} color="bg-chart-1">
              {price(point.close)}
            </Reading>
            {averages.map(({ key, color, name: average }) => (
              <Reading key={key} label={average} color={color}>
                {point[key] === null ? "–" : price(point[key])}
              </Reading>
            ))}
            <Reading label={t.volume} color="bg-chart-5">
              {formatNumber(point.volume, 0)}
            </Reading>
            <div className="font-medium">{longDay(point.date)}</div>
          </dl>
        )}
      </div>

      <LevelsChart
        points={points}
        lines={lines}
        nameOf={nameOf}
        period={period}
        onHover={setHovered}
        label={t.description(name)}
        className="mt-3 min-h-72 flex-1"
      />

      <div className="mt-3 shrink-0 space-y-2 text-xs text-muted-foreground">
        {lines.length > 0 ? (
          <dl
            aria-label={t.linesLabel}
            className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm text-foreground roomy:flex roomy:flex-wrap roomy:gap-x-6"
          >
            {lines.map((line) => (
              <div key={`${line.kind}-${line.signal ?? ""}`} className="min-w-0">
                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <svg width="18" height="4" aria-hidden="true" className="shrink-0">
                    <line
                      x1="0"
                      x2="18"
                      y1="2"
                      y2="2"
                      stroke={`var(${LINE_STYLES[line.kind].color})`}
                      strokeWidth="2.5"
                      strokeDasharray={LINE_STYLES[line.kind].isDashed ? "5 3" : ""}
                    />
                  </svg>
                  {nameOf(line)}
                </dt>
                <dd className="font-semibold tabular-nums">{price(line.price)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          !isExample && <p>{t.noLines}</p>
        )}
        {chart.isBelowStop && (
          <p className="flex items-start gap-2 text-sm font-medium text-foreground">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            {t.belowStop}
          </p>
        )}
        <p>
          {[
            ...(isExample ? [t.example] : []),
            ...(chart.heldSinceBefore ? [t.heldSinceBefore(longDay(chart.heldSinceBefore))] : []),
            ...late,
          ].join(" ")}
        </p>
        {/* Wording and link required by the licence of the library, from its NOTICE file. */}
        <p>
          TradingView Lightweight Charts™, Copyright © 2025 TradingView, Inc.{" "}
          <a
            href="https://www.tradingview.com/"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-4"
          >
            https://www.tradingview.com/
          </a>
        </p>
      </div>
    </>
  );
}

function Reading({
  label,
  color,
  children,
}: {
  label: string;
  color: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className={`h-0.5 w-3 rounded-full ${color}`} aria-hidden="true" />
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}
