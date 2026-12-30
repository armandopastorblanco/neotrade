import { useMutation, useQueryClient, useSuspenseQueries } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ChartNoAxesColumn,
  EyeOff,
  Flag,
  RefreshCw,
  RotateCcw,
  Scale,
  ShieldAlert,
  Tag,
  TrendingDown,
} from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { ChartButton } from "@/components/chart-button";
import { DirectionTag } from "@/components/direction-tag";
import { OrderButton } from "@/components/orders/order-button";
import { tone } from "@/components/portfolio/shared";
import { Button } from "@/components/ui/button";
import {
  holdingsQuery,
  ignoreSale,
  portfolioQuery,
  salesQuery,
  type SaleCard as Card,
} from "@/lib/data";
import { formatDateTime, formatDay, formatNumber, formatPercent, formatPrice } from "@/lib/format";
import { getMessages, useI18n, type Messages } from "@/lib/i18n";
import type { SaleKind, SaleSignal } from "@/lib/sales";
import { checkSalesNow } from "@/lib/sales.functions";
import { cn } from "@/lib/utils";

const ICONS: Record<SaleKind, typeof Flag> = {
  stop: ShieldAlert,
  target: Flag,
  trend: TrendingDown,
  valuation: Tag,
  weight: Scale,
  fundamentals: ChartNoAxesColumn,
};

/** The held stocks with a reason to sell, one card each. */
export function SaleCards() {
  const { m } = useI18n();
  const t = m.sales;
  const queryClient = useQueryClient();
  const [{ data: cards }, { data: holdings }, { data: portfolio }] = useSuspenseQueries({
    queries: [salesQuery, holdingsQuery, portfolioQuery],
  });
  const run = useServerFn(checkSalesNow);
  const check = useMutation({
    mutationFn: () => run(),
    onSuccess: async ({ cards: count }) => {
      await Promise.all(
        [salesQuery.queryKey, portfolioQuery.queryKey, holdingsQuery.queryKey].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      toast.success(getMessages().sales.done(count));
    },
    onError: () => toast.error(getMessages().sales.checkFailed),
  });
  if (!holdings.syncedAt) return <p className="py-8 text-muted-foreground">{t.noPortfolio}</p>;
  const checkedAt = portfolio.sync?.sales_checked_at;
  const unread = portfolio.sync?.sales_unread ?? [];

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <Button variant="outline" disabled={check.isPending} onClick={() => check.mutate()}>
          <RefreshCw className={check.isPending ? "animate-spin" : ""} aria-hidden="true" />
          {check.isPending ? t.checking : t.check}
        </Button>
        <p className="max-w-prose">
          {checkedAt ? `${t.checked(formatDateTime(checkedAt))}.` : t.neverChecked} {t.schedule}
        </p>
        {unread.length > 0 && (
          <p className="w-full text-foreground">{t.unread(unread.join(", "))}</p>
        )}
      </div>
      {cards.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {cards.map((card) => (
            <SaleCard key={card.id} card={card} />
          ))}
        </div>
      ) : (
        checkedAt && <p className="py-8 text-muted-foreground">{t.none}</p>
      )}
    </>
  );
}

function detail(signal: SaleSignal, close: string, currency: string, m: Messages): string {
  const t = m.sales.detail;
  const price = (value: number) => formatPrice(value, currency);
  switch (signal.kind) {
    case "stop":
      return (signal.manual ? t.manualStop : t.stop)(close, price(signal.stop));
    case "target":
      return t.target(close, price(signal.target));
    case "trend":
      return t.trend(close, price(signal.average), signal.days);
    case "valuation":
      return t.valuation(
        formatNumber(signal.stars),
        formatPercent(signal.gain, true),
        formatPercent(signal.limit),
      );
    case "weight":
      return t.weight(formatPercent(signal.weight), formatPercent(signal.limit));
    case "fundamentals":
      return [
        signal.before !== null && t.fell(formatNumber(signal.before), formatNumber(signal.score)),
        signal.minimum !== null && t.low(formatNumber(signal.score), formatNumber(signal.minimum)),
      ]
        .filter(Boolean)
        .join(" ");
  }
}

function SaleCard({ card }: { card: Card }) {
  const { m } = useI18n();
  const t = m.sales;
  const queryClient = useQueryClient();
  const { mutate, isPending } = useMutation({
    mutationFn: (ignored: boolean) => ignoreSale({ card, ignored }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: salesQuery.queryKey }),
    onError: () => toast.error(getMessages().sales.answerFailed),
  });
  const ignored = !card.active;
  const close = formatPrice(card.close, card.currency);

  return (
    <article
      aria-label={`${card.name}, ${t.category[card.category]}`}
      className="flex flex-col rounded-xl border bg-card p-4 md:p-5"
    >
      <div className={cn("flex flex-1 flex-col", ignored && "opacity-55")}>
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
          <h2 className="truncate text-lg leading-tight font-bold">{card.name}</h2>
          <DirectionTag direction="vente" />
          <p className="col-span-2 truncate text-sm text-muted-foreground">
            {card.ticker} · {t.since} {formatDay(card.published_on)}
          </p>
        </header>
        <p className="mt-2.5 flex flex-wrap gap-1.5 text-xs font-semibold">
          <span
            className={cn(
              "rounded-md border px-2 py-1",
              card.category === "protection" ? "border-loss text-loss" : "border-gain text-gain",
            )}
          >
            {t.category[card.category]}
          </span>
          {ignored && (
            <span className="rounded-md border border-input px-2 py-1 text-muted-foreground">
              {t.ignored}
            </span>
          )}
        </p>
        <ul aria-label={t.signals} className="mt-4 mb-4 divide-y border-y">
          {card.signals.map((signal) => {
            const Icon = ICONS[signal.kind];
            return (
              <li
                key={signal.kind}
                className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 py-3 text-sm"
              >
                <Icon className="mt-0.5 size-4 text-primary" aria-hidden="true" />
                <div>
                  <h3 className="font-semibold">{t.signal[signal.kind]}</h3>
                  <p className="text-muted-foreground">{detail(signal, close, card.currency, m)}</p>
                </div>
              </li>
            );
          })}
        </ul>
        <dl className="mt-auto grid grid-cols-3 gap-2 text-sm tabular-nums">
          <Figure label={`${t.close}, ${formatDay(card.close_on)}`}>{close}</Figure>
          <Figure label={t.gain} className={tone(card.gain_percent)}>
            {card.gain_percent === null ? "–" : formatPercent(card.gain_percent, true)}
          </Figure>
          <Figure label={t.weight}>
            {card.weight_percent === null ? "–" : formatPercent(card.weight_percent)}
          </Figure>
        </dl>
      </div>
      <div className="mt-4 flex flex-col gap-2">
        {!ignored && (
          <OrderButton
            primary
            draft={{
              symbol: card.symbol,
              name: card.name,
              currency: card.currency,
              ticker: card.ticker,
              direction: "vente",
              sellCardId: card.id,
              price: card.close,
            }}
          />
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={isPending} onClick={() => mutate(!ignored)}>
            {ignored ? <RotateCcw /> : <EyeOff />}
            {ignored ? m.opportunities.unignore : m.opportunities.ignore}
          </Button>
          <ChartButton
            stock={{
              symbol: card.symbol,
              name: card.name,
              type: "action",
              currency: card.currency,
            }}
          />
        </div>
      </div>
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
    <div className="flex min-w-0 flex-col justify-between">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`font-semibold ${className}`}>{children}</dd>
    </div>
  );
}
