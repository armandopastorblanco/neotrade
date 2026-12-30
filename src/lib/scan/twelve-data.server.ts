import { z } from "zod";

import type { Bar } from "@/lib/scan/indicators";

const number = z.coerce.number().finite();
const responseSchema = z.union([
  z.object({
    status: z.literal("ok"),
    meta: z.object({ currency: z.string(), exchange_timezone: z.string() }),
    values: z.array(
      z.object({
        datetime: z.string(),
        high: number,
        low: number,
        close: number,
        volume: number.default(0),
      }),
    ),
  }),
  z.object({ status: z.literal("error"), code: z.number(), message: z.string() }),
]);

/** The key or the credits: this concerns every stock, so a whole batch stops. */
export class TwelveDataStopped extends Error {
  constructor(readonly reason: "key" | "limit") {
    super(
      reason === "key" ? "Twelve Data refused the API key." : "Twelve Data credit limit reached.",
    );
  }
}

/** Why one stock could not be read. The Watchlist page has a text for each. */
export type ReadError = "plan" | "symbol" | "currency" | "unavailable";

/** Daily bars of complete days only: today's bar is still moving, and its US volume is partial. */
export async function fetchDailyBars(
  stock: { symbol: string; exchange: string; currency: string },
  apiKey: string,
  days: number,
  now = new Date(),
): Promise<{ bars: Bar[] } | { error: ReadError }> {
  const params = new URLSearchParams({
    symbol: stock.symbol,
    interval: "1day",
    outputsize: String(days + 1),
    order: "asc",
  });
  // Nasdaq stocks are split over several market codes, which only the exchange name covers.
  if (stock.exchange === "XNAS") params.set("exchange", "NASDAQ");
  else params.set("mic_code", stock.exchange);

  let body: unknown;
  try {
    const response = await fetch(`https://api.twelvedata.com/time_series?${params}`, {
      headers: { Authorization: `apikey ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    body = await response.json();
  } catch (error) {
    console.error("Twelve Data did not answer", stock.symbol, error);
    return { error: "unavailable" };
  }

  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) {
    console.error("Unexpected Twelve Data answer", stock.symbol, parsed.error.issues[0]);
    return { error: "unavailable" };
  }
  const data = parsed.data;
  if (data.status === "error") {
    if (data.code === 401) throw new TwelveDataStopped("key");
    if (data.code === 429) throw new TwelveDataStopped("limit");
    if (data.code === 403 || /\bplan\b|upgrad/i.test(data.message)) return { error: "plan" };
    return { error: data.code === 400 || data.code === 404 ? "symbol" : "unavailable" };
  }
  if (data.meta.currency !== stock.currency) return { error: "currency" };

  const today = now.toLocaleDateString("sv-SE", { timeZone: data.meta.exchange_timezone });
  const bars = data.values
    .map(({ datetime, ...prices }) => ({ date: datetime.slice(0, 10), ...prices }))
    .filter((bar) => bar.date < today)
    .slice(-days);
  return { bars };
}
