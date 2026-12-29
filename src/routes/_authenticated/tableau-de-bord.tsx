import { useSuspenseQueries } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Flame, ShieldAlert, ShieldOff, Target } from "lucide-react";
import type { ReactNode } from "react";

import { DirectionTag } from "@/components/direction-tag";
import { EquityCurve } from "@/components/equity-curve";
import { PageHeader } from "@/components/page-header";
import { PriceLadder } from "@/components/price-ladder";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { Button } from "@/components/ui/button";
import {
  opportunitiesQuery,
  opportunityText,
  settingsQuery,
  tradesQuery,
  watchlistQuery,
  type Opportunity,
} from "@/lib/data";
import { formatDate, formatMoney, formatNumber, formatPercent, todayISO } from "@/lib/format";
import { getLocale, useI18n, type Lang, type Messages } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { computeAlerts, computeStats, openRisk, riskReward, type Alert } from "@/lib/trading";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () => pageMeta("dashboard"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(opportunitiesQuery),
      queryClient.ensureQueryData(watchlistQuery),
      queryClient.ensureQueryData(tradesQuery),
      queryClient.ensureQueryData(settingsQuery),
    ]),
  component: DashboardPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const ALERT_ICONS: Record<Alert["kind"], typeof Target> = {
  opportunite: Target,
  stop: ShieldOff,
  risque: ShieldAlert,
  serie: Flame,
};

