import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SYMBOL_PATTERN } from "@/lib/fundamentals";

/** Links an order to the imported movements its owner recognises. Sends nothing to a broker. */
export const linkOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        ticketId: z.string().uuid(),
        chosen: z.array(z.string().uuid()).max(50),
        declined: z.array(z.string().uuid()).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data, context: { userId } }): Promise<{ error: "gone" | null }> => {
    const { loadMovements } = await import("@/lib/portfolio/sync.server");
    const { linkMovements } = await import("@/lib/orders.server");
    return linkMovements(userId, data, await loadMovements(userId));
  });

/** Keeps the Revolut ticker the owner typed for a stock never bought before. */
export const linkTicker = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        ticker: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z0-9][A-Z0-9.-]{0,19}$/),
        currency: z.enum(["EUR", "USD"]),
        symbol: z.string().regex(SYMBOL_PATTERN),
      })
      .parse(d),
  )
  .handler(
    async ({
      data: { symbol, ...title },
      context: { userId },
    }): Promise<{
      error: "taken" | "unknown" | "currency" | "price" | "unavailable" | null;
    }> => {
      const { addTicker } = await import("@/lib/portfolio/sync.server");
      const { YahooUnavailable } = await import("@/lib/yahoo.server");
      try {
        return await addTicker(userId, title, symbol);
      } catch (error) {
        if (error instanceof YahooUnavailable) return { error: "unavailable" };
        throw error;
      }
    },
  );

/** Day of the next results, null when nobody publishes it. */
export const nextResults = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ symbol: z.string().regex(SYMBOL_PATTERN) }).parse(d))
  .handler(async ({ data: { symbol } }): Promise<{ on: string | null }> => {
    const { nextEarnings } = await import("@/lib/scan/earnings.server");
    const { parisNow } = await import("@/lib/format");
    // The symbol already carries its market suffix.
    return { on: await nextEarnings({ symbol, exchange: "" }, parisNow().day) };
  });
