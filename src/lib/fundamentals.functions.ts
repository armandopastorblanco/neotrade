import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import {
  commentsSchema,
  figuresSchema,
  readGrid,
  scoreFigures,
  SYMBOL_PATTERN,
  type FundamentalReport,
  type ReportFailure,
} from "@/lib/fundamentals";

const REUSE_DAYS = 7;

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
      const { readFigures, writeComments } = await import("@/lib/fundamentals.server");
      const { FinnhubError } = await import("@/lib/finnhub.server");

      const since = new Date(Date.now() - REUSE_DAYS * 86_400_000).toISOString();
      const [settings, recent] = await Promise.all([
        supabase.from("settings").select("fundamental_grid").maybeSingle(),
        supabase
          .from("fundamental_reports")
          .select("*")
          .eq("symbol", symbol)
          .gte("created_at", since)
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
        const report = { symbol, name, sector, figures, scores, global, comments };
        return { report: { ...report, date: saved.created_at }, error: null };
      }

      let company: Awaited<ReturnType<typeof readFigures>>;
      try {
        company = await readFigures(symbol);
      } catch (error) {
        if (error instanceof FinnhubError) return { error: error.reason };
        throw error;
      }
      if (!company) return { error: "unknown" };
      const { name, sector, figures } = company;
      const { scores, global } = scoreFigures(figures, sector, grid);
      const comments = await writeComments(company, scores);
      const { data: row, error } = await supabase
        .from("fundamental_reports")
        .insert({
          symbol,
          name,
          sector,
          figures,
          scores: scores as unknown as NonNullable<Json>,
          global_score: global,
          ...(comments && { comments }),
        })
        .select("created_at")
        .single();
      if (error) throw error;
      const report = { symbol, name, sector, figures, scores, global, comments };
      return { report: { ...report, date: row.created_at }, error: null };
    },
  );
