import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type SyncStockResult = {
  error: string | null;
  signals: number;
  lastBar: string | null;
};

/** Runs a manual scan for one stock in the universe. Restricted to administrators. */
export const syncUniverseStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid() }).parse(d))
  .handler(async ({ data: { id }, context: { supabase } }): Promise<SyncStockResult> => {
    const { data: roles, error: roleError } = await supabase
      .from("user_roles")
      .select("role")
      .eq("role", "admin")
      .limit(1);
    if (roleError) throw roleError;
    if (roles.length === 0) return { error: "forbidden", signals: 0, lastBar: null };

    const { scanSingleStock } = await import("@/lib/workflows/scan-bourse/scan.server");
    return scanSingleStock(id);
  });
