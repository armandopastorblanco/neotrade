import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, BellRing, Check, CircleHelp, Minus, Plus, TriangleAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import {
  CalculateButton,
  HeldBadge,
  OpportunityCard,
  RatingBadge,
} from "@/components/opportunity-card";
import { PriceLadder } from "@/components/price-ladder";
import { Button } from "@/components/ui/button";
import {
  isAdminQuery,
  saveUniverseStock,
  setSignalAlert,
  signalAlertsQuery,
  universeQuery,
} from "@/lib/data";
import { formatNumber, formatPercent, formatPrice } from "@/lib/format";
import { fillLei } from "@/lib/fundamentals.functions";
import { getLocale, getMessages, useI18n } from "@/lib/i18n";
import { BENCHMARKS } from "@/lib/scan/exchanges";
import type {
  CheckState,
  Checks,
  Listing,
  Recommendation,
  RecommendationCard,
} from "@/lib/scan/recommendation";
import { riskReward } from "@/lib/trading";
import { tradingViewSymbol } from "@/lib/tradingview";
import { cn } from "@/lib/utils";

/** A day inside a sentence, where "Today" and abbreviations read badly. */
const longDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(getLocale(), {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

export const recommendationKey = (symbol: string) => ["recommendation", symbol] as const;

/** Today's card, with the buttons that act on the stock. */
export function CurrentRecommendation({
  symbol,
  recommendation: { card, listing, scanned, awaited },
  onRetry,
}: {
  symbol: string;
  recommendation: Recommendation;
  onRetry: () => void;
}) {
  const { m } = useI18n();
  const addToScan = listing && !scanned && <AddToScan symbol={symbol} listing={listing} />;
  if (card.state === "signal")
    return (
      <div className="space-y-4">
        {card.opportunities.map((o) => (
          <OpportunityCard key={o.id} opportunity={o} held={card.held} place="analysis" />
        ))}
        {addToScan}
      </div>
    );
  return (
    <CardState card={card}>
      <div className="mt-4 flex flex-col gap-2">
        {card.state === "none" && card.levels && (
          <CalculateButton opportunity={{ ...card, ...card.levels, asset_type: "action" }} />
        )}
        {card.state === "unavailable" && card.reason !== "market" && (
          <Button variant="outline" onClick={onRetry}>
            {m.common.retry}
          </Button>
        )}
        {listing && card.state === "none" && (
          <AlertButton symbol={symbol} listing={listing} awaited={awaited} />
        )}
        {addToScan}
      </div>
    </CardState>
  );
}

/** The card as it was on the day of a past analysis. Nothing can be done from it. */
export function PastRecommendation({ card }: { card: RecommendationCard | null }) {
  const { m } = useI18n();
  if (!card) return <p className="text-sm text-muted-foreground">{m.recommendation.noCopy}</p>;
  if (card.state !== "signal") return <CardState card={card} />;
  return (
    <div className="space-y-4">
      {card.opportunities.map((o) => (
        <OpportunityCard key={o.id} opportunity={o} held={card.held} place="copy" />
      ))}
    </div>
  );
}

function CardState({
  card,
  children,
}: {
  card: Exclude<RecommendationCard, { state: "signal" }>;
  children?: ReactNode;
}) {
  const { m } = useI18n();
  const t = m.recommendation;
  if (card.state === "unavailable")
    return (
      <article className="rounded-xl border bg-card p-4 md:p-5">
        <h3 className="text-lg leading-tight font-bold">{t.unavailable}</h3>
        {card.held && (
          <ul className="mt-2.5 flex text-xs font-medium">
            <HeldBadge />
          </ul>
        )}
        <p className="mt-3 text-sm leading-relaxed">
          {card.reason === "history"
            ? t.history(card.days ?? 0, card.needed ?? 0)
            : card.reason === "stale"
              ? t.stale(card.lastOn ? longDay(card.lastOn) : "")
              : t.problems[card.reason]}
        </p>
        {children}
      </article>
    );

  const { levels } = card;
  return (
    <article
      aria-label={`${card.symbol}, ${t.none}`}
      className="rounded-xl border bg-card p-4 md:p-5"
    >
      <h3 className="text-lg leading-tight font-bold">{t.none}</h3>
      <p className="mt-1 truncate text-sm text-muted-foreground">
        {card.symbol}, {card.name}
      </p>
      <ul className="mt-2.5 flex flex-wrap gap-1.5 text-xs font-medium">
        {card.held && <HeldBadge />}
        <RatingBadge value={card.rating} />
      </ul>
      {card.blocked && (
        <p className="mt-3 flex items-start gap-2 text-sm font-medium">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          {t.blocked[card.blocked]}
        </p>
      )}
      <CheckList checks={card.checks} currency={card.currency} />
      {levels && (
        <section aria-label={t.levels} className="mt-5">
          <h4 className="mb-1 text-sm font-semibold">{t.levels}</h4>
          <p className="mb-4 text-sm text-muted-foreground">
            {t.levelsHint(longDay(card.closeOn))}
          </p>
          <PriceLadder levels={levels} currency={card.currency} />
          <dl className="mt-4 flex items-baseline gap-2 border-t pt-3 text-sm">
            <dt className="text-muted-foreground">{m.opportunities.rewardRisk}</dt>
            <dd className="font-semibold tabular-nums">{formatNumber(riskReward(levels), 1)}</dd>
          </dl>
        </section>
      )}
      {children}
    </article>
  );
}

const STATES: Record<CheckState, { icon: typeof Check; tone: string }> = {
  ok: { icon: Check, tone: "text-gain" },
  no: { icon: X, tone: "text-loss" },
  off: { icon: Minus, tone: "text-muted-foreground" },
  unknown: { icon: CircleHelp, tone: "text-muted-foreground" },
};

/** Every rule of the scan, with its state and what it saw. */
function CheckList({ checks, currency }: { checks: Checks; currency: string }) {
  const { m } = useI18n();
  const t = m.recommendation;
  const { index, trend, pullback, breakout, earnings } = checks;
  const price = (value: number) => formatPrice(value, currency);
  // The scan follows each index through a fund, whose price differs from the index.
  const fund = BENCHMARKS[index.name];
  const indexName = fund ? `${index.name} (${fund.symbol})` : index.name;
  const values = {
    index:
      index.close === null || index.average === null
        ? t.values.indexUnknown(indexName)
        : t.values.index(
            indexName,
            formatPrice(index.close, fund?.currency),
            formatPrice(index.average, fund?.currency),
            index.days,
          ),
    trend: t.values.trend(
      price(trend.close),
      price(trend.short),
      trend.shortDays,
      price(trend.long),
      trend.longDays,
    ),
    pullback: t.values.pullback({
      gap: formatPercent(pullback.gap, true),
      percent: formatPercent(pullback.percent, true),
      days: pullback.days,
      shortDays: pullback.shortDays,
      close: price(pullback.close),
      high: price(pullback.previousDayHigh),
    }),
    breakout: t.values.breakout({
      close: price(breakout.close),
      high: price(breakout.high),
      days: breakout.days,
      volume: formatNumber(breakout.volume, 2),
      threshold: formatNumber(breakout.threshold, 2),
    }),
    earnings: earnings.on
      ? t.values.earnings(longDay(earnings.on), earnings.days)
      : t.values.earningsUnknown,
  };
  return (
    <ul aria-label={t.rulesLabel} className="mt-4 divide-y border-y">
      {(["index", "trend", "pullback", "breakout", "earnings"] as const).map((rule) => {
        const { state } = checks[rule];
        const isWarning = rule === "earnings" && state === "no";
        const { icon: Icon, tone } = isWarning
          ? { icon: TriangleAlert, tone: "text-primary" }
          : STATES[state];
        return (
          <li key={rule} className="py-3 text-sm">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
              <h4 className="font-semibold">{t.rules[rule]}</h4>
              <span className={cn("inline-flex items-center gap-1.5 font-medium", tone)}>
                <Icon className="size-4 self-center" aria-hidden="true" />
                {(rule === "earnings" ? t.earningsStates : t.states)[state]}
              </span>
            </div>
            <p className="mt-0.5 leading-relaxed text-muted-foreground">{values[rule]}</p>
          </li>
        );
      })}
    </ul>
  );
}

/** Updates the card on screen without computing it again. */
function useCardUpdate(symbol: string) {
  const queryClient = useQueryClient();
  return (change: Partial<Recommendation>) =>
    queryClient.setQueryData<Recommendation | null>(
      recommendationKey(symbol),
      (shown) => shown && { ...shown, ...change },
    );
}

function AlertButton({
  symbol,
  listing,
  awaited,
}: {
  symbol: string;
  listing: Listing;
  awaited: boolean;
}) {
  const { m } = useI18n();
  const queryClient = useQueryClient();
  const update = useCardUpdate(symbol);
  const save = useMutation({
    mutationFn: setSignalAlert,
    onSuccess: async (_, { on }) => {
      update({ awaited: on });
      const texts = getMessages().recommendation;
      toast.success(on ? texts.alertOn(listing.symbol) : texts.alertOff(listing.symbol));
      await queryClient.invalidateQueries({ queryKey: signalAlertsQuery.queryKey });
    },
    onError: () => toast.error(getMessages().recommendation.alertFailed),
  });
  return (
    <>
      <Button
        variant={awaited ? "outline" : "default"}
        aria-pressed={awaited}
        disabled={save.isPending}
        onClick={() => save.mutate({ listing, on: !awaited })}
      >
        {awaited ? <BellRing /> : <Bell />}
        {awaited ? m.recommendation.stopAlert : m.recommendation.alert}
      </Button>
      {awaited && <p className="text-sm text-muted-foreground">{m.recommendation.alertHint}</p>}
    </>
  );
}

function AddToScan({ symbol, listing }: { symbol: string; listing: Listing }) {
  const { m } = useI18n();
  const { data: isAdmin } = useSuspenseQuery(isAdminQuery);
  const queryClient = useQueryClient();
  const update = useCardUpdate(symbol);
  const findLei = useServerFn(fillLei);
  const add = useMutation({
    mutationFn: () =>
      saveUniverseStock({
        id: null,
        values: {
          ...listing,
          asset_type: "action",
          lei: null,
          symbole_tradingview: tradingViewSymbol(listing.symbol, listing.exchange),
        },
      }),
    onSuccess: async (id) => {
      update({ scanned: true });
      toast.success(getMessages().universe.saved(listing.symbol));
      const refresh = () => queryClient.invalidateQueries({ queryKey: universeQuery.queryKey });
      await refresh();
      if (listing.currency === "USD") return;
      try {
        if ((await findLei({ data: { id } })).found) await refresh();
      } catch (error) {
        console.error(error); // The next analysis of this stock looks again.
      }
    },
    onError: () => toast.error(getMessages().universe.failed),
  });
  if (!isAdmin)
    return <p className="text-sm text-muted-foreground">{m.recommendation.notScanned}</p>;
  return (
    <Button
      variant="outline"
      className="w-full"
      disabled={add.isPending}
      onClick={() => add.mutate()}
    >
      <Plus /> {m.recommendation.addToScan}
    </Button>
  );
}
