import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getPushKey = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => (await (await import("@/lib/push.server")).pushKeys()).publicKey);

const deviceSchema = z.object({
  endpoint: z.string().max(1000),
  p256dh: z.string().max(200),
  auth: z.string().max(100),
  welcome: z.object({ title: z.string().max(100), body: z.string().max(300) }),
});

/** Keeps the device and sends it a first notification, which proves that the channel works. */
export const registerDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => deviceSchema.parse(d))
  .handler(async ({ data, context: { supabase } }): Promise<{ delivered: boolean }> => {
    const { isPushService, sendPush } = await import("@/lib/push.server");
    const { welcome, ...device } = data;
    if (!isPushService(device.endpoint)) return { delivered: false };
    const { error } = await supabase
      .from("push_subscriptions")
      .upsert(device, { onConflict: "user_id,endpoint" });
    if (error) throw error;
    return { delivered: await sendPush(device, { ...welcome, url: "/tableau-de-bord" }) };
  });
