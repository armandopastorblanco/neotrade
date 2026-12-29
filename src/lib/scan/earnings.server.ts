import { z } from "zod";

import { finnhub, FinnhubError } from "@/lib/finnhub.server";
import { finnhubSymbol } from "@/lib/finnhub-symbol";

const calendarSchema = z.object({
  earningsCalendar: z.array(z.object({ date: z.string() })).nullish(),
});

/** Date of the next results, or null when Finnhub does not know it. Never blocks a signal. */
export async function nextEarnings(
  stock: { symbol: string; exchange: string },
  day: string,
): Promise<string | null> {
  const to = new Date(Date.parse(day) + 100 * 86_400_000).toISOString().slice(0, 10);
  try {
    const { earningsCalendar } = await finnhub(
      "/calendar/earnings",
      { symbol: finnhubSymbol(stock.symbol, stock.exchange), from: day, to },
      calendarSchema,
    );
    const dates = (earningsCalendar ?? []).map((e) => e.date).filter((date) => date >= day);
    return dates.sort()[0] ?? null;
  } catch (error) {
    if (!(error instanceof FinnhubError)) throw error;
    console.error("Results date unknown", stock.symbol, error.reason);
    return null;
  }
}
