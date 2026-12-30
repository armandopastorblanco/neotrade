import { useMutation, useQueryClient, useSuspenseQueries } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { DirectionTag } from "@/components/direction-tag";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { TradeDialog } from "@/components/trade-form";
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
import { Button } from "@/components/ui/button";
import { deleteTrade, holdingsQuery, settingsQuery, tradesQuery, type Trade } from "@/lib/data";
import { formatDate, formatMoney, formatNumber, formatPercent, formatPrice } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { capitalOf, computeStats, tradePnl } from "@/lib/trading";

export const Route = createFileRoute("/_authenticated/journal")({
  head: () => pageMeta("journal"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(tradesQuery),
      queryClient.ensureQueryData(settingsQuery),
      queryClient.ensureQueryData(holdingsQuery),
    ]),
  component: JournalPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const PAGE = 30;

function JournalPage() {
  const { m } = useI18n();
  const [{ data: trades }, { data: settings }, { data: held }] = useSuspenseQueries({
    queries: [tradesQuery, settingsQuery, holdingsQuery],
  });
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Trade | "new" | null>(null);
  const [deleting, setDeleting] = useState<Trade | null>(null);
  const [visible, setVisible] = useState(PAGE);
  const stats = computeStats(
    trades,
    capitalOf(trades, settings.capital, held.totalEur !== null).start,
  );
  const money = (value: number, signed = false) => formatMoney(value, settings.currency, signed);

  const remove = useMutation({
    mutationFn: deleteTrade,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: tradesQuery.queryKey });
      toast(getMessages().journal.deleted);
    },
    onError: () => toast.error(getMessages().common.deleteFailed),
  });

  return (
    <>
      <PageHeader
        title={m.nav.journal}
        action={
          <Button onClick={() => setEditing("new")}>
            <Plus /> {m.journal.newTrade}
          </Button>
        }
      />

      <section aria-label={m.journal.stats} className="mb-8">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-4">
          <Stat
            label={m.journal.winRate}
            value={stats.winRate === null ? "–" : formatPercent(stats.winRate)}
            note={m.journal.closedCount(stats.closedCount)}
          />
          <Stat
            label={m.journal.averageGain}
            value={stats.averageGain === null ? "–" : money(stats.averageGain, true)}
            tone={stats.averageGain === null ? "" : "text-gain"}
          />
          <Stat
            label={m.journal.averageLoss}
            value={stats.averageLoss === null ? "–" : money(stats.averageLoss, true)}
            tone={stats.averageLoss === null ? "" : "text-loss"}
          />
          <Stat
            label={m.journal.drawdown}
            value={
              stats.closedCount === 0
                ? "–"
                : stats.drawdownPercent === null
                  ? money(stats.drawdown > 0 ? -stats.drawdown : 0)
                  : formatPercent(stats.drawdown > 0 ? -stats.drawdownPercent : 0)
            }
            tone={stats.drawdown > 0 ? "text-loss" : ""}
            note={
              stats.drawdown > 0 && stats.drawdownPercent !== null
                ? money(-stats.drawdown)
                : undefined
            }
          />
        </dl>
      </section>

      {trades.length > 0 ? (
        <>
          <ul aria-label={m.journal.list} className="grid gap-3 lg:grid-cols-2">
            {trades.slice(0, visible).map((t) => (
              <li key={t.id}>
                <TradeCard
                  trade={t}
                  currency={settings.currency}
                  onEdit={() => setEditing(t)}
                  onDelete={() => setDeleting(t)}
                />
              </li>
            ))}
          </ul>
          {visible < trades.length && (
            <Button
              variant="outline"
              className="mt-5 w-full md:w-auto"
              onClick={() => setVisible((v) => v + PAGE)}
            >
              {m.journal.more}
            </Button>
          )}
        </>
      ) : (
        <p className="max-w-prose text-muted-foreground">{m.journal.empty}</p>
      )}

      {editing && (
        <TradeDialog
          trade={editing === "new" ? null : editing}
          currency={settings.currency}
          onClose={() => setEditing(null)}
        />
      )}

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{m.journal.deleteTitle(deleting?.symbol ?? "")}</AlertDialogTitle>
            <AlertDialogDescription>{m.journal.deleteText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{m.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleting && remove.mutate(deleting.id)}
            >
              {m.journal.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function Stat({
  label,
  value,
  note,
  tone = "",
}: {
  label: string;
  value: string;
  note?: string | undefined;
  tone?: string;
}) {
  return (
    <div className="bg-card p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd>
        <span className={`mt-1 block text-lg font-semibold tabular-nums md:text-xl ${tone}`}>
          {value}
        </span>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </dd>
    </div>
  );
}

function TradeCard({
  trade: t,
  currency,
  onEdit,
  onDelete,
}: {
  trade: Trade;
  currency: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { m } = useI18n();
  const pnl = tradePnl(t);
  return (
    <article aria-label={t.symbol} className="h-full rounded-xl border bg-card p-4">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-lg font-bold">{t.symbol}</h2>
            <DirectionTag direction={t.direction} />
          </div>
          <p className="text-sm text-muted-foreground">
            {formatDate(t.opened_on)}
            {t.closed_on && t.closed_on !== t.opened_on && ` → ${formatDate(t.closed_on)}`}
          </p>
        </div>
        {pnl === null ? (
          <span className="rounded-md border border-primary px-2 py-1 text-xs font-semibold text-primary">
            {m.journal.open}
          </span>
        ) : (
          <span
            className={`font-semibold tabular-nums ${pnl < 0 ? "text-loss" : pnl > 0 ? "text-gain" : ""}`}
          >
            {formatMoney(pnl, currency, true)}
          </span>
        )}
      </header>
      <dl className="mt-3 grid grid-cols-4 gap-2 text-sm">
        {[
          [m.levels.entry, formatPrice(t.entry_price)],
          [m.levels.stop, t.stop_price === null ? "–" : formatPrice(t.stop_price)],
          [m.levels.exit, t.exit_price === null ? "–" : formatPrice(t.exit_price)],
          [m.levels.size, formatNumber(t.size, 6)],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-[0.8125rem] font-medium break-words tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm break-words whitespace-pre-line">{t.reason}</p>
      <footer className="mt-2 flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">
          {m.journal.emotion(m.emotion[t.emotion].toLowerCase())}
        </span>
        <span className="-mr-2 flex">
          <Button variant="ghost" onClick={onEdit}>
            <Pencil /> {pnl === null ? m.journal.close : m.journal.edit}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={m.journal.deleteLabel(t.symbol)}
            onClick={onDelete}
          >
            <Trash2 className="text-muted-foreground" />
          </Button>
        </span>
      </footer>
    </article>
  );
}
