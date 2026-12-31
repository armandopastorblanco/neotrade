import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Calculator,
  CalendarClock,
  ChartNoAxesColumn,
  Check,
  EyeOff,
  RotateCcw,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { ChartButton } from "@/components/chart-button";
import { DirectionTag } from "@/components/direction-tag";
import { OrderButton } from "@/components/orders/order-button";
import { PriceLadder } from "@/components/price-ladder";
import { Stars } from "@/components/stars";
import { Button } from "@/components/ui/button";
import { opportunityText } from "@/lib/alert-text";
import { opportunitiesQuery, setOpportunityStatus } from "@/lib/data";
import { finnhubSymbol } from "@/lib/finnhub-symbol";
import { formatDate, formatNumber } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import type { OpportunityView, Recommendation } from "@/lib/scan/recommendation";
import { riskReward, type AssetType, type OpportunityStatus } from "@/lib/trading";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<OpportunityStatus, string> = {
  nouvelle: "bg-primary text-primary-foreground",
  suivie: "border border-gain text-gain",
  ignoree: "border border-input text-muted-foreground",
};

export function StatusTag({ status }: { status: OpportunityStatus }) {
  const { m } = useI18n();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-md px-2 py-1 text-xs font-semibold",
        STATUS_STYLES[status],
      )}
    >
      {m.status[status]}
    </span>
  );
}

export function HeldBadge() {
  const { m } = useI18n();
  return (
    <li className="inline-flex items-center gap-1.5 rounded-md border border-primary px-2 py-1 text-primary">
      <Wallet className="size-3.5" aria-hidden="true" />
      {m.opportunities.held}
    </li>
  );
}

export function RatingBadge({ value }: { value: number | null }) {
  const { m } = useI18n();
  return (
    <li
      className={cn(
        "inline-flex items-center rounded-md bg-secondary px-2 py-1",
        value === null && "text-muted-foreground",
      )}
    >
      {value === null ? (
        m.opportunities.ratingUnknown
      ) : (
        <>
          <span className="sr-only">{m.opportunities.rating} </span>
          <Stars value={value} />
        </>
      )}
    </li>
  );
}

export function CalculateButton({
  opportunity: o,
}: {
  opportunity: {
    id?: string;
    symbol: string;
    asset_type: AssetType;
    entry_price: number;
    stop_price: number;
    currency: string;
  };
}) {
  const { m } = useI18n();
  return (
    <Button asChild variant="outline">
      <Link
        to="/calculateur"
        search={{
          actif: o.symbol,
          ...(o.id ? { opportunite: o.id } : {}),
          type: o.asset_type,
          entree: o.entry_price,
          stop: o.stop_price,
          devise: o.currency,
        }}
        aria-label={m.opportunities.calculateFor(o.symbol)}
      >
        <Calculator /> {m.opportunities.calculate}
      </Link>
    </Button>
  );
}

