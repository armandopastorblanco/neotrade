import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCheck, CircleHelp, Link2, Pencil, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { DirectionTag } from "@/components/direction-tag";
import { OrderDialog } from "@/components/orders/order-dialog";
import { CheckRow } from "@/components/orders/order-form";
import { MovementDialog } from "@/components/portfolio/movement-dialog";
import { SyncButton } from "@/components/portfolio/sync-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  deleteOrder,
  ordersQuery,
  refreshPortfolio,
  updateOrder,
  type OrderInput,
  type OrderTicket,
  type PortfolioMovement,
} from "@/lib/data";
import {
  formatDateTime,
  formatDay,
  formatMoney,
  formatNumber,
  formatPercent,
  formatPrice,
} from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import { freeTrades, type OrderMatch } from "@/lib/order-match";
import { isOpen, isWaiting, needsAnswer, orderQuantity } from "@/lib/orders";
import { linkOrder } from "@/lib/orders.functions";
import { cn } from "@/lib/utils";

/** Planned and actual price, and what separates them. */
export function orderGap(o: OrderTicket) {
  if (o.executed_price === null) return null;
  const gap = o.executed_price - o.price;
  return `${formatMoney(gap, o.currency, true)}, ${formatPercent((gap / o.price) * 100, true)}`;
}

