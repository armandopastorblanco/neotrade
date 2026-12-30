import type { Tables } from "@/integrations/supabase/types";
import {
  commentsSchema,
  figuresSchema,
  FINNHUB_SOURCE,
  scoresSchema,
  sourceSchema,
  type FundamentalReport,
} from "@/lib/fundamentals";
import { cardSchema, type RecommendationCard } from "@/lib/scan/recommendation";

/** An analysis as it was saved: its stars and its card never change afterwards. */
export type SavedReport = FundamentalReport & { card: RecommendationCard | null };

/** Null when the row predates the current format. */
export function readReport(row: Tables<"fundamental_reports">): SavedReport | null {
  const figures = figuresSchema.safeParse(row.figures);
  const scores = scoresSchema.safeParse(row.scores);
  if (!figures.success || !scores.success) return null;
  return {
    id: row.id,
    symbol: row.symbol,
    name: row.name,
    sector: row.sector,
    date: row.created_at,
    figuresAt: row.figures_at,
    keptUntil: row.keep_until,
    source: sourceSchema.safeParse(row.source).data ?? FINNHUB_SOURCE,
    figures: figures.data,
    scores: scores.data,
    global: row.global_score,
    comments: commentsSchema.safeParse(row.comments).data ?? null,
    card: cardSchema.safeParse(row.recommendation).data ?? null,
  };
}
