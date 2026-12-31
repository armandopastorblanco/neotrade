import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { refreshPortfolio } from "@/lib/data";
import { getMessages } from "@/lib/i18n";
import { importFile, previewFile } from "@/lib/portfolio-import.functions";
import type { Choices } from "@/lib/portfolio/match";
import type { ColumnMapping } from "@/lib/portfolio/model";
import { MAX_FILE_BYTES, type SheetFailure } from "@/lib/portfolio/report";

/** A dropped file, a pasted link, or the sheet already connected. */
export type ImportSource = { file: File } | { link: string } | { connected: true };

interface Options {
  mapping: ColumnMapping | null;
  remap?: boolean;
  choices?: Choices;
  seen?: { fresh: number; replaced: number };
}

function formOf(source: ImportSource, options: Options): FormData {
  const form = new FormData();
  if ("file" in source) form.set("file", source.file);
  form.set("options", JSON.stringify({ ...options, link: "link" in source ? source.link : null }));
  return form;
}

type Answer = Awaited<ReturnType<typeof previewFile>>;

/** Reads a file, shows what it would do, then imports it once its owner agrees. */
export function useImport({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const preview = useServerFn(previewFile);
  const send = useServerFn(importFile);
  const [source, setSource] = useState<ImportSource | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [tooLarge, setTooLarge] = useState(false);

  const close = () => {
    setSource(null);
    setAnswer(null);
    setMapping(null);
  };
  const reading = useMutation({
    mutationFn: ({ from, options }: { from: ImportSource; options: Options }) =>
      preview({ data: formOf(from, options) }),
    onSuccess: setAnswer,
  });
  const importing = useMutation({
    mutationFn: (options: Options) => {
      if (!source) throw new Error("Nothing to import.");
      return send({ data: formOf(source, options) });
    },
    onSuccess: async (result) => {
      if (result.state !== "done") {
        if (result.state === "preview") toast.warning(getMessages().importer.preview.changed);
        setAnswer(result);
        return;
      }
      await refreshPortfolio(queryClient);
      toast.success(getMessages().importer.preview.done(result.report.imported));
      close();
      onDone();
    },
    onError: () => toast.error(getMessages().importer.failed),
  });

  const failure: { reason: SheetFailure | "failed"; detail: string | null } | null = tooLarge
    ? { reason: "large", detail: null }
    : reading.isError
      ? { reason: "failed", detail: null }
      : answer?.state === "error"
        ? answer
        : null;

  return {
    source,
    answer,
    failure,
    isReading: reading.isPending,
    isImporting: importing.isPending,
    start(from: ImportSource) {
      const isLarge = "file" in from && from.file.size > MAX_FILE_BYTES;
      setTooLarge(isLarge);
      setSource(from);
      setMapping(null);
      setAnswer(null);
      if (!isLarge) reading.mutate({ from, options: { mapping: null } });
    },
    link(next: ColumnMapping) {
      if (!source) return;
      setMapping(next);
      reading.mutate({ from: source, options: { mapping: next } });
    },
    relink() {
      if (source) reading.mutate({ from: source, options: { mapping, remap: true } });
    },
    confirm(choices: Choices, seen: { fresh: number; replaced: number }) {
      importing.mutate({ mapping, choices, seen });
    },
    close,
  };
}
export type ImportFlow = ReturnType<typeof useImport>;