function DashboardPage() {
  const { m, lang } = useI18n();
  const [{ data: opportunities }, { data: watchlist }, { data: trades }, { data: settings }] =
    useSuspenseQueries({
      queries: [opportunitiesQuery, watchlistQuery, tradesQuery, settingsQuery],
    });

  const stats = computeStats(trades, settings.capital);
  const capital = settings.capital + stats.realized;
  const open = trades.filter((t) => t.exit_price === null);
  const exposure = open.reduce((sum, t) => sum + t.entry_price * t.size, 0);
  const risk = open.reduce((sum, t) => sum + (openRisk(t) ?? 0), 0);
  const withoutStop = open.filter((t) => openRisk(t) === null).length;
  const money = (value: number, signed = false) => formatMoney(value, settings.currency, signed);

  const alerts = computeAlerts({
    opportunities,
    watchlist,
    trades,
    capital,
    riskPercent: settings.risk_percent,
  }).slice(0, 5);

  const active = opportunities.filter((o) => o.status !== "ignoree");
  const today = active.filter((o) => o.published_on === todayISO());
  const shown = (today.length > 0 ? today : active).slice(0, 4);

  const dateLabel = new Date().toLocaleDateString(getLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <>
      <PageHeader
        title={m.nav.dashboard}
        description={dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1)}
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-10">
        <section
          aria-labelledby="portefeuille"
          className="rounded-xl border bg-card p-4 md:p-6 lg:col-span-2"
        >
          <h2 id="portefeuille" className="text-sm font-medium text-muted-foreground">
            {m.dashboard.capital}
          </h2>
          {settings.capital > 0 ? (
            <div className="grid gap-5 lg:grid-cols-2 lg:items-end lg:gap-10">
              <div>
                <p className="mt-1 text-4xl font-bold tracking-tight tabular-nums md:text-5xl">
                  {money(capital)}
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  <span
                    className={`font-semibold tabular-nums ${
                      stats.realized < 0 ? "text-loss" : stats.realized > 0 ? "text-gain" : ""
                    }`}
                  >
                    {money(stats.realized, true)} (
                    {formatPercent((stats.realized / settings.capital) * 100, true)})
                  </span>{" "}
                  {m.dashboard.onClosed}
                </p>
              </div>
              {stats.closedCount > 0 ? (
                <EquityCurve points={stats.equity} />
              ) : (
                <p className="text-sm text-muted-foreground">{m.dashboard.curveLater}</p>
              )}
            </div>
          ) : (
            <div className="mt-2">
              <p className="max-w-prose">{m.dashboard.noCapital}</p>
              <Button asChild className="mt-4">
                <Link to="/reglages">{m.dashboard.setCapital}</Link>
              </Button>
            </div>
          )}
          <dl className="mt-6 grid grid-cols-3 gap-3 border-t pt-4">
            <Figure label={m.dashboard.openPositions}>{open.length}</Figure>
            <Figure label={m.dashboard.invested}>{money(exposure)}</Figure>
            <Figure label={m.dashboard.openRisk}>
              {(withoutStop < open.length || open.length === 0) && <>{money(risk)} </>}
              {withoutStop > 0 && (
                <span className="text-xs text-loss">{m.dashboard.withoutStop(withoutStop)}</span>
              )}
            </Figure>
          </dl>
        </section>

        <section aria-labelledby="opportunites-jour">
          <SectionTitle id="opportunites-jour" to="/opportunites" linkLabel={m.dashboard.all}>
            {m.dashboard.todayOpportunities}
          </SectionTitle>
          {today.length === 0 && shown.length > 0 && (
            <p className="mb-3 text-sm text-muted-foreground">{m.dashboard.nothingToday}</p>
          )}
          {shown.length > 0 ? (
            <ul className="space-y-3">
              {shown.map((o) => (
                <li key={o.id}>
                  <OpportunityRow opportunity={o} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{m.dashboard.noOpportunity}</p>
          )}
        </section>

        <section aria-labelledby="alertes">
          <SectionTitle id="alertes">{m.dashboard.alerts}</SectionTitle>
          {alerts.length > 0 ? (
            <ul className="divide-y border-y">
              {alerts.map((alert) => {
                const Icon = ALERT_ICONS[alert.kind];
                const text = alertText(alert, opportunities, m, lang);
                return (
                  <li key={alert.id}>
                    <Link
                      to={alert.kind === "opportunite" ? "/opportunites" : "/journal"}
                      {...(alert.kind === "opportunite" && {
                        search: { marche: marketOf(opportunities, alert.opportunityId) },
                      })}
                      className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3 py-3.5"
                    >
                      <Icon
                        className={`mt-0.5 size-5 ${alert.kind === "opportunite" ? "text-primary" : "text-loss"}`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block font-medium">{text.title}</span>
                        <span className="block text-sm text-muted-foreground">{text.detail}</span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatDate(alert.date)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{m.dashboard.noAlert}</p>
          )}
        </section>
      </div>
    </>
  );
}

function alertText(
  alert: Alert,
  opportunities: Opportunity[],
  m: Messages,
  lang: Lang,
): { title: string; detail: string } {
  switch (alert.kind) {
    case "opportunite": {
      const match = opportunities.find((o) => o.id === alert.opportunityId);
      return {
        title: m.alerts.opportunity(alert.symbol),
        detail: match
          ? m.alerts.opportunityDetail(match.direction, opportunityText(match, lang).horizon)
          : "",
      };
    }
    case "stop":
      return { title: m.alerts.noStop(alert.symbol), detail: m.alerts.noStopDetail };
    case "risque":
      return {
        title: m.alerts.risk(alert.symbol, formatPercent(alert.share)),
        detail: m.alerts.riskDetail(formatPercent(alert.limit)),
      };
    case "serie":
      return { title: m.alerts.streak(alert.count), detail: m.alerts.streakDetail };
  }
}

function marketOf(opportunities: Opportunity[], opportunityId: string): string {
  const match = opportunities.find((o) => o.id === opportunityId);
  return match?.asset_type === "crypto" ? "crypto" : "bourse";
}

function SectionTitle({
  id,
  children,
  to,
  linkLabel,
}: {
  id: string;
  children: ReactNode;
  to?: "/opportunites";
  linkLabel?: string;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-4">
      <h2 id={id} className="text-lg font-semibold">
        {children}
      </h2>
      {to && (
        <Link
          to={to}
          className="-my-2 inline-flex shrink-0 items-center gap-1 py-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {linkLabel}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col justify-between">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm font-semibold tabular-nums md:text-lg">{children}</dd>
    </div>
  );
}

function OpportunityRow({ opportunity: o }: { opportunity: Opportunity }) {
  const { m } = useI18n();
  return (
    <Link
      to="/opportunites"
      search={{ marche: o.asset_type === "crypto" ? "crypto" : "bourse" }}
      className="block rounded-xl border bg-card p-4 transition-colors hover:border-input"
    >
      <span className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <span className="min-w-0">
          <span className="block truncate font-bold">{o.symbol}</span>
          <span className="block truncate text-sm text-muted-foreground">{o.name}</span>
        </span>
        <span className="flex items-center gap-3">
          <span className="text-right">
            <span className="block font-semibold tabular-nums">
              {formatNumber(riskReward(o), 1)}
            </span>
            <span className="block text-xs text-muted-foreground">{m.dashboard.rewardRisk}</span>
          </span>
          <DirectionTag direction={o.direction} />
        </span>
      </span>
      <PriceLadder levels={o} currency={o.currency} compact />
    </Link>
  );
}
