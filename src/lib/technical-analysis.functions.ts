import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** One click computes and saves the figures, then asks the AI only for the explanation. */
export const analyseTechnique = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        ticker: z.string().trim().min(1).max(40),
        currency: z.enum(["EUR", "USD", "CHF", "GBP"]),
        language: z.enum(["fr", "en", "es"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context: { supabase, userId } }) => {
    const { runTechnicalAnalysis } = await import("@/lib/technical-analysis.server");
    return runTechnicalAnalysis(supabase, userId, data);
  });
