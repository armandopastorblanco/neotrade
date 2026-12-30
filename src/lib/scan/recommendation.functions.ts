import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readReport } from "@/lib/fundamentals-history";
import type { Recommendation } from "@/lib/scan/recommendation";

/** Today's recommendation card for a stock the person has analysed, or null without an analysis. */
export const getRecommendation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ symbol: z.string() }).parse(d))
  .handler(
    async ({ data: { symbol }, context: { supabase, userId } }): Promise<Recommendation | null> => {
      const { data, error } = await supabase
        .from("fundamental_reports")
        .select("*")
        .eq("symbol", symbol)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      const report = data && readReport(data);
      if (!report) return null;
      const { safeRecommendation } = await import("@/lib/scan/recommendation.server");
      return safeRecommendation(report, userId);
    },
  );
