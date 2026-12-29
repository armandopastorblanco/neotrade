import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { getMessages, useI18n } from "@/lib/i18n";
import { getPushKey, registerDevice } from "@/lib/push.functions";

type DeviceState = "embedded" | "unsupported" | "blocked" | "ready" | "active";

const subscription = async () =>
  (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();

async function readState(): Promise<DeviceState> {
  if (window.self !== window.top) return "embedded"; // Browsers refuse the question inside a frame.
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window))
    return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return (await subscription()) ? "active" : "ready";
}

/** Turns notifications on or off for the phone or computer in use. */
export function PushDevice() {
  const { m } = useI18n();
  const texts = m.control.device;
  const queryClient = useQueryClient();
  const loadKey = useServerFn(getPushKey);
  const register = useServerFn(registerDevice);
  const { data: state } = useQuery({ queryKey: ["push-device"], queryFn: readState });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["push-device"] });

  const activate = useMutation({
    mutationFn: async () => {
      if ((await Notification.requestPermission()) !== "granted") return null;
      await navigator.serviceWorker.register("/push-sw.js");
      const { pushManager } = await navigator.serviceWorker.ready;
      const device = await pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: await loadKey(),
      });
      const { p256dh = "", auth = "" } = device.toJSON().keys ?? {};
      const words = getMessages().control.device;
      try {
        return await register({
          data: {
            endpoint: device.endpoint,
            p256dh,
            auth,
            welcome: { title: words.welcomeTitle, body: words.welcomeBody },
          },
        });
      } catch (error) {
        await device.unsubscribe(); // Not saved: the device must not look active.
        throw error;
      }
    },
    onSuccess: (result) => {
      const words = getMessages().control.device;
      if (result?.delivered) toast.success(words.delivered);
      else if (result) toast.error(words.notDelivered);
    },
    onError: () => toast.error(getMessages().control.device.failed),
    onSettled: refresh,
  });

  const deactivate = useMutation({
    mutationFn: async () => {
      const device = await subscription();
      if (!device) return;
      const { error } = await supabase
        .from("push_subscriptions")
        .delete()
        .eq("endpoint", device.endpoint);
      if (error) throw error;
      await device.unsubscribe();
    },
    onError: () => toast.error(getMessages().settings.failed),
    onSettled: refresh,
  });

  if (!state) return null;
  return (
    <div className="rounded-md border border-dashed border-input p-3 text-sm">
      {state === "ready" ? (
        <Button
          type="button"
          variant="outline"
          className="w-full sm:w-auto"
          disabled={activate.isPending}
          onClick={() => activate.mutate()}
        >
          <BellRing /> {activate.isPending ? texts.activating : texts.activate}
        </Button>
      ) : state === "active" ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p>{texts.active}</p>
          <Button
            type="button"
            variant="outline"
            disabled={deactivate.isPending}
            onClick={() => deactivate.mutate()}
          >
            {texts.deactivate}
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground">{texts[state]}</p>
      )}
    </div>
  );
}
