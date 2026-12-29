import { buildPushPayload } from "@block65/webcrypto-web-push";

import { supabaseAdmin } from "@/integrations/supabase/client.server";

/** Contact that push services require: the stable address of the app. */
const CONTACT = "https://project--6bab110d-90de-420d-ac76-6b4779ea668c.lovable.app";
/** Browsers' own push services. Any other address given as a device is refused. */
const PUSH_HOSTS =
  /(^|\.)(googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;

export interface PushMessage {
  title: string;
  body: string;
  url: string;
}
interface Device {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export const isPushService = (endpoint: string) =>
  URL.canParse(endpoint) &&
  new URL(endpoint).protocol === "https:" &&
  PUSH_HOSTS.test(new URL(endpoint).hostname);

const base64Url = (bytes: ArrayBuffer) => Buffer.from(bytes).toString("base64url");

/** The pair that signs every notification, made once and kept where only the server reads it. */
export async function pushKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const read = () =>
    supabaseAdmin.from("push_keys").select("public_key, private_key").maybeSingle();
  let { data, error } = await read();
  if (!error && !data) {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);
    const public_key = base64Url(await crypto.subtle.exportKey("raw", pair.publicKey));
    const { d: private_key = "" } = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const created = await supabaseAdmin
      .from("push_keys")
      .upsert({ id: true, public_key, private_key }, { onConflict: "id", ignoreDuplicates: true });
    if (created.error) throw created.error;
    ({ data, error } = await read());
  }
  if (error) throw error;
  if (!data) throw new Error("The notification keys could not be created.");
  return { publicKey: data.public_key, privateKey: data.private_key };
}

/** Whether the push service accepted the message. A device that is gone is forgotten. */
export async function sendPush(device: Device, message: PushMessage): Promise<boolean> {
  if (!isPushService(device.endpoint)) return false;
  const payload = await buildPushPayload(
    { data: { ...message }, options: { ttl: 12 * 3600, urgency: "normal" } },
    {
      endpoint: device.endpoint,
      expirationTime: null,
      keys: { p256dh: device.p256dh, auth: device.auth },
    },
    { subject: CONTACT, ...(await pushKeys()) },
  );
  const response = await fetch(device.endpoint, {
    ...payload,
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404 || response.status === 410) {
    const { error } = await supabaseAdmin
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", device.endpoint);
    if (error) console.error("A lost device was not removed", error);
  } else if (!response.ok) {
    console.error("Notification refused", response.status, await response.text());
  }
  return response.ok;
}
