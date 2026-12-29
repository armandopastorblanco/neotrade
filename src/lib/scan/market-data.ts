import type { Json, Tables } from "@/integrations/supabase/types";
import { figuresSchema } from "@/lib/fundamentals";
import type { StockFacts } from "@/lib/scan/evaluate";
import type { Bar } from "@/lib/scan/indicators";

/** Prices are kept as short rows, five times smaller than objects. */
export const packBars = (bars: Bar[]): Json =>
  bars.map((b) => [b.date, b.high, b.low, b.close, b.volume]);

export const unpackBars = (packed: Json): Bar[] =>
  (packed as [string, number, number, number, number][]).map(
    ([date, high, low, close, volume]) => ({ date, high, low, close, volume }),
  );

export function readFacts(
  stock: { exchange: string; asset_type: string },
  data: Pick<Tables<"market_data">, "industry" | "market_cap" | "figures"> | null | undefined,
): StockFacts {
  const figures = figuresSchema.safeParse(data?.figures);
  return {
    exchange: stock.exchange,
    asset_type: stock.asset_type,
    industry: data?.industry ?? null,
    marketCap: data?.market_cap ?? null,
    figures: figures.success ? figures.data : null,
  };
}