export function OpportunityCard({
  opportunity: o,
  held,
  place = "list",
}: {
  opportunity: OpportunityView;
  /** The stock is already in the imported portfolio. */
  held: boolean;
  /** Under its own analysis, the card does not link to it; a copy of a past day has no button. */
  place?: "list" | "analysis" | "copy";
}) {
  const { m, lang } = useI18n();
  const { thesis, horizon } = opportunityText(o, lang);
  const queryClient = useQueryClient();
  const { mutate, isPending } = useMutation({
    mutationFn: (status: OpportunityStatus) => setOpportunityStatus({ id: o.id, status }),
    onSuccess: (_, status) => {
      queryClient.setQueryData(opportunitiesQuery.queryKey, (list) =>
        list?.map((item) => (item.id === o.id ? { ...item, status } : item)),
      );
      queryClient.setQueriesData<Recommendation | null>(
        { queryKey: ["recommendation"] },
        (shown) =>
          shown?.card.state === "signal"
            ? {
                ...shown,
                card: {
                  ...shown.card,
                  opportunities: shown.card.opportunities.map((item) =>
                    item.id === o.id ? { ...item, status } : item,
                  ),
                },
              }
            : shown,
      );
    },
    onError: () => toast.error(getMessages().opportunities.statusFailed),
  });
  const ignored = o.status === "ignoree";

  return (
    <article
      aria-label={`${o.symbol}, ${o.name}`}
      className="flex flex-col rounded-xl border bg-card p-4 md:p-5"
    >
      <div className={cn("flex flex-1 flex-col transition-opacity", ignored && "opacity-55")}>
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
          <h2 className="truncate text-lg leading-tight font-bold">{o.symbol}</h2>
          <div className="flex gap-1.5">
            <DirectionTag direction={o.direction} />
            <StatusTag status={o.status} />
          </div>
          <p className="col-span-2 truncate text-sm text-muted-foreground">
            {o.name}, {m.assetType[o.asset_type]}
          </p>
        </header>
        {(o.signal_type || o.close_reason || held || o.preselected) && (
          <ul className="mt-2.5 flex flex-wrap gap-1.5 text-xs font-medium">
            {held && <HeldBadge />}
            {o.preselected && (
              <li className="rounded-md border border-primary px-2 py-1 text-primary">
                {m.preselection.badge}
              </li>
            )}
            {o.signal_type && (
              <li className="rounded-md bg-secondary px-2 py-1">
                {m.opportunities.signal[o.signal_type]}
              </li>
            )}
            {o.signal_type && o.asset_type === "action" && (
              <RatingBadge value={o.fundamental_score} />
            )}
            {o.close_reason && o.closed_on ? (
              <li
                className={cn(
                  "rounded-md bg-secondary px-2 py-1",
                  o.close_reason === "objectif" && "text-gain",
                  o.close_reason === "stop" && "text-loss",
                )}
              >
                {m.opportunities.closed[o.close_reason](formatDate(o.closed_on))}
              </li>
            ) : (
              o.signal_type &&
              (o.earnings_soon || !o.next_earnings_on) && (
                <li
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md bg-secondary px-2 py-1",
                    o.earnings_soon ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  <CalendarClock className="size-3.5" aria-hidden="true" />
                  {o.earnings_soon && o.next_earnings_on
                    ? m.opportunities.earningsSoon(formatDate(o.next_earnings_on))
                    : m.opportunities.earningsUnknown}
                </li>
              )
            )}
          </ul>
        )}

        <p className="mt-3 mb-5 text-[0.8125rem] leading-relaxed md:text-sm">{thesis}</p>

        <div className="mt-auto">
          <PriceLadder levels={o} currency={o.currency} />
          <dl className="mt-4 grid grid-cols-[auto_1fr_auto] gap-2 border-t pt-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">{m.opportunities.rewardRisk}</dt>
              <dd className="font-semibold tabular-nums">{formatNumber(riskReward(o), 1)}</dd>
            </div>
            <div className="text-center">
              <dt className="text-xs text-muted-foreground">{m.opportunities.horizon}</dt>
              <dd className="font-medium">{horizon}</dd>
            </div>
            <div className="text-right">
              <dt className="text-xs text-muted-foreground">{m.opportunities.published}</dt>
              <dd className="font-medium">{formatDate(o.published_on)}</dd>
            </div>
          </dl>
        </div>
      </div>

      {place !== "copy" && (
        <>
          <div className="mt-4 flex gap-2">
            {o.status === "nouvelle" ? (
              <>
                <Button className="flex-1" disabled={isPending} onClick={() => mutate("suivie")}>
                  <Check /> {m.opportunities.follow}
                </Button>
                <Button
                  variant="outline"
                  className="flex-1"
                  disabled={isPending}
                  onClick={() => mutate("ignoree")}
                >
                  <EyeOff /> {m.opportunities.ignore}
                </Button>
              </>
            ) : (
              <Button
                variant="outline"
                className="flex-1"
                disabled={isPending}
                onClick={() => mutate("nouvelle")}
              >
                <RotateCcw /> {ignored ? m.opportunities.unignore : m.opportunities.unfollow}
              </Button>
            )}
          </div>
          <div className="mt-2 flex flex-col gap-2">
            {/* An example has made-up prices, and a closed signal is over. */}
            {o.direction === "achat" && o.signal_type && !o.closed_on && !ignored && (
              <OrderButton
                draft={{
                  symbol: finnhubSymbol(o.symbol, o.exchange),
                  name: o.name,
                  currency: o.currency,
                  direction: "achat",
                  opportunityId: o.id,
                  levels: { price: o.entry_price, stop: o.stop_price, target: o.target_price },
                  earningsOn: o.earnings_soon ? o.next_earnings_on : null,
                }}
              />
            )}
            <CalculateButton opportunity={o} />
            {place === "list" && (
              <ChartButton
                isExample={o.signal_type === null}
                stock={{
                  symbol: finnhubSymbol(o.symbol, o.exchange),
                  name: o.name,
                  type: o.asset_type,
                  currency: o.currency,
                }}
              />
            )}
            {o.asset_type === "action" && place === "list" && (
              <Button asChild variant="outline">
                <Link
                  to="/analyse/$symbol"
                  params={{ symbol: finnhubSymbol(o.symbol, o.exchange) }}
                  aria-label={`${m.opportunities.analyse}, ${o.symbol}`}
                >
                  <ChartNoAxesColumn /> {m.opportunities.analyse}
                </Link>
              </Button>
            )}
          </div>
        </>
      )}
    </article>
  );
}
