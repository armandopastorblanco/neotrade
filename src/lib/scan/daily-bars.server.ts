import { z } from "zod";

import { finnhubSymbol } from "@/lib/finnhub-symbol";
import { EXCHANGES } from "@/lib/scan/exchanges";
import type { Bar } from "@/lib/scan/indicators";
import {
  fetchDailyBars as fetchTwelveDataBars,
  type ReadError,
} from "@/lib/scan/twelve-data.server";

interface Stock {
  symbol: string;
  exchange: string;
  currency: string;
}

const series = z.array(z.number().nullable()).nullish();
const chartSchema = z.object({
  chart: z.object({
    result: z
      .array(
        z.object({
          meta: z.object({
            currency: z.string(),
            longName: z.string().nullish(),
            gmtoffset: z.number(),
            exchangeTimezoneName: z.string().optional(),
          }),
          timestamp: z.array(z.number()).nullish(),
          indicators: z.object({
            quote: z.array(z.object({ high: series, low: series, close: series, volume: series })),
          }),
        }),
      )
      .nullish(),
  }),
});

const round = (value: number) => Number(value.toFixed(4));

/**
 * Daily bars from Yahoo, which has no official API: complete days only, like Twelve Data. The
 * symbol is Yahoo's own, such as "MC.PA", and the name is the one Yahoo gives it.
 */
export async function fetchYahooBars(
  { symbol, currency }: { symbol: string; currency: string },
  days: number,
  now: Date,
): Promise<{ bars: Bar[]; name: string | null } | { error: ReadError }> {
  const end = Math.floor(now.getTime() / 1000);
  const params = new URLSearchParams({
    // Calendar days, with a margin for weekends and public holidays.
    period1: String(end - Math.ceil(days * 1.6 + 30) * 86_400),
    period2: String(end),
    interval: "1d",
  });

  let body: unknown;
  try {
    const response = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${params}`,
      { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(10_000) },
    );
    if (response.status === 404) return { error: "symbol" };
    if (!response.ok) throw new Error(String(response.status));
    body = await response.json();
  } catch (error) {
    console.error("Yahoo did not answer", symbol, error);
    return { error: "unavailable" };
  }

  const parsed = chartSchema.safeParse(body);
  const chart = parsed.success ? parsed.data.chart.result?.[0] : undefined;
  if (!chart) {
    console.error("Unexpected Yahoo answer", symbol);
    return { error: "unavailable" };
  }
  if (chart.meta.currency !== currency) return { error: "currency" };

  const quote = chart.indicators.quote[0];
  const today = now.toLocaleDateString("sv-SE", {
    timeZone: chart.meta.exchangeTimezoneName ?? "Europe/Paris",
  });
  const bars = (chart.timestamp ?? [])
    .flatMap((time, i): Bar[] => {
      const high = quote?.high?.[i];
      const low = quote?.low?.[i];
      const close = quote?.close?.[i];
      if (typeof high !== "number" || typeof low !== "number" || typeof close !== "number")
        return [];
      return [
        {
          date: new Date((time + chart.meta.gmtoffset) * 1000).toISOString().slice(0, 10),
          high: round(high),
          low: round(low),
          close: round(close),
          volume: quote?.volume?.[i] ?? 0,
        },
      ];
    })
    .filter((bar) => bar.date < today)
    .slice(-days);
  return bars.length > 0 ? { bars, name: chart.meta.longName ?? null } : { error: "symbol" };
}

/** Euro markets are read at Yahoo, which the Twelve Data plan does not cover; the rest stays. */
export async function fetchDailyBars(
  stock: Stock,
  apiKey: string,
  days: number,
  now = new Date(),
): Promise<{ bars: Bar[] } | { error: ReadError }> {
  return EXCHANGES[stock.exchange]?.currency === "EUR"
    ? fetchYahooBars(
        { symbol: finnhubSymbol(stock.symbol, stock.exchange), currency: stock.currency },
        days,
        now,
      )
    : fetchTwelveDataBars(stock, apiKey, days, now);
}
