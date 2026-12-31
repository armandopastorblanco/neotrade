import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { refreshPortfolio } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import { refreshQuotesNow } from "@/lib/portfolio.functions";

const reportSchema = z.object({
  updated: z.number(),
  failed: z.array(z.string()),
  rateUpdated: z.boolean(),
});
export function RefreshQuotes({
  updatedAt,
  report,
}: {
  updatedAt: string | null;
  report: unknown;
}) {
  const { m } = useI18n();
  const t = m.portfolio.quotes;
  const client = useQueryClient();
  const run = useServerFn(refreshQuotesNow);
  const mutation = useMutation({
    mutationKey: ["refresh-quotes"],
    mutationFn: () => run(),
    onSuccess: async (r) => {
      await refreshPortfolio(client);
      toast.success(getMessages().portfolio.quotes.report(r.updated, r.failed.length));
    },
    onError: () => toast.error(getMessages().portfolio.syncFailed),
  });
  const parsed = reportSchema.safeParse(report);
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3">
      <Button variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate()}>
        <RefreshCw className={mutation.isPending ? "animate-spin" : ""} />
        {mutation.isPending ? t.refreshing : t.refresh}
      </Button>
      <div className="text-xs text-muted-foreground" role="status">
        {updatedAt && <p>{t.updated(formatDateTime(updatedAt))}</p>}
        {parsed.success && (
          <>
            <p>{t.report(parsed.data.updated, parsed.data.failed.length)}</p>
            {parsed.data.failed.length > 0 && (
              <p className="text-loss">{t.failed(parsed.data.failed.join(", "))}</p>
            )}
            {!parsed.data.rateUpdated && <p>{t.rateKept}</p>}
          </>
        )}
      </div>
    </div>
  );
}
