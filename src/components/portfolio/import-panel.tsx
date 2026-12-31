import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Download, FileUp, Sheet, Trash2, TriangleAlert } from "lucide-react";
import { useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { TextField } from "@/components/fields";
import { ImportDialog } from "@/components/portfolio/import-dialog";
import { SyncButton } from "@/components/portfolio/sync-button";
import { useImport, type ImportSource } from "@/components/portfolio/use-import";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { appSettingsQuery, refreshPortfolio } from "@/lib/data";
import { formatDateTime, formatDay } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import { deletePortfolio } from "@/lib/portfolio-import.functions";
import { modelCsv } from "@/lib/portfolio/model";
import type { SyncReport } from "@/lib/portfolio/report";
import { cn } from "@/lib/utils";

/** The ways to bring movements in: a file, a shared sheet, and how to prepare them. */
export function ImportPanel({
  sheetConnectedAt,
  csvImportedAt,
  report,
}: {
  sheetConnectedAt: string | null;
  csvImportedAt: string | null;
  report: SyncReport | null;
}) {
  const { m, lang } = useI18n();
  const t = m.importer;
  const { data: app } = useQuery(appSettingsQuery);
  const [replacing, setReplacing] = useState(false);
  const [link, setLink] = useState("");
  const [from, setFrom] = useState<"csv" | "sheet">("csv");
  const flow = useImport({
    onDone: () => {
      setReplacing(false);
      setLink("");
    },
  });
  const start = (source: ImportSource) => {
    setFrom("file" in source ? "csv" : "sheet");
    flow.start(source);
  };
  const failure = flow.failure && {
    from,
    text:
      flow.failure.reason === "failed"
        ? t.failed
        : [
            (from === "csv" && t.fileFailures[flow.failure.reason]) ||
              m.portfolio.failures[flow.failure.reason],
            flow.failure.detail && m.portfolio.missingColumns(flow.failure.detail),
          ]
            .filter(Boolean)
            .join(" "),
  };
  const failureOf = (place: "csv" | "sheet") =>
    failure?.from === place && !flow.isReading ? (
      <p role="alert" className="mt-3 text-sm text-loss">
        {failure.text}
      </p>
    ) : null;

  function download() {
    const url = URL.createObjectURL(new Blob([modelCsv(lang)], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "modele-neotrade.csv";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const isConnected = sheetConnectedAt !== null;
  return (
    <div className="space-y-10">
      <section aria-labelledby="guide">
        <h2 id="guide" className="text-lg font-semibold">
          {t.guide}
        </h2>
        <ol className="mt-4 grid gap-5 md:grid-cols-3">
          {t.steps.map((step, i) => (
            <li key={step.title} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
              <span
                aria-hidden="true"
                className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground"
              >
                {i + 1}
              </span>
              <div>
                <h3 className="font-semibold">{step.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-5 grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-md border border-primary p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 text-primary" aria-hidden="true" />
          {t.privacy}
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button variant="outline" onClick={download}>
            <Download /> {t.downloadModel}
          </Button>
          {app?.sheetTemplateUrl && (
            <Button asChild variant="outline">
              <a href={app.sheetTemplateUrl} target="_blank" rel="noreferrer">
                <Copy /> {t.copyModel}
              </a>
            </Button>
          )}
        </div>
      </section>

      <div className="grid items-start gap-8 lg:grid-cols-2">
        <section aria-labelledby="fichier-csv">
          <h2 id="fichier-csv" className="text-lg font-semibold">
            {t.csv}
          </h2>
          <p className="mt-1 mb-4 text-sm text-muted-foreground">
            {csvImportedAt
              ? `${t.lastFile(formatDateTime(csvImportedAt))} ${t.dropAgainHint}`
              : t.csvText}
          </p>
          <DropZone
            title={csvImportedAt ? t.dropAgain : t.drop}
            isBusy={flow.isReading && from === "csv"}
            onFile={(file) => start({ file })}
          />
          {failureOf("csv")}
        </section>

        <section aria-labelledby="google-sheet">
          <h2 id="google-sheet" className="text-lg font-semibold">
            {t.sheet}
          </h2>
          {isConnected && !replacing ? (
            <>
              <p className="mt-1 text-sm text-muted-foreground">
                {t.connectedText(formatDay(sheetConnectedAt))} {m.portfolio.schedule}
              </p>
              <p className="mt-4 flex items-center gap-2 font-semibold">
                <Sheet className="size-5 text-gain" aria-hidden="true" /> {t.connected}
              </p>
              {report?.source === "sheet" && report.held > 0 && (
                <div className="mt-4 rounded-md border border-primary p-3 text-sm">
                  <p>{t.held(report.held)}</p>
                  <Button
                    size="sm"
                    className="mt-3"
                    disabled={flow.isReading}
                    onClick={() => start({ connected: true })}
                  >
                    {flow.isReading && from === "sheet" ? t.reading : t.answer}
                  </Button>
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-3">
                <SyncButton />
                <Button variant="outline" onClick={() => setReplacing(true)}>
                  {t.replace}
                </Button>
              </div>
              {failureOf("sheet")}
            </>
          ) : (
            <form
              noValidate
              className="mt-1"
              onSubmit={(event) => {
                event.preventDefault();
                if (link.trim()) start({ link: link.trim() });
              }}
            >
              <p className="mb-4 text-sm text-muted-foreground">
                {t.sheetText} {isConnected && t.replaceText}
              </p>
              <TextField
                label={t.link}
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder="https://docs.google.com/spreadsheets/d/…"
                maxLength={500}
                value={link}
                onChange={setLink}
              />
              <div className="mt-3 flex flex-wrap gap-3">
                <Button type="submit" disabled={!link.trim() || flow.isReading}>
                  {flow.isReading && from === "sheet" ? t.reading : t.readLink}
                </Button>
                {isConnected && (
                  <Button type="button" variant="ghost" onClick={() => setReplacing(false)}>
                    {m.common.cancel}
                  </Button>
                )}
              </div>
              {failureOf("sheet")}
            </form>
          )}
        </section>
      </div>
      <ImportDialog flow={flow} />
    </div>
  );
}

function DropZone({
  title,
  isBusy,
  onFile,
}: {
  title: string;
  isBusy: boolean;
  onFile: (file: File) => void;
}) {
  const { m } = useI18n();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [isOver, setIsOver] = useState(false);
  const over = (isInside: boolean) => (event: DragEvent) => {
    event.preventDefault();
    setIsOver(isInside);
  };
  return (
    <div
      onDragOver={over(true)}
      onDragLeave={over(false)}
      onDrop={(event) => {
        over(false)(event);
        const [file] = event.dataTransfer.files;
        if (file && !isBusy) onFile(file);
      }}
      className={cn(
        "flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors",
        isOver ? "border-primary bg-accent" : "border-input",
      )}
    >
      <FileUp className="size-6 text-primary" aria-hidden="true" />
      <p className="font-medium">{isBusy ? m.importer.reading : title}</p>
      <Button type="button" disabled={isBusy} onClick={() => input.current?.click()}>
        {m.importer.choose}
      </Button>
      <input
        ref={input}
        id={id}
        type="file"
        accept=".csv,text/csv"
        aria-label={m.importer.choose}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          // The same file can be chosen again once corrected.
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
    </div>
  );
}

/** Erases everything the person imported or typed, after a confirmation. */
export function DeletePortfolio(): ReactNode {
  const { m } = useI18n();
  const t = m.importer.remove;
  const queryClient = useQueryClient();
  const send = useServerFn(deletePortfolio);
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () => send(),
    onSuccess: async () => {
      setAsking(false);
      await refreshPortfolio(queryClient);
      toast(getMessages().importer.remove.done);
    },
    onError: () => toast.error(getMessages().importer.remove.failed),
  });
  return (
    <section aria-labelledby="supprimer" className="border-t pt-6">
      <h2 id="supprimer" className="text-lg font-semibold">
        {t.title}
      </h2>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">{t.text}</p>
      <Button variant="outline" className="mt-4 text-loss" onClick={() => setAsking(true)}>
        <Trash2 /> {t.title}
      </Button>
      <AlertDialog open={asking} onOpenChange={(open) => !remove.isPending && setAsking(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.confirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.confirmText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>{m.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: "destructive" })}
              disabled={remove.isPending}
              onClick={(event) => {
                event.preventDefault();
                remove.mutate();
              }}
            >
              {remove.isPending ? t.removing : t.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
