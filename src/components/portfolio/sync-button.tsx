import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button, type ButtonProps } from "@/components/ui/button";
import { refreshPortfolio } from "@/lib/data";
import { getMessages, useI18n } from "@/lib/i18n";
import { syncNow } from "@/lib/portfolio.functions";

/** Reads the sheet now, which also confirms the orders placed at the broker. */
export function SyncButton(props: Pick<ButtonProps, "variant" | "size">) {
  const { m } = useI18n();
  const queryClient = useQueryClient();
  const run = useServerFn(syncNow);
  const { mutate, isPending } = useMutation({
    mutationKey: ["sync-portfolio"],
    mutationFn: () => run(),
    onSuccess: async ({ error }) => {
      await refreshPortfolio(queryClient);
      const texts = getMessages().portfolio;
      if (error) toast.error(texts.failures[error]);
      else toast.success(texts.synced);
    },
    onError: () => toast.error(getMessages().portfolio.syncFailed),
  });
  return (
    <Button {...props} type="button" onClick={() => mutate()} disabled={isPending}>
      <RefreshCw className={isPending ? "animate-spin" : ""} aria-hidden="true" />
      {isPending ? m.portfolio.syncing : m.portfolio.sync}
    </Button>
  );
}
