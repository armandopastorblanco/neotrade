import { z } from "zod";

import type { AnnualYear } from "@/lib/annual-figures";

// Yahoo publishes no official API: these addresses serve its own site and may change any day.
const HOSTS = "https://query1.finance.yahoo.com";

export class YahooUnavailable extends Error {}

async function yahoo<T>(path: string, params: Record<string, string>, schema: z.ZodType<T>) {
  try {
    const response = await fetch(`${HOSTS}${path}?${new URLSearchParams(params)}`, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${response.status}`);
    return schema.parse(await response.json());
  } catch (error) {
    console.error("Yahoo did not answer", path, error);
    throw new YahooUnavailable();
  }
}

const searchSchema = z.object({
  quotes: z.array(
    z.object({
      symbol: z.string().optional(),
      longname: z.string().optional(),
      shortname: z.string().optional(),
      sector: z.string().optional(),
    }),
  ),
});

/** Full name and sector of a company, or null when Yahoo does not know the symbol. */
export async function readProfile(symbol: string) {
  const answer = await yahoo(
    "/v1/finance/search",
    { q: symbol, quotesCount: "6", newsCount: "0" },
    searchSchema,
  );
  const quote = answer?.quotes.find((q) => q.symbol === symbol);
  if (!quote) return null;
  return {
    name: quote.longname ?? quote.shortname?.trim() ?? symbol,
    sector: quote.sector ?? null,
  };
}

const chartSchema = z.object({
  chart: z.object({
    result: z.array(
      z.object({
        meta: z.object({ currency: z.string(), regularMarketPrice: z.number().positive() }),
        events: z
          .object({
            splits: z
              .record(
                z.string(),
                z.object({
                  date: z.number(),
                  numerator: z.number().positive(),
                  denominator: z.number().positive(),
                }),
              )
              .nullish(),
          })
          .nullish(),
      }),
    ),
  }),
});

export interface Quote {
  price: number;
  currency: string;
  /** Share splits of the last three years: how many new shares replaced each old one. */
  splits: { date: string; ratio: number }[];
}

export async function readQuote(symbol: string): Promise<Quote | null> {
  const answer = await yahoo(
    `/v8/finance/chart/${encodeURIComponent(symbol)}`,
    { range: "3y", interval: "3mo", events: "split" },
    chartSchema,
  );
  const chart = answer?.chart.result[0];
  if (!chart) return null;
  const { currency, regularMarketPrice } = chart.meta;
  // London quotes in pence.
  const pence = currency === "GBp";
  return {
    price: pence ? regularMarketPrice / 100 : regularMarketPrice,
    currency: pence ? "GBP" : currency,
    splits: Object.values(chart.events?.splits ?? {}).map((s) => ({
      date: new Date(s.date * 1000).toISOString().slice(0, 10),
      ratio: s.numerator / s.denominator,
    })),
  };
}

const SERIES = [
  "OperatingRevenue",
  "NetIncomeCommonStockholders",
  "StockholdersEquity",
  "LongTermDebt",
  "CurrentDebt",
  "CashAndCashEquivalents",
  "OperatingIncome",
  "ReconciledDepreciation",
  "CashDividendsPaid",
  "OrdinarySharesNumber",
] as const;
type Series = (typeof SERIES)[number];

const seriesSchema = z.object({
  timeseries: z.object({
    result: z.array(z.record(z.string(), z.unknown())).nullable(),
  }),
});
const pointsSchema = z.array(
  z
    .object({
      asOfDate: z.string(),
      periodType: z.string(),
      currencyCode: z.string(),
      reportedValue: z.object({ raw: z.number() }),
    })
    .nullable(),
);

/** Yearly accounts of a company. A series Yahoo does not have leaves its item unknown. */
export async function readYahooAccounts(
  symbol: string,
): Promise<{ currency: string; years: AnnualYear[] } | null> {
  const answer = await yahoo(
    `/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(symbol)}`,
    {
      symbol,
      type: SERIES.map((s) => `annual${s}`).join(","),
      period1: "1420070400",
      period2: String(Math.floor(Date.now() / 1000)),
    },
    seriesSchema,
  );
  const byEnd = new Map<string, Partial<Record<Series, number>>>();
  const currencies = new Set<string>();
  for (const result of answer?.timeseries.result ?? []) {
    for (const series of SERIES) {
      const points = pointsSchema.safeParse(result[`annual${series}`]);
      for (const point of points.data ?? []) {
        if (!point || point.periodType !== "12M") continue;
        currencies.add(point.currencyCode);
        const year = byEnd.get(point.asOfDate) ?? {};
        year[series] = point.reportedValue.raw;
        byEnd.set(point.asOfDate, year);
      }
    }
  }
  const [currency] = currencies;
  if (!currency || currencies.size > 1) return null;

  const years = [...byEnd].flatMap(([end, y]): AnnualYear[] => {
    // Yahoo opens a new year with a few lines only, before the full accounts are in.
    if (y.NetIncomeCommonStockholders === undefined || y.StockholdersEquity === undefined)
      return [];
    return [
      {
        end,
        revenue: y.OperatingRevenue ?? null,
        netIncome: y.NetIncomeCommonStockholders,
        equity: y.StockholdersEquity,
        debt:
          y.LongTermDebt === undefined || y.CurrentDebt === undefined
            ? null
            : y.LongTermDebt + y.CurrentDebt,
        cash: y.CashAndCashEquivalents ?? null,
        operatingIncome: y.OperatingIncome ?? null,
        depreciation: y.ReconciledDepreciation ?? null,
        // A payment comes as a negative amount.
        dividends: y.CashDividendsPaid === undefined ? null : Math.abs(y.CashDividendsPaid),
        shares: y.OrdinarySharesNumber ?? null,
      },
    ];
  });
  return years.length > 0 ? { currency, years } : null;
}
