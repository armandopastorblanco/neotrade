import {
  createChart,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type AutoscaleInfo,
  type IChartApi,
} from "lightweight-charts";
import { useEffect, useRef } from "react";

import { formatPrice } from "@/lib/format";
import { getLocale, useI18n } from "@/lib/i18n";
import {
  periodStart,
  type ChartLine,
  type ChartLineKind,
  type ChartPeriod,
  type ChartPoint,
} from "@/lib/scan/chart";
import { cn } from "@/lib/utils";

/** Solid for a signal, dashed for what concerns the position. */
export const LINE_STYLES: Record<ChartLineKind, { color: string; isDashed: boolean }> = {
  entry: { color: "--foreground", isDashed: false },
  stop: { color: "--loss", isDashed: false },
  target: { color: "--gain", isDashed: false },
  cost: { color: "--foreground", isDashed: true },
  trailing: { color: "--loss", isDashed: true },
  manualStop: { color: "--loss", isDashed: true },
  heldTarget: { color: "--gain", isDashed: true },
};

/** The library draws on a canvas and cannot read oklch: the browser converts each token. */
function readColor(token: string): string {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!context) return "#999999";
  context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  context.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 255] = context.getImageData(0, 0, 1, 1).data;
  return `rgba(${r}, ${g}, ${b}, ${a / 255})`;
}

/** Closing prices, moving averages and volume, with the levels as horizontal lines. */
export function LevelsChart({
  points,
  lines,
  nameOf,
  period,
  onHover,
  label,
  className,
}: {
  points: ChartPoint[];
  lines: ChartLine[];
  nameOf: (line: ChartLine) => string;
  period: ChartPeriod;
  /** Day under the pointer, null outside the chart. */
  onHover: (date: string | null) => void;
  label: string;
  className?: string;
}) {
  const { lang } = useI18n();
  const container = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  // The names only change with the language, which already draws the chart again.
  const names = useRef(nameOf);
  names.current = nameOf;

  useEffect(() => {
    if (!container.current) return;
    const muted = readColor("--muted-foreground");
    const grid = readColor("--border");
    const chart = createChart(container.current, {
      autoSize: true,
      layout: {
        background: { color: "transparent" },
        textColor: muted,
        fontFamily: getComputedStyle(document.body).fontFamily,
        attributionLogo: true,
        panes: { separatorColor: grid, enableResize: false },
      },
      grid: { vertLines: { visible: false }, horzLines: { color: grid } },
      localization: { locale: getLocale() },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true },
      // A vertical swipe scrolls the window rather than the chart.
      handleScroll: { vertTouchDrag: false },
    });
    chartRef.current = chart;

    const last = points.at(-1)?.close ?? 1;
    const levels = lines.map((line) => line.price);
    const priceFormat = {
      type: "custom",
      formatter: (value: number) => formatPrice(value),
      minMove: last < 1 ? 0.0001 : 0.01,
    } as const;
    const compact = new Intl.NumberFormat(getLocale(), { notation: "compact" });
    const price = chart.addSeries(LineSeries, {
      color: readColor("--chart-1"),
      lineWidth: 2,
      priceLineVisible: false,
      priceFormat,
      // Keeps every level in sight, even one far from the price.
      autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
        const base = original();
        if (!base?.priceRange || levels.length === 0) return base;
        return {
          ...base,
          priceRange: {
            minValue: Math.min(base.priceRange.minValue, ...levels),
            maxValue: Math.max(base.priceRange.maxValue, ...levels),
          },
        };
      },
    });
    price.setData(points.map((p) => ({ time: p.date, value: p.close })));
    for (const [key, token] of [
      ["short", "--chart-4"],
      ["long", "--chart-6"],
    ] as const) {
      const average = chart.addSeries(LineSeries, {
        color: readColor(token),
        lineWidth: 2,
        priceFormat,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      average.setData(
        points.flatMap((p) => (p[key] === null ? [] : [{ time: p.date, value: p[key] }])),
      );
    }
    for (const line of lines) {
      const { color, isDashed } = LINE_STYLES[line.kind];
      price.createPriceLine({
        price: line.price,
        color: readColor(color),
        lineWidth: 1,
        lineStyle: isDashed ? LineStyle.Dashed : LineStyle.Solid,
        axisLabelVisible: true,
        title: names.current(line),
      });
    }

    const volume = chart.addSeries(
      HistogramSeries,
      {
        color: readColor("--chart-5"),
        priceFormat: {
          type: "custom",
          formatter: (value: number) => compact.format(value),
          minMove: 1,
        },
        priceLineVisible: false,
        lastValueVisible: false,
      },
      1,
    );
    volume.setData(points.map((p) => ({ time: p.date, value: p.volume })));
    const [main, below] = chart.panes();
    main?.setStretchFactor(4);
    below?.setStretchFactor(1);

    chart.subscribeCrosshairMove(({ time }) => onHover(typeof time === "string" ? time : null));
    return () => {
      chartRef.current = null;
      chart.remove();
    };
  }, [points, lines, lang, onHover]);

  useEffect(() => {
    const from = periodStart(points, period);
    const to = points.at(-1)?.date;
    if (from && to) chartRef.current?.timeScale().setVisibleRange({ from, to });
  }, [points, lines, lang, period]);

  return (
    <div className={cn("relative", className)}>
      <div ref={container} role="img" aria-label={label} className="absolute inset-0" />
    </div>
  );
}
