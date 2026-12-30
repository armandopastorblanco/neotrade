import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { europeanCountry, finnhubSymbol, splitSymbol } from "@/lib/finnhub-symbol";
import {
  commentsSchema,
  figuresSchema,
  FINNHUB_SOURCE,
  readGrid,
  scoreFigures,
  sourceSchema,
  SYMBOL_PATTERN,
  type FundamentalReport,
  type ReportFailure,
} from "@/lib/fundamentals";

/** A report is reused this long, or a single day when a service failed to answer. */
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

export const getFundamentalReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ symbol: z.string() }).parse(d))
  .handler(
    async ({
      data: { symbol },
      context: { supabase },
    }): Promise<{ report: FundamentalReport; error: null } | { error: ReportFailure }> => {
      if (!SYMBOL_PATTERN.test(symbol)) return { error: "unknown" };
      const { writeComments } = await import("@/lib/fundamentals.server");
      const { readCompany } = await import("@/lib/company.server");
      const { YahooUnavailable } = await import("@/lib/yahoo.server");
      const { FinnhubError } = await import("@/lib/finnhub.server");

      const [settings, recent] = await Promise.all([
        supabase.from("settings").select("fundamental_grid").maybeSingle(),
        supabase
          .from("fundamental_reports")
          .select("*")
          .eq("symbol", symbol)
          .gt("keep_until", new Date().toISOString())
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (settings.error) throw settings.error;
      if (recent.error) throw recent.error;
      const grid = readGrid(settings.data?.fundamental_grid);

      const saved = recent.data;
      const savedFigures = saved && figuresSchema.safeParse(saved.figures);
      if (saved && savedFigures?.success) {
        // The figures are reused, the stars follow the grid of the day.
        const { sector, name } = saved;
        const figures = savedFigures.data;
        const { scores, global } = scoreFigures(figures, sector, grid);
        const savedComments = commentsSchema.safeParse(saved.comments);
        // The previous AI call may have billed even when its answer was lost: do not send it again.
        const comments = savedComments.success ? savedComments.data : null;
        const { error } = await supabase
          .from("fundamental_reports")
          .update({
            scores: scores as unknown as NonNullable<Json>,
            global_score: global,
            ...(comments && { comments }),
          })
          .eq("id", saved.id);
        if (error) throw error;
        const source = sourceSchema.safeParse(saved.source).data ?? FINNHUB_SOURCE;
        const report = { symbol, name, sector, source, figures, scores, global, comments };
        const dates = { date: saved.created_at, keptUntil: saved.keep_until };
        return { report: { ...report, ...dates }, error: null };
      }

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
      const { company, lei } = found;
      if (lei && stock?.data && !stock.data.lei) {
        // Changes nothing for someone who is not an administrator.
        const { error } = await supabase.from("universe").update({ lei }).eq("id", stock.data.id);
        if (error) console.error("The LEI could not be saved", symbol, error);
      }
      const { name, sector, figures, source } = company;
      const { scores, global } = scoreFigures(figures, sector, grid);
      const comments = await writeComments(company, scores);
      const { data: row, error } = await supabase
        .from("fundamental_reports")
        .insert({
          symbol,
          name,
          sector,
          source,
          figures,
          scores: scores as unknown as NonNullable<Json>,
          global_score: global,
          keep_until: new Date(
            Date.now() + (company.temporary ? 1 : REUSE_DAYS) * DAY,
          ).toISOString(),
          ...(comments && { comments }),
        })
        .select("created_at, keep_until")
        .single();
      if (error) throw error;
      const report = { symbol, name, sector, source, figures, scores, global, comments };
      const dates = { date: row.created_at, keptUntil: row.keep_until };
      return { report: { ...report, ...dates }, error: null };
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
