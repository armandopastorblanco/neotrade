import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { europeanCountry, finnhubSymbol, splitSymbol } from "@/lib/finnhub-symbol";
import { readGrid, scoreFigures, SYMBOL_PATTERN, type ReportFailure } from "@/lib/fundamentals";
import { readReport, type SavedReport } from "@/lib/fundamentals-history";
import type { Recommendation } from "@/lib/scan/recommendation";

/** Figures are reused this long, or a single day when a service failed to answer. */
const REUSE_DAYS = 90;
const DAY = 86_400_000;

const searchSchema = z.object({
  result: z
    .array(z.object({ symbol: z.string(), description: z.string(), type: z.string().nullish() }))
    .nullish(),
});
const STOCK_TYPES = new Set(["Common Stock", "ADR", "REIT", "GDR", "NY Reg Shrs", ""]);

export type StockMatch = { symbol: string; name: string };

export const searchStocks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ query: z.string().trim().min(1).max(60) }).parse(d))
  .handler(
    async ({
      data,
    }): Promise<{ matches: StockMatch[]; error: null } | { error: ReportFailure }> => {
      const { finnhub, FinnhubError } = await import("@/lib/finnhub.server");
      try {
        const { result } = await finnhub("/search", { q: data.query }, searchSchema);
        const matches = (result ?? [])
          .filter((r) => STOCK_TYPES.has(r.type ?? "") && SYMBOL_PATTERN.test(r.symbol))
          .slice(0, 12)
          .map((r) => ({ symbol: r.symbol, name: r.description }));
        return { matches, error: null };
      } catch (error) {
        if (error instanceof FinnhubError) return { error: error.reason };
        throw error;
      }
    },
  );

export type ReportAnswer =
  | {
      report: SavedReport;
      /** Set when this call made a new analysis, with the card of the moment. */
      created: Recommendation | null;
      error: null;
    }
  | { error: ReportFailure };

/**
 * The latest analysis of a stock. Makes a new one when there is none, or on `refresh`: past ones
 * are never changed. Figures that are still recent are reused, with the stars of today's grid.
 */
export const getFundamentalReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ symbol: z.string(), refresh: z.boolean().default(false) }).parse(d),
  )
  .handler(
    async ({ data: { symbol, refresh }, context: { supabase, userId } }): Promise<ReportAnswer> => {
      if (!SYMBOL_PATTERN.test(symbol)) return { error: "unknown" };
      const latest = await supabase
        .from("fundamental_reports")
        .select("*")
        .eq("symbol", symbol)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (latest.error) throw latest.error;
      const saved = latest.data && readReport(latest.data);
      if (saved && !refresh) return { report: saved, created: null, error: null };

      const { writeComments } = await import("@/lib/fundamentals.server");
      const { readCompany } = await import("@/lib/company.server");
      const { YahooUnavailable } = await import("@/lib/yahoo.server");
      const { FinnhubError } = await import("@/lib/finnhub.server");
      const { safeRecommendation } = await import("@/lib/scan/recommendation.server");

      const settings = await supabase.from("settings").select("fundamental_grid").maybeSingle();
      if (settings.error) throw settings.error;
      const grid = readGrid(settings.data?.fundamental_grid);

      const isRecent = saved && saved.keptUntil > new Date().toISOString();
      let company: Pick<SavedReport, "name" | "sector" | "figures" | "source">;
      let figuresAt = new Date().toISOString();
      let keptUntil: string;
      if (isRecent) {
        company = saved;
        ({ figuresAt, keptUntil } = saved);
      } else {
        const listed = splitSymbol(symbol);
        const stock = listed
          ? await supabase
              .from("universe")
              .select("id, name, lei")
              .eq("symbol", listed.symbol)
              .eq("exchange", listed.exchange)
              .maybeSingle()
          : null;
        if (stock?.error) throw stock.error;
        let found: Awaited<ReturnType<typeof readCompany>>;
        try {
          found = await readCompany(symbol, stock?.data ?? null);
        } catch (error) {
          if (error instanceof FinnhubError) return { error: error.reason };
          if (error instanceof YahooUnavailable) return { error: "europe" };
          throw error;
        }
        if (!found) return { error: "unknown" };
        const { lei } = found;
        if (lei && stock?.data && !stock.data.lei) {
          // Changes nothing for someone who is not an administrator.
          const { error } = await supabase.from("universe").update({ lei }).eq("id", stock.data.id);
          if (error) console.error("The LEI could not be saved", symbol, error);
        }
        company = found.company;
        const days = found.company.temporary ? 1 : REUSE_DAYS;
        keptUntil = new Date(Date.now() + days * DAY).toISOString();
      }

      const { name, sector, figures, source } = company;
      const { scores, global } = scoreFigures(figures, sector, grid);
      const [comments, recommendation] = await Promise.all([
        // The same figures deserve the same words.
        isRecent && saved.comments ? saved.comments : writeComments(company, scores),
        safeRecommendation({ symbol, name, sector, figures, global }, userId),
      ]);
      const { data: row, error } = await supabase
        .from("fundamental_reports")
        .insert({
          symbol,
          name,
          sector,
          source,
          figures,
          scores,
          global_score: global,
          figures_at: figuresAt,
          keep_until: keptUntil,
          recommendation: recommendation.card as unknown as Json,
          ...(comments && { comments }),
        })
        .select("*")
        .single();
      if (error) throw error;
      const report = readReport(row);
      if (!report) throw new Error("The analysis was saved in an unreadable form.");
      return { report, created: recommendation, error: null };
    },
  );

/** Finds the LEI of a European stock just added to the scanned list. Nobody types it. */
export const fillLei = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid() }).parse(d))
  .handler(async ({ data: { id }, context: { supabase } }): Promise<{ found: boolean }> => {
    const { data: stock, error } = await supabase
      .from("universe")
      .select("symbol, name, exchange, asset_type, lei")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!stock || stock.lei || stock.asset_type !== "action") return { found: false };
    const symbol = finnhubSymbol(stock.symbol, stock.exchange);
    const country = europeanCountry(symbol);
    if (!country) return { found: false };
    const { findLei, EsefUnavailable } = await import("@/lib/esef/esef.server");
    const { readProfile } = await import("@/lib/yahoo.server");
    const profile = await readProfile(symbol).catch(() => null);
    try {
      const lei = await findLei(profile ? [stock.name, profile.name] : [stock.name], country);
      if (!lei) return { found: false };
      const saved = await supabase.from("universe").update({ lei }).eq("id", id);
      if (saved.error) throw saved.error;
      return { found: true };
    } catch (failure) {
      // The next analysis of this stock looks again.
      if (failure instanceof EsefUnavailable) return { found: false };
      throw failure;
    }
  });
