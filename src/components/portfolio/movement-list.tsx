import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { MovementDialog, useSalesCheck } from "@/components/portfolio/movement-dialog";
import { nameOf, type MappingsByKey } from "@/components/portfolio/shared";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { refreshPortfolio, type PortfolioMovement } from "@/lib/data";
import { formatDate, formatMoney, formatNumber, formatPrice } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import { deleteMovement } from "@/lib/portfolio-import.functions";
import type { Source } from "@/lib/portfolio/report";

const PAGE = 20;
const SOURCES = ["csv", "sheet", "manuel"] as const satisfies readonly Source[];
export const sourceOf = (value: string) => SOURCES.find((s) => s === value) ?? null;

/** Every movement, latest first, with where it came from. Only the typed ones can be changed. */
export function MovementList({
  movements,
  byKey,
  source,
  onSourceChange,
}: {
  movements: PortfolioMovement[];
  byKey: MappingsByKey;
  source: Source | null;
  onSourceChange: (source: Source | null) => void;
}) {
  const { m } = useI18n();
  const t = m.movement;
  const queryClient = useQueryClient();
  const send = useServerFn(deleteMovement);
  const checkSales = useSalesCheck();
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<PortfolioMovement | null>(null);
  const [removing, setRemoving] = useState<PortfolioMovement | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => send({ data: { id } }),
    onSuccess: async ({ error }) => {
      await refreshPortfolio(queryClient);
      const texts = getMessages().movement;
      if (error) toast.error(texts.failures[error]);
      else {
        toast(texts.removed);
        checkSales();
      }
      setRemoving(null);
    },
    onError: () => toast.error(getMessages().common.deleteFailed),
  });

  const list = [...movements].reverse().filter((x) => !source || x.source === source);
  const nameFor = (x: PortfolioMovement) =>
    x.ticker && x.currency ? nameOf(byKey, { ticker: x.ticker, currency: x.currency }) : null;
  const describe = (x: PortfolioMovement) =>
    [t.kinds[x.kind], nameFor(x), x.occurred_at && formatDate(x.occurred_at.slice(0, 10))]
      .filter(Boolean)
      .join(", ");
  const count = (value: Source) => movements.filter((x) => x.source === value).length;

  return (
    <section aria-labelledby="mouvements" className="mb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="mouvements" className="text-lg font-semibold">
          {t.history} ({list.length})
        </h2>
        <ToggleGroup
          type="single"
          value={source ?? "toutes"}
          onValueChange={(value) => {
            if (!value) return;
            setShown(PAGE);
            onSourceChange(sourceOf(value));
          }}
          aria-label={t.filter}
          className="flex-wrap justify-start gap-1 rounded-lg bg-muted p-1"
        >
          <ToggleGroupItem
            value="toutes"
            className="h-9 px-3 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground md:h-8"
          >
            {t.all}
          </ToggleGroupItem>
          {SOURCES.map((value) => (
            <ToggleGroupItem
              key={value}
              value={value}
              className="h-9 px-3 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground md:h-8"
            >
              {t.sources[value]} ({count(value)})
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {list.length > 0 ? (
        <ul className="mt-3 divide-y border-y" aria-label={t.history}>
          {list.slice(0, shown).map((x) => (
            <li
              key={x.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 py-3 text-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold">{nameFor(x) ?? t.kinds[x.kind]}</p>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
                  <span>
                    {x.occurred_at ? formatDate(x.occurred_at.slice(0, 10)) : "–"}
                    {nameFor(x) && ` · ${x.kind === "inconnu" ? x.type : t.kinds[x.kind]}`}
                    {x.quantity !== null &&
                      ` · ${
                        x.price !== null && x.price !== undefined
                          ? t.at(
                              formatNumber(x.quantity, 8),
                              formatPrice(x.price, x.currency ?? "EUR"),
                            )
                          : t.shares(formatNumber(x.quantity, 8))
                      }`}
                  </span>
                  <Badge variant={x.source === "manuel" ? "default" : "secondary"}>
                    {t.sources[x.source]}
                  </Badge>
                </div>
                {x.note && <p className="mt-1 break-words whitespace-pre-line">{x.note}</p>}
              </div>
              <div className="flex items-center gap-1">
                <p className="text-right font-semibold tabular-nums">
                  {x.amount === null || x.kind === "division"
                    ? "–"
                    : formatMoney(Math.abs(x.amount), x.currency ?? "EUR")}
                </p>
                {x.source === "manuel" && (
                  <>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t.editFor(describe(x))}
                      onClick={() => setEditing(x)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t.removeFor(describe(x))}
                      onClick={() => setRemoving(x)}
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">{t.none}</p>
      )}
      {list.length > shown && (
        <Button variant="outline" className="mt-4" onClick={() => setShown(shown + PAGE * 3)}>
          {t.more(list.length - shown)}
        </Button>
      )}

      {editing && (
        <MovementDialog
          key={editing.id}
          open
          onClose={() => setEditing(null)}
          start={{ movement: editing }}
        />
      )}
      <AlertDialog
        open={removing !== null}
        onOpenChange={(open) => !open && !remove.isPending && setRemoving(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.removeTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {removing && `${describe(removing)}. `}
              {t.removeText}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>{m.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (removing) remove.mutate(removing.id);
              }}
            >
              {remove.isPending ? m.portfolio.syncing : m.orders.remove}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
