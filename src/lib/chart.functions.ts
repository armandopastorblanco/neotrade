import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ChartData } from "@/lib/scan/chart";

/** Prices and levels of one stock. Only reads: it saves no price and creates no signal. */
export const getChart = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        symbol: z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,24}$/),
        name: z.string().max(200).nullable(),
        type: z.enum(["action", "etf", "crypto"]),
        currency: z
          .string()
          .regex(/^[A-Z]{3}$/)
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context: { supabase, userId } }): Promise<ChartData> => {
    const { readChart } = await import("@/lib/scan/chart.server");
    return readChart(data, supabase, userId);
  });
