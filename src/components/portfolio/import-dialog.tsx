import { CircleHelp, TriangleAlert } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { Stat } from "@/components/portfolio/shared";
import type { ImportFlow } from "@/components/portfolio/use-import";
import { CollapsibleGroup } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDate, formatMoney, formatNumber, formatPrice } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { ImportPreview, MovementSummary } from "@/lib/portfolio/import.server";
import type { Choices } from "@/lib/portfolio/match";
import {
  FIELDS,
  isMappingComplete,
  MODEL_KINDS,
  plain,
  suggestTypes,
  type ColumnMapping,
  type Field,
  type MappingRequest,
} from "@/lib/portfolio/model";

/** The two steps of an import: linking unknown columns, then checking what it will do. */
export function ImportDialog({ flow }: { flow: ImportFlow }) {
  const { m } = useI18n();
  const t = m.importer;
  const { answer, isImporting } = flow;
  const isMapping = answer?.state === "mapping";
  return (
    <Dialog
      open={isMapping || answer?.state === "preview"}
      onOpenChange={(open) => {
        if (!open && !isImporting) flow.close();
      }}
    >
      <DialogContent className="max-w-2xl gap-5" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="leading-tight">
            {isMapping ? t.mapping.title : t.preview.title}
          </DialogTitle>
          <DialogDescription>{isMapping ? t.mapping.text : t.preview.text}</DialogDescription>
        </DialogHeader>
        {answer?.state === "mapping" && (
          <MappingForm
            request={answer.request}
            isPending={flow.isReading}
            onSubmit={(mapping) => flow.link(mapping)}
          />
        )}
        {answer?.state === "preview" && (
          <Preview
            key={JSON.stringify([answer.preview.fresh, answer.preview.questions.map((q) => q.key)])}
            preview={answer.preview}
            flow={flow}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

const NONE = "none";
const FIXED = "fixed:";

function MappingForm({
  request: { headers, samples, values, suggestion },
  isPending,
  onSubmit,
}: {
  request: MappingRequest;
  isPending: boolean;
  onSubmit: (mapping: ColumnMapping) => void;
}) {
  const { m } = useI18n();
  const t = m.importer.mapping;
  const id = useId();
  const [mapping, setMapping] = useState(suggestion);
  const names = [...new Set(headers)];
  const { columns, currency } = mapping;
  const labels = values[columns.type ?? ""] ?? [];
  const unlinked = labels.filter((label) => mapping.types[plain(label)] === undefined).length;
  const isComplete = isMappingComplete(mapping, headers);

  function choose(field: Field, value: string) {
    const { [field]: _old, ...others } = columns;
    const fixed = value.startsWith(FIXED) ? value.slice(FIXED.length) : null;
    const name = value === NONE || fixed ? null : (names[Number(value)] ?? null);
    setMapping({
      columns: name === null ? others : { ...others, [field]: name },
      currency: field === "devise" ? (fixed === "EUR" || fixed === "USD" ? fixed : null) : currency,
      types: field === "type" && name ? suggestTypes(values[name] ?? []) : mapping.types,
    });
  }
  const example = (name: string | undefined) =>
    name && samples.map((row) => row[headers.indexOf(name)]?.trim()).find(Boolean);

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (isComplete && unlinked === 0) onSubmit(mapping);
      }}
    >
      <div className="space-y-4">
        {FIELDS.map((field) => {
          const chosen = columns[field];
          const sample = example(chosen);
          return (
            <div key={field} className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2 sm:items-center">
              <div>
                <Label htmlFor={`${id}-${field}`}>{t.fields[field]}</Label>
                {sample && (
                  <p className="truncate text-xs text-muted-foreground">{t.example(sample)}</p>
                )}
              </div>
              <Select
                value={
                  field === "devise" && currency
                    ? `${FIXED}${currency}`
                    : chosen === undefined
                      ? NONE
                      : String(names.indexOf(chosen))
                }
                onValueChange={(value) => choose(field, value)}
              >
                <SelectTrigger id={`${id}-${field}`} className="h-11 md:h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t.none}</SelectItem>
                  {field === "devise" &&
                    ["EUR", "USD"].map((c) => (
                      <SelectItem key={c} value={`${FIXED}${c}`}>
                        {t.always(c)}
                      </SelectItem>
                    ))}
                  {names.map((name, i) => (
                    <SelectItem key={name} value={String(i)}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        })}
      </div>

      <section aria-labelledby={`${id}-types`}>
        <h3 id={`${id}-types`} className="font-semibold">
          {t.types}
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {columns.type === undefined ? t.noType : labels.length === 0 ? t.tooMany : t.typesText}
        </p>
        <div className="mt-3 space-y-3">
          {labels.map((label) => (
            <div key={label} className="grid grid-cols-2 items-center gap-4">
              <Label htmlFor={`${id}-type-${label}`} className="min-w-0 break-words">
                {label}
              </Label>
              <Select
                value={mapping.types[plain(label)] ?? ""}
                onValueChange={(value) =>
                  setMapping({
                    ...mapping,
                    types: {
                      ...mapping.types,
                      [plain(label)]: value as ColumnMapping["types"][string],
                    },
                  })
                }
              >
                <SelectTrigger
                  id={`${id}-type-${label}`}
                  aria-label={t.typeFor(label)}
                  className="h-11 md:h-10"
                >
                  <SelectValue placeholder={t.chooseType} />
                </SelectTrigger>
                <SelectContent>
                  {MODEL_KINDS.map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {m.movement.kinds[kind]}
                    </SelectItem>
                  ))}
                  <SelectItem value="ignorer">{t.ignore}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      </section>

      {(!isComplete || unlinked > 0) && (
        <p role="status" className="text-sm text-muted-foreground">
          {isComplete ? t.missingTypes(unlinked) : t.missing}
        </p>
      )}
      <Button
        type="submit"
        className="w-full"
        disabled={!isComplete || labels.length === 0 || unlinked > 0 || isPending}
      >
        {isPending ? m.importer.reading : t.next}
      </Button>
    </form>
  );
}

const NEW = "new";

function Preview({ preview: p, flow }: { preview: ImportPreview; flow: ImportFlow }) {
  const { m, lang } = useI18n();
  const t = m.importer.preview;
  const colon = lang === "fr" ? " : " : ": ";
  const [choices, setChoices] = useState<Choices>({});
  const open = p.questions.filter((q) => choices[q.key] === undefined).length;
  const total = p.fresh + p.replaced + p.questions.length;
  const taken = (id: string, key: string) =>
    Object.entries(choices).some(([other, chosen]) => other !== key && chosen === id);
  const describe = (x: MovementSummary) =>
    [
      formatDate(x.day),
      m.movement.kinds[x.kind as keyof typeof m.movement.kinds],
      x.ticker,
      x.quantity !== null && m.movement.shares(formatNumber(x.quantity, 8)),
      x.amount !== null && formatMoney(Math.abs(x.amount), x.currency ?? "EUR"),
    ]
      .filter(Boolean)
      .join(", ");
  const notes = [
    p.report.duplicates > 0 && t.duplicates(p.report.duplicates),
    p.report.transfers > 0 && t.ignored(p.report.transfers),
    p.warnings > 0 && t.warnings(p.warnings),
  ].filter((note) => note !== false);

  if (flow.isImporting)
    return (
      <div role="status" className="py-8 text-center">
        <p className="font-medium">{t.importing}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t.importingText}</p>
      </div>
    );
  return (
    <div className="space-y-6">
      <div>
        <div className="mb-3 text-sm font-medium">
          {t.formats[p.format]}
          {p.usesSavedMapping && (
            <span className="block font-normal text-muted-foreground">
              {m.importer.mapping.saved}
            </span>
          )}
          {p.format === "autre" && (
            <Button
              variant="link"
              className="block h-auto px-0 py-1"
              disabled={flow.isReading}
              onClick={flow.relink}
            >
              {m.importer.mapping.change}
            </Button>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-4">
          <Stat label={t.lines}>{p.report.lines - p.report.blank}</Stat>
          <Stat label={t.fresh}>{p.fresh + p.replaced}</Stat>
          <Stat label={t.known}>{p.known}</Stat>
          <Stat label={t.errors} className={p.errorCount > 0 ? "text-loss" : ""}>
            {p.errorCount}
          </Stat>
        </dl>
        {p.replaced > 0 && <p className="mt-3 text-sm font-medium">{t.replaced(p.replaced)}</p>}
        {notes.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>

      {p.twins > 0 && <Alert>{t.twins(p.twins)}</Alert>}
      {p.negative.length > 0 && <Alert>{t.negative(p.negative.join(", "))}</Alert>}
      {p.lacksDeposits && <Alert>{t.deposits}</Alert>}

      {p.questions.length > 0 && (
        <section aria-labelledby="questions" className="rounded-md border border-primary p-4">
          <h3 id="questions" className="flex items-center gap-2 font-semibold">
            <CircleHelp className="size-4 text-primary" aria-hidden="true" /> {t.questions}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">{t.questionsText}</p>
          <div className="mt-4 space-y-5">
            {p.questions.map((q) => (
              <fieldset key={q.key}>
                <legend className="text-sm font-medium">{describe(q.line)}</legend>
                <RadioGroup
                  className="mt-2"
                  value={choices[q.key] === undefined ? "" : (choices[q.key] ?? NEW)}
                  onValueChange={(value) =>
                    setChoices({ ...choices, [q.key]: value === NEW ? null : value })
                  }
                >
                  {q.candidates.map((candidate) => (
                    <label
                      key={candidate.id}
                      className="flex min-h-11 items-center gap-3 text-sm has-disabled:opacity-50 md:min-h-8"
                    >
                      <RadioGroupItem value={candidate.id} disabled={taken(candidate.id, q.key)} />
                      {describe(candidate)}
                    </label>
                  ))}
                  <label className="flex min-h-11 items-center gap-3 text-sm md:min-h-8">
                    <RadioGroupItem value={NEW} />
                    {t.other}
                  </label>
                </RadioGroup>
              </fieldset>
            ))}
          </div>
        </section>
      )}

      {p.errorCount > 0 && (
        <section aria-labelledby="erreurs">
          <h3 id="erreurs" className="font-semibold">
            {t.errorList} ({p.errorCount})
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {p.keepsErrors ? t.errorsKept : t.errorsLeft}
          </p>
          <ul className="mt-2 max-h-64 divide-y overflow-y-auto border-y text-sm" tabIndex={0}>
            {p.errors.map((e) => (
              <li key={e.line} className="py-2">
                <p className="font-medium text-loss">
                  {t.line(e.line)}
                  {colon}
                  {e.reasons.map((reason) => t.reasons[reason]).join(", ")}
                </p>
                <p className="break-words text-muted-foreground">{e.raw}</p>
              </li>
            ))}
          </ul>
          {p.errorCount > p.errors.length && (
            <p className="mt-1 text-sm text-muted-foreground">
              {t.more(p.errorCount - p.errors.length)}
            </p>
          )}
        </section>
      )}

      <CollapsibleGroup label={`${t.positions} (${p.positions.length})`} forceOpen={false}>
        {p.positions.length > 0 ? (
          <ul className="divide-y border-y text-sm">
            {p.positions.map((x) => (
              <li
                key={`${x.currency}:${x.ticker}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-2"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{x.name ?? x.ticker}</span>
                  <span className="text-xs text-muted-foreground">{x.ticker}</span>
                </span>
                <span className="text-right tabular-nums">
                  {m.movement.at(
                    formatNumber(x.quantity, 4),
                    formatPrice(x.averageCost, x.currency),
                  )}
                  {Math.abs(x.before - x.quantity) > 1e-8 && (
                    <span className="block text-xs text-muted-foreground">
                      {t.before(formatNumber(x.before, 4))}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t.noPosition}</p>
        )}
      </CollapsibleGroup>

      <div className="space-y-2">
        <Button
          className="w-full"
          disabled={open > 0 || flow.isReading}
          onClick={() => flow.confirm(choices, { fresh: p.fresh, replaced: p.replaced })}
        >
          {open > 0 ? t.answerFirst(open) : t.confirm(total)}
        </Button>
        <Button variant="ghost" className="w-full" onClick={flow.close}>
          {m.common.cancel}
        </Button>
      </div>
    </div>
  );
}

function Alert({ children }: { children: ReactNode }) {
  return (
    <p className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-md border border-primary p-3 text-sm">
      <TriangleAlert className="mt-0.5 size-4 text-primary" aria-hidden="true" />
      {children}
    </p>
  );
}
