import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
export const addReference = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        symbol: z.string().min(1).max(30),
        exchange: z.string().max(10),
        name: z.string().min(1).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data, context: { supabase, userId } }) => {
    const role = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
    if (role.error) throw role.error;
    if (!role.data) throw new Error("Forbidden");
    return (await import("@/lib/preselection/europe.server")).verifyReference(data);
  });
