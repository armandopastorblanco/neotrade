import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SYMBOL_PATTERN } from "@/lib/fundamentals";
import { breakdowns } from "@/lib/portfolio/breakdown";
import { titleKey } from "@/lib/portfolio/compute";
import type { PortfolioAnalysis, SheetFailure } from "@/lib/portfolio/report";
import type { Sector } from "@/lib/sectors";
import type { Listing } from "@/lib/yahoo.server";

/** Reads the caller's own sheet now. */
export const syncNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context: { userId } }): Promise<{ error: SheetFailure | null }> => {
    const { syncPortfolio } = await import("@/lib/portfolio/import.server");
    return syncPortfolio(userId);
  });

export type PricedListing = Listing & {
  price: number;
  /** Already in the list of scanned stocks, so signals and stars know it under this symbol. */
  scanned: boolean;
};

/** Stocks quoted in one currency that match what the owner typed, with their latest price. */
export const findListings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({ query: z.string().trim().min(1).max(60), currency: z.enum(["EUR", "USD"]) })
      .parse(d),
  )
  .handler(
    async ({
      data: { query, currency },
      context: { supabase },
    }): Promise<{ listings: PricedListing[]; failed: boolean }> => {
      const { readQuote, searchListings, YahooUnavailable } = await import("@/lib/yahoo.server");
      const { finnhubSymbol } = await import("@/lib/finnhub-symbol");
      try {
        const [found, universe] = await Promise.all([
          searchListings(query),
          supabase.from("universe").select("symbol, exchange").limit(1000),
        ]);
        if (universe.error) throw universe.error;
        const scanned = new Set(universe.data.map((s) => finnhubSymbol(s.symbol, s.exchange)));
        const priced = await Promise.all(
          found.map(async (listing): Promise<PricedListing[]> => {
            const quote = await readQuote(listing.symbol).catch(() => null);
            if (quote?.currency !== currency) return [];
            return [{ ...listing, price: quote.price, scanned: scanned.has(listing.symbol) }];
          }),
        );
        const listings = priced.flat().sort((a, b) => Number(b.scanned) - Number(a.scanned));
        return { listings, failed: false };
      } catch (error) {
        if (error instanceof YahooUnavailable) return { listings: [], failed: true };
        throw error;
      }
    },
  );

/** Keeps the stock the owner chose for a Revolut ticker. */
export const saveAssociation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        ticker: z.string().min(1).max(20),
        currency: z.enum(["EUR", "USD"]),
        symbol: z.string().regex(SYMBOL_PATTERN),
      })
      .parse(d),
  )
  .handler(
    async ({
      data: { symbol, ...title },
      context: { userId },
    }): Promise<{
      error: "unknown" | "currency" | "price" | "unavailable" | null;
      /** Typed movements that may repeat several imported lines. */
      held?: number;
    }> => {
      const { associate } = await import("@/lib/portfolio/sync.server");
      const { joinManual } = await import("@/lib/portfolio/import.server");
      const { YahooUnavailable } = await import("@/lib/yahoo.server");
      try {
        // Writes only the caller's own row, which must exist.
        const result = await associate(userId, title, symbol);
        if (result.error) return result;
        return { error: null, ...(await joinManual(userId, title)) };
      } catch (error) {
        if (error instanceof YahooUnavailable) return { error: "unavailable" };
        throw error;
      }
    },
  );

/** Asks the AI for a comment on the latest figures, and keeps it. */
export const analysePortfolio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({
      context: { userId },
    }): Promise<{ analysis: PortfolioAnalysis | null; error: "incomplete" | "failed" | null }> => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { loadValuation } = await import("@/lib/portfolio/sync.server");
      const { writeAnalysis } = await import("@/lib/portfolio/analysis.server");
      const { fr } = await import("@/lib/i18n/fr");
      const loaded = await loadValuation(userId);
      if (!loaded || loaded.valuation.totalEur === null || loaded.valuation.positions.length === 0)
        return { analysis: null, error: "incomplete" };
      const { book, valuation, usdRate, mappings } = loaded;
      const byKey = new Map(mappings.map((row) => [titleKey(row), row]));
      const parts = breakdowns(
        valuation,
        book.cash,
        usdRate,
        (p) => (byKey.get(titleKey(p))?.sector as Sector | null | undefined) ?? null,
      );
      const analysis = await writeAnalysis(
        valuation,
        parts,
        (ticker, currency) => byKey.get(titleKey({ ticker, currency }))?.name ?? ticker,
        fr.sectors,
      );
      if (!analysis) return { analysis: null, error: "failed" };
      const { error } = await supabaseAdmin
        .from("portfolio_sync")
        .update({ analysis: { ...analysis }, analysis_at: new Date().toISOString() })
        .eq("user_id", userId);
      if (error) throw error;
      return { analysis, error: null };
    },
  );


/** Valuation only: no import and no intraday sell-signal decision. */
export const refreshQuotesNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context: { userId } }) => {
    const { refreshHeldQuotes } = await import("@/lib/portfolio/sync.server");
    return refreshHeldQuotes(userId);
  });
