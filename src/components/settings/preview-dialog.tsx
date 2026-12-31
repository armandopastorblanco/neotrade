import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import type { Preferences } from "@/lib/preferences";
import { previewSettings } from "@/lib/preview.functions";

/** What the new settings would have changed over the last 30 days, before they are saved. */
export function PreviewDialog({
  draft,
  version,
  open,
  saving,
  onClose,
  onSave,
}: {
  draft: Preferences;
  version: number;
  open: boolean;
  saving: boolean;
  onClose: () => void;
  onSave: () => void;
}) {
  const { m } = useI18n();
  const texts = m.control.preview;
  const load = useServerFn(previewSettings);
  const { data, isError } = useQuery({
    queryKey: ["settings-preview", version, draft],
    queryFn: () => load({ data: draft }),
    enabled: open,
    retry: false,
    staleTime: 60_000,
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{texts.title}</DialogTitle>
          <DialogDescription>{texts.text}</DialogDescription>
        </DialogHeader>
        <div aria-live="polite">
          {isError ? (
            <p className="text-sm text-loss">{texts.failed}</p>
          ) : !data ? (
            <p className="py-6 text-sm text-muted-foreground">{texts.working}</p>
          ) : (
            <>
              <dl className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-3 rounded-xl border bg-card p-4 text-center">
                <Count label={texts.current} value={data.current} />
                <ArrowRight className="mb-3 size-5 text-muted-foreground" aria-hidden="true" />
                <Count label={texts.next} value={data.next} highlight />
              </dl>
              <div className="mt-4 space-y-2 text-sm text-muted-foreground">
                {data.missing > 0 && (
                  <p className="text-foreground">{texts.missing(data.missing, data.scanned)}</p>
                )}
                <p>{texts.note}</p>
                <p>{m.preselection.previewHint}</p>
              </div>
            </>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {texts.back}
          </Button>
          <Button type="button" disabled={saving || (!data && !isError)} onClick={onSave}>
            {saving ? m.common.saving : m.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Count({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="mt-1 text-sm text-muted-foreground">{label}</dt>
      <dd
        className={`text-4xl font-bold tracking-tight tabular-nums ${highlight ? "text-primary" : ""}`}
      >
        {value}
      </dd>
    </div>
  );
}
