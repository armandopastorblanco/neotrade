import { useMutation, useQueryClient, useSuspenseQueries } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  ChevronDown,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { DirectionTag } from "@/components/direction-tag";
import { orderGap } from "@/components/orders/order-card";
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  deleteTrade,
  holdingsQuery,
  ordersQuery,
  portfolioQuery,
  settingsQuery,
  tradesQuery,
  type OrderTicket,
  type Trade,
} from "@/lib/data";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
  formatPrice,
  todayISO,
} from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { ordersOf } from "@/lib/orders";
import { capitalOf, computeStats, tradePnl } from "@/lib/trading";
import {
  importedJournal,
  latentGain,
  journalStats,
  uniqueImported,
  type ImportedTrade,
} from "@/lib/portfolio/journal";
import {
  computeBook,
  titleKey,
  totalWithDividends,
  valueBook,
  type ValuedPosition,
} from "@/lib/portfolio/compute";
import {
  JOURNAL_GROUPS,
  JOURNAL_SORTS,
  groupJournal,
  journalGroupTotal,
  journalGroupPercent,
  sortJournal,
} from "@/lib/portfolio/journal-sort";

export const Route = createFileRoute("/_authenticated/journal")({
  validateSearch: z.object({
    sort: z.string().optional(),
    order: z.string().optional(),
    group: z.string().optional(),
  }),
  head: () => pageMeta("journal"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(tradesQuery),
      queryClient.ensureQueryData(settingsQuery),
      queryClient.ensureQueryData(holdingsQuery),
      queryClient.ensureQueryData(portfolioQuery),
      queryClient.ensureQueryData(ordersQuery),
    ]),
  component: JournalPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const PAGE = 30;

function JournalPage() {
  const { m, lang } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const sort = JOURNAL_SORTS.find((value) => value === search.sort) ?? "date";
  const ascending = search.order === "asc";
  const grouping = JOURNAL_GROUPS.find((value) => value === search.group) ?? "none";
  const [
    { data: trades },
    { data: settings },
    { data: held },
    { data: portfolio },
    { data: orders },
  ] = useSuspenseQueries({
    queries: [tradesQuery, settingsQuery, holdingsQuery, portfolioQuery, ordersQuery],
  });
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Trade | "new" | null>(null);
  const [deleting, setDeleting] = useState<Trade | null>(null);
  const [visible, setVisible] = useState(PAGE);
  const imported = uniqueImported(importedJournal(portfolio.movements, portfolio.mappings), trades);
  const byKey = new Map(portfolio.mappings.map((row) => [titleKey(row), row]));
  const bySymbol = new Map(
    portfolio.mappings.filter((row) => row.symbol).map((row) => [row.symbol, row]),
  );
  const valued = valueBook(
    computeBook(portfolio.movements),
    (title) => {
      const row = byKey.get(titleKey(title));
      return row?.symbol ? row.last_price : null;
    },
    portfolio.sync?.usd_rate ?? 1,
  ).positions;
  const valuedByKey = new Map(valued.map((position) => [titleKey(position), position]));
  const entries = sortJournal(
    [
      ...trades.map((trade) => ({ kind: "manual" as const, trade })),
      ...imported.map((trade) => ({ kind: "sheet" as const, trade })),
    ].map((entry) => {
      const mapping =
        entry.kind === "sheet"
          ? byKey.get(titleKey(entry.trade))
          : bySymbol.get(entry.trade.symbol);
      const currency = entry.kind === "sheet" ? entry.trade.currency : settings.currency;
      const pnl = tradePnl(entry.trade);
      const gain =
        entry.kind === "sheet"
          ? entry.trade.resultEur
          : pnl === null
            ? null
            : pnl / (currency === "USD" ? (portfolio.sync?.usd_rate ?? 1) : 1);
      return {
        ...entry,
        id: entry.trade.id,
        stock: entry.trade.symbol,
        gain,
        open: entry.trade.closed_on === null,
        latent:
          entry.kind === "sheet" ? (valuedByKey.get(titleKey(entry.trade))?.gainEur ?? null) : null,
        dividends: entry.kind === "sheet" ? entry.trade.dividendsEur : 0,
        costEur:
          entry.kind === "sheet" && entry.trade.closed_on !== null
            ? (entry.trade.costEur ?? null)
            : (entry.trade.entry_price * entry.trade.size) /
              (currency === "USD" ? (portfolio.sync?.usd_rate ?? 1) : 1),
        date:
          entry.trade.closed_on === null
            ? null
            : `${entry.trade.closed_on}T${entry.trade.created_at.split("T")[1] ?? "00:00:00"}`,
        market:
          currency === "USD"
            ? m.portfolio.breakdown.us
            : currency === "EUR"
              ? m.portfolio.breakdown.europe
              : null,
        sector: mapping?.sector ? m.sectors[mapping.sector] : null,
      };
    }),
    sort,
    ascending,
    lang,
  );
  const groups = groupJournal(entries, grouping).map((group) =>
    grouping === "none"
      ? group
      : {
          ...group,
          entries: [
            ...group.entries.filter((entry) => entry.open),
            ...group.entries.filter((entry) => !entry.open),
          ],
        },
  );
  const displayedGroups =
    grouping === "none"
      ? groups.map((group) => ({ ...group, entries: group.entries.slice(0, visible) }))
      : groups.slice(0, visible);
  const totalItems = grouping === "none" ? entries.length : groups.length;
  const hasImport = portfolio.movements.length > 0;
  const stats = hasImport
    ? journalStats(
        trades,
        imported,
        settings.currency === "USD" ? (portfolio.sync?.usd_rate ?? 1) : 1,
        0,
      )
    : computeStats(trades, capitalOf(trades, settings.capital, held.totalEur !== null).start);
  const money = (value: number, signed = false) =>
    formatMoney(value, hasImport ? "EUR" : settings.currency, signed);
  const latent = hasImport ? latentGain(valued) : stats.openCount === 0 ? 0 : null;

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

      {hasImport && (
        <p className="mb-5 max-w-prose text-sm text-muted-foreground">
          {m.journal.sheetHelp}
          {portfolio.sync?.synced_at &&
            ` ${m.journal.lastSync(formatDateTime(portfolio.sync.synced_at))}`}
        </p>
      )}

      <section aria-label={m.journal.stats} className="mb-8">
        <dl className="mb-3 grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3">
          <Stat
            label={m.journal.realizedTotal}
            value={money(stats.realized, true)}
            tone={stats.realized > 0 ? "text-gain" : stats.realized < 0 ? "text-loss" : ""}
            note={m.journal.realizedNote}
          />
          <Stat
            label={m.journal.latentTotal}
            value={latent === null ? "–" : money(latent, true)}
            tone={
              latent !== null && latent > 0
                ? "text-gain"
                : latent !== null && latent < 0
                  ? "text-loss"
                  : ""
            }
            note={latent === null ? m.journal.latentMissing : m.journal.latentNote}
          />
          <Stat
            label={m.journal.profitFactor}
            value={
              stats.profitFactor === null
                ? "–"
                : Number.isFinite(stats.profitFactor)
                  ? formatNumber(stats.profitFactor, 2)
                  : "∞"
            }
            note={
              stats.profitFactor === Infinity
                ? m.journal.noRealizedLoss
                : m.journal.profitFactorNote
            }
          />
        </dl>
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
              hasImport
                ? m.journal.realizedDrawdown
                : stats.drawdown > 0 && stats.drawdownPercent !== null
                  ? money(-stats.drawdown)
                  : undefined
            }
          />
        </dl>
      </section>

      {entries.length > 0 ? (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <span id="journal-sort-label" className="text-sm font-medium">
              {m.journal.sortBy}
            </span>
            <Select
              value={sort}
              onValueChange={(value) => {
                setVisible(PAGE);
                void navigate({
                  search: (prev) => ({
                    ...prev,
                    sort: value,
                    order: value === "market" || value === "sector" ? "asc" : "desc",
                  }),
                });
              }}
            >
              <SelectTrigger aria-labelledby="journal-sort-label" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {JOURNAL_SORTS.map((value) => (
                  <SelectItem key={value} value={value}>
                    {m.journal.sortOptions[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              onClick={() => {
                setVisible(PAGE);
                void navigate({
                  search: (prev) => ({ ...prev, order: ascending ? "desc" : "asc" }),
                });
              }}
            >
              {ascending ? <ArrowUpWideNarrow /> : <ArrowDownWideNarrow />}
              {ascending ? m.journal.ascending : m.journal.descending}
            </Button>
            <span id="journal-group-label" className="text-sm font-medium">
              {m.journal.groupBy}
            </span>
            <Select
              value={grouping}
              onValueChange={(value) => {
                setVisible(PAGE);
                void navigate({ search: (prev) => ({ ...prev, group: value }) });
              }}
            >
              <SelectTrigger aria-labelledby="journal-group-label" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {JOURNAL_GROUPS.map((value) => (
                  <SelectItem key={value} value={value}>
                    {m.journal.groupOptions[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {grouping === "year" && (
            <p className="mb-4 text-sm text-muted-foreground">{m.journal.groupYearHelp}</p>
          )}
          {displayedGroups.map((group, index) => (
            <Collapsible key={`${grouping}:${group.key}`} defaultOpen={grouping === "none"} asChild>
              <section
                aria-labelledby={grouping === "none" ? undefined : `journal-group-${index}`}
                className="mb-6"
              >
                {grouping !== "none" && (
                  <h2
                    id={`journal-group-${index}`}
                    className="mb-3 border-b pb-2 text-lg font-semibold"
                  >
                    {group.key ||
                      (grouping === "year"
                        ? m.journal.open
                        : grouping === "market"
                          ? m.journal.unknownMarket
                          : m.portfolio.breakdown.unknown)}
                    <span className="ml-2 text-sm font-normal text-muted-foreground">
                      ({group.entries.length})
                    </span>
                  </h2>
                )}
                {grouping !== "none" && <GroupTotal rows={group.entries} />}
                <CollapsibleContent className="mt-3">
                  <ul aria-label={m.journal.list} className="grid gap-3 lg:grid-cols-2">
                    {group.entries.map((entry) => (
                      <li key={entry.trade.id}>
                        {(sort === "market" || sort === "sector") && (
                          <p className="mb-1 text-xs font-medium text-muted-foreground">
                            {sort === "market"
                              ? (entry.market ?? m.journal.unknownMarket)
                              : (entry.sector ?? m.portfolio.breakdown.unknown)}
                          </p>
                        )}
                        {entry.kind === "sheet" ? (
                          <ImportedCard
                            trade={entry.trade}
                            position={valuedByKey.get(titleKey(entry.trade)) ?? null}
                            orders={ordersOf(entry.trade, orders.tickets, orders.executions)}
                          />
                        ) : (
                          <TradeCard
                            trade={entry.trade}
                            currency={settings.currency}
                            onEdit={() => setEditing(entry.trade)}
                            onDelete={() => setDeleting(entry.trade)}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                </CollapsibleContent>
              </section>
            </Collapsible>
          ))}
          {visible < totalItems && (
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

function GroupTotal({ rows }: { rows: Parameters<typeof journalGroupPercent>[0] }) {
  const { m } = useI18n();
  const totals = journalGroupTotal(rows);
  const percentages = journalGroupPercent(rows);
  return (
    <div
      aria-label={m.journal.groupTotal}
      className="rounded-xl border border-primary/40 bg-card p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="font-semibold text-primary">{m.journal.groupTotal}</h3>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={m.journal.groupDetails} className="group">
            <ChevronDown className="transition-transform group-data-[state=open]:rotate-180" />
          </Button>
        </CollapsibleTrigger>
      </div>
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {(
          [
            [m.journal.realizedTotal, totals.realized, percentages.realized],
            [m.journal.latentTotal, totals.latent, undefined],
            [m.portfolio.position.dividends, totals.dividends, undefined],
            [m.journal.groupGlobal, totals.total, percentages.total],
          ] as const
        ).map(([label, value, percent]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd
              className={`mt-1 font-semibold tabular-nums ${value === null ? "" : value > 0 ? "text-gain" : value < 0 ? "text-loss" : ""}`}
            >
              {value === null ? "–" : formatMoney(value, "EUR", true)}
              {percent !== undefined && (
                <span className="mt-1 block text-sm">
                  {percent === null ? "–" : formatPercent(percent, true)}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">{m.journal.groupTotalHelp}</p>
      <p className="mt-1 text-xs text-muted-foreground">{m.journal.groupPercentHelp}</p>
      {totals.total === null && (
        <p className="mt-1 text-xs text-muted-foreground">{m.journal.groupTotalMissing}</p>
      )}
    </div>
  );
}

function ImportedCard({
  trade: t,
  orders,
  position,
}: {
  trade: ImportedTrade;
  orders: OrderTicket[];
  position: ValuedPosition | null;
}) {
  const { m, lang } = useI18n();
  const open = t.closed_on === null;
  const gain = open ? (position?.gain ?? null) : t.result;
  const gainEur = open ? (position?.gainEur ?? null) : t.resultEur;
  const cost = t.entry_price * t.size;
  const percent = open
    ? (position?.gainPercent ?? null)
    : gain !== null && cost > 0
      ? (gain / cost) * 100
      : null;
  const total = totalWithDividends(gain, t.dividends);
  const totalEur = totalWithDividends(gainEur, t.dividendsEur);
  const end = t.closed_on ?? todayISO();
  const days = Math.max(
    0,
    Math.round(
      (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${t.opened_on}T00:00:00Z`)) / 86_400_000,
    ),
  );
  const date = (iso: string) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString(lang, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  return (
    <article aria-label={t.symbol} className="h-full rounded-xl border bg-card p-4">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold">{t.symbol}</h2>
          {t.name && t.name.trim().toLowerCase() !== t.symbol.trim().toLowerCase() && (
            <p className="text-sm text-muted-foreground">{t.name}</p>
          )}
          <p className="text-sm text-muted-foreground">
            {date(t.opened_on)}
            {t.closed_on && ` → ${date(t.closed_on)}`}
          </p>
        </div>
        <div className="min-w-0 text-right tabular-nums">
          <p className="text-xs font-normal text-muted-foreground">
            {open ? m.journal.latentTotal : m.portfolio.history.result}
          </p>
          <div
            className={`font-semibold ${gainEur === null ? "" : gainEur < 0 ? "text-loss" : gainEur > 0 ? "text-gain" : ""}`}
          >
            {gainEur === null ? "–" : formatMoney(gainEur, "EUR", true)}
            {percent !== null && (
              <span className="ml-1 text-sm">({formatPercent(percent, true)})</span>
            )}
          </div>
          {open && <p className="text-xs font-normal text-primary">{m.journal.open}</p>}
          {t.currency !== "EUR" && gain !== null && (
            <p className="text-xs font-normal text-muted-foreground">
              {formatMoney(gain, t.currency, true)}
            </p>
          )}
          <p className="mt-2 text-xs font-normal text-muted-foreground">
            {m.portfolio.position.dividends} : {formatMoney(t.dividendsEur, "EUR", true)}
          </p>
          {t.currency !== "EUR" && (
            <p className="text-xs font-normal text-muted-foreground">
              {formatMoney(t.dividends, t.currency, true)}
            </p>
          )}
          <p
            className={`mt-1 text-xs font-semibold ${totalEur === null ? "" : totalEur > 0 ? "text-gain" : totalEur < 0 ? "text-loss" : ""}`}
          >
            {m.portfolio.position.totalWithDividends} :{" "}
            {totalEur === null ? "–" : formatMoney(totalEur, "EUR", true)}
          </p>
          {t.currency !== "EUR" && total !== null && (
            <p className="text-xs font-normal text-muted-foreground">
              {formatMoney(total, t.currency, true)}
            </p>
          )}
        </div>
      </header>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {[
          [m.journal.averageCost, formatMoney(t.entry_price, t.currency)],
          [
            open ? m.portfolio.position.price : m.levels.exit,
            open
              ? position?.price === null || position === null
                ? "–"
                : formatMoney(position.price, t.currency)
              : t.exit_price === null
                ? "–"
                : formatMoney(t.exit_price, t.currency),
          ],
          [m.levels.size, formatNumber(t.size, 4)],
          [m.portfolio.history.held, m.portfolio.history.days(days)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="break-words tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {orders.map((o) => (
        <div key={o.id} className="mt-3 border-t pt-3 text-sm">
          <p className="font-medium">
            {m.journal.orderSource} · {m.direction[o.direction]}{" "}
            {formatNumber(o.executed_quantity, 4)}
            {o.executed_on && `, ${date(o.executed_on)}`}
          </p>
          <p className="text-muted-foreground tabular-nums">
            {m.orders.summary(
              formatPrice(o.price, o.currency),
              o.executed_price === null ? "–" : formatPrice(o.executed_price, o.currency),
              orderGap(o) ?? "–",
            )}
            {o.stop_price !== null && `, ${m.levels.stop} ${formatPrice(o.stop_price, o.currency)}`}
            {o.target_price !== null &&
              `, ${m.levels.target} ${formatPrice(o.target_price, o.currency)}`}
          </p>
          {o.note && <p className="mt-1 break-words whitespace-pre-line">{o.note}</p>}
        </div>
      ))}
    </article>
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
