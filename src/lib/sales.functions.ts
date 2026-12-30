import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Checks the caller's held stocks now, as the morning scan does. */
export const checkSalesNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context: { userId } }): Promise<{ cards: number; unread: string[] }> => {
    const { checkSales } = await import("@/lib/sales.server");
    return checkSales(userId);
  });