export function OrderCard({
  order: o,
  match,
  movements,
  used,
  syncedAt,
  canSync,
}: {
  order: OrderTicket;
  /** What the last import suggests for it. */
  match: OrderMatch | undefined;
  movements: PortfolioMovement[];
  used: Set<string>;
  syncedAt: string | null;
  canSync: boolean;
}) {
  const { m } = useI18n();
  const t = m.orders;
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [linking, setLinking] = useState(false);
  const [executing, setExecuting] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ordersQuery.queryKey });
  const change = useMutation({
    mutationFn: (changes: Partial<OrderInput>) => updateOrder({ order: o, changes }),
    onSuccess: refresh,
    onError: () => toast.error(getMessages().orders.updateFailed),
  });
  const remove = useMutation({
    mutationFn: () => deleteOrder(o.id),
    onSuccess: async () => {
      await refresh();
      toast(getMessages().orders.removed);
    },
    onError: () => toast.error(getMessages().common.deleteFailed),
  });
  const now = () => new Date().toISOString();
  const waiting = isWaiting(o);
  const canEdit = o.status === "brouillon" || o.status === "passe";
  const asks = waiting && match?.state === "ask";
  const isLate = waiting && !asks && needsAnswer(o);
  const price = (value: number | null) => (value === null ? "–" : formatPrice(value, o.currency));
  const gap = orderGap(o);
  const close = (status: "annule" | "expire") => change.mutate({ status, closed_at: now() });

  return (
    <article
      aria-label={`${o.name}, ${m.direction[o.direction]}`}
      className="flex h-full flex-col rounded-xl border bg-card p-4 md:p-5"
    >
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg leading-tight font-bold">{o.name}</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {o.ticker} · {t.type[o.order_type]}
          </p>
        </div>
        <DirectionTag direction={o.direction} />
      </header>
      <p className="mt-2 text-sm">
        <span
          className={cn(
            "font-semibold",
            o.status === "confirme" && "text-gain",
            waiting && "text-primary",
          )}
        >
          {t.status[o.status]}
        </span>
        <span className="text-muted-foreground">
          {" · "}
          {[
            t.createdOn(formatDay(o.created_at)),
            o.placed_at && t.placedOn(formatDay(o.placed_at)),
            o.executed_on && t.executedOn(formatDay(o.executed_on)),
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      </p>

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm tabular-nums sm:grid-cols-4">
        <Figure label={t.quantity}>{formatNumber(o.quantity, 8)}</Figure>
        <Figure label={o.order_type === "limite" ? t.limitPrice : t.expectedPrice}>
          {price(o.price)}
        </Figure>
        <Figure label={t.stop}>{price(o.stop_price)}</Figure>
        <Figure label={t.target}>{price(o.target_price)}</Figure>
        {o.executed_quantity > 0 && (
          <>
            <Figure label={t.executed}>
              {t.of(formatNumber(o.executed_quantity, 8), formatNumber(o.quantity, 8))}
            </Figure>
            {o.status !== "confirme" && (
              <Figure label={t.remaining}>
                {formatNumber(orderQuantity(o.quantity - o.executed_quantity, "marche"), 8)}
              </Figure>
            )}
            <Figure label={t.realPrice}>{price(o.executed_price)}</Figure>
            {gap && (
              <Figure label={t.gap} className="col-span-2 sm:col-span-1">
                {gap}
              </Figure>
            )}
          </>
        )}
      </dl>
      {o.note && <p className="mt-3 text-sm break-words whitespace-pre-line">{o.note}</p>}

      {asks && (
        <Question text={match.movementIds.length > 1 ? t.askWhich : t.askOne}>
          <LinkForm
            order={o}
            offered={movements.filter((x) => match.movementIds.includes(x.id))}
            canDecline
          />
        </Question>
      )}
      {isLate && (
        <Question text={t.ask14}>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={change.isPending}
              onClick={() => change.mutate({ asked_at: now() })}
            >
              {t.stillWaiting}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={change.isPending}
              onClick={() => close("annule")}
            >
              {t.cancelled}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setLinking(true)}>
              {t.link}
            </Button>
          </div>
        </Question>
      )}

      <div className="mt-auto pt-3">
        <CheckRow
          label={t.stopPlaced}
          checked={o.stop_placed}
          disabled={change.isPending}
          onChange={(stop_placed) => change.mutate({ stop_placed })}
        />
        {waiting && (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
            <p>{syncedAt ? t.lastSync(formatDateTime(syncedAt)) : t.neverSynced}</p>
            {canSync && <SyncButton size="sm" variant="outline" />}
          </div>
        )}
        {isOpen(o) && (
          <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
            {o.status === "brouillon" && (
              <Button
                size="sm"
                disabled={change.isPending}
                onClick={() => change.mutate({ status: "passe", placed_at: now() })}
              >
                {t.placed}
              </Button>
            )}
            {waiting && (
              <Button size="sm" onClick={() => setExecuting(true)}>
                <CheckCheck /> {m.movement.execute}
              </Button>
            )}
            {canEdit && (
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                <Pencil /> {t.edit}
              </Button>
            )}
            {o.status === "brouillon" ? (
              <Button
                size="sm"
                variant="outline"
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                <Trash2 /> {t.remove}
              </Button>
            ) : (
              <>
                {!isLate && (
                  <Button size="sm" variant="outline" onClick={() => setLinking(true)}>
                    <Link2 /> {t.link}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={change.isPending}
                  onClick={() => close("annule")}
                >
                  {t.cancel}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={change.isPending}
                  onClick={() => close("expire")}
                >
                  {t.expire}
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {canEdit && (
        <OrderDialog
          open={editing}
          onClose={() => setEditing(false)}
          draft={{
            symbol: o.symbol,
            name: o.name,
            currency: o.currency,
            ticker: o.ticker,
            direction: o.direction,
            ticket: o,
          }}
        />
      )}
      {waiting && (
        <MovementDialog
          open={executing}
          onClose={() => setExecuting(false)}
          start={{
            ticketId: o.id,
            kind: o.direction,
            title: { ticker: o.ticker, currency: o.currency, name: o.name, symbol: o.symbol },
            quantity: orderQuantity(o.quantity - o.executed_quantity, "marche"),
            price: o.price,
            currency: o.currency === "USD" ? "USD" : "EUR",
          }}
        />
      )}
      <Dialog open={linking} onOpenChange={setLinking}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="leading-tight">{t.linkTitle(o.name)}</DialogTitle>
            <DialogDescription>{t.linkText}</DialogDescription>
          </DialogHeader>
          <LinkForm
            order={o}
            offered={freeTrades(o, movements, used)
              .flatMap((x) => movements.find((full) => full.id === x.id) ?? [])
              .reverse()
              .slice(0, 50)}
            onDone={() => setLinking(false)}
          />
        </DialogContent>
      </Dialog>
    </article>
  );
}

function Figure({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{children}</dd>
    </div>
  );
}

function Question({ text, children }: { text: string; children: ReactNode }) {
  return (
    <section className="mt-4 rounded-md border border-primary p-3">
      <p className="mb-3 flex items-start gap-2 text-sm font-medium">
        <CircleHelp className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        {text}
      </p>
      {children}
    </section>
  );
}

/** The owner ticks the movements that executed the order. */
function LinkForm({
  order,
  offered,
  canDecline = false,
  onDone,
}: {
  order: OrderTicket;
  offered: PortfolioMovement[];
  /** Asked by the app: what is not ticked is remembered as another order. */
  canDecline?: boolean;
  onDone?: () => void;
}) {
  const { m } = useI18n();
  const t = m.orders;
  const queryClient = useQueryClient();
  const link = useServerFn(linkOrder);
  const [ticked, setTicked] = useState<string[]>([]);
  const save = useMutation({
    mutationFn: (chosen: string[]) =>
      link({
        data: {
          ticketId: order.id,
          chosen,
          declined: canDecline ? offered.map((x) => x.id).filter((id) => !chosen.includes(id)) : [],
        },
      }),
    onSuccess: async ({ error }, chosen) => {
      await refreshPortfolio(queryClient);
      const texts = getMessages().orders;
      if (error) toast.error(texts.linkGone);
      else if (chosen.length > 0) toast.success(texts.linked);
      onDone?.();
    },
    onError: () => toast.error(getMessages().orders.updateFailed),
  });
  if (offered.length === 0) return <p className="text-sm">{t.linkNone}</p>;
  return (
    <div>
      <ul className="max-h-80 overflow-y-auto">
        {offered.map((x) => (
          <li key={x.id}>
            <CheckRow
              label={t.movement(
                formatDay((x.occurred_at ?? "").slice(0, 10)),
                formatNumber(x.quantity ?? 0, 8),
                formatPrice(
                  x.price ?? (x.quantity ? Math.abs(x.amount ?? 0) / x.quantity : 0),
                  order.currency,
                ),
              )}
              checked={ticked.includes(x.id)}
              onChange={(on) =>
                setTicked((list) => (on ? [...list, x.id] : list.filter((id) => id !== x.id)))
              }
            />
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          disabled={ticked.length === 0 || save.isPending}
          onClick={() => save.mutate(ticked)}
        >
          {save.isPending ? m.common.saving : t.confirmChoice}
        </Button>
        {canDecline && (
          <Button
            size="sm"
            variant="outline"
            disabled={save.isPending}
            onClick={() => save.mutate([])}
          >
            {t.noneOfThem}
          </Button>
        )}
      </div>
    </div>
  );
}
