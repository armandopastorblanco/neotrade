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
  settingsQuery,
  tradesQuery,
  watchlistQuery,
  type Opportunity,
} from "@/lib/data";
import { formatDate, formatMoney, formatNumber, formatPercent, todayISO } from "@/lib/format";
import { pageMeta } from "@/lib/page-meta";
import { computeAlerts, computeStats, openRisk, riskReward, type Alert } from "@/lib/trading";

export const Route = createFileRoute("/_authenticated/tableau-de-bord")({
  head: () =>
    pageMeta("Tableau de bord", "Résumé du portefeuille, opportunités du jour et alertes."),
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
  const [{ data: opportunities }, { data: watchlist }, { data: trades }, { data: settings }] =
    useSuspenseQueries({
      queries: [opportunitiesQuery, watchlistQuery, tradesQuery, settingsQuery],
    });

  const stats = computeStats(trades, settings.capital);
  const capital = settings.capital + stats.realized;
  const open = trades.filter((t) => t.exit_price === null);
  const exposure = open.reduce((sum, t) => sum + t.entry_price * t.size, 0);
  const risk = open.reduce((sum, t) => sum + (openRisk(t) ?? 0), 0);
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

  const dateLabel = new Date().toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <>
      <PageHeader
        title="Tableau de bord"
        description={dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1)}
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-10">
        <section
          aria-labelledby="portefeuille"
          className="rounded-xl border bg-card p-4 md:p-6 lg:col-span-2"
        >
          <h2 id="portefeuille" className="text-sm font-medium text-muted-foreground">
            Capital actuel
          </h2>
          {settings.capital > 0 ? (
            <div className="grid gap-5 lg:grid-cols-2 lg:items-end lg:gap-10">
              <div>
                <p className="mt-1 text-4xl font-bold tracking-tight tabular-nums md:text-5xl">
                  {money(capital)}
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      stats.realized < 0 ? "text-loss" : stats.realized > 0 ? "text-gain" : ""
                    }`}
                  >
                    {money(stats.realized, true)} (
                    {formatPercent((stats.realized / settings.capital) * 100, true)})
                  </span>{" "}
                  sur les trades clôturés
                </p>
              </div>
              {stats.closedCount > 0 ? (
                <EquityCurve points={stats.equity} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  La courbe de votre capital s'affichera après votre premier trade clôturé.
                </p>
              )}
            </div>
          ) : (
            <div className="mt-2">
              <p className="max-w-prose">
                Indiquez votre capital de départ pour suivre votre performance et votre risque.
              </p>
              <Button asChild className="mt-4">
                <Link to="/reglages">Renseigner mon capital</Link>
              </Button>
            </div>
          )}
          <dl className="mt-6 grid grid-cols-3 gap-3 border-t pt-4">
            <Figure label="Positions ouvertes">{open.length}</Figure>
            <Figure label="Montant investi">{money(exposure)}</Figure>
            <Figure label="Risque ouvert">{money(risk)}</Figure>
          </dl>
        </section>

        <section aria-labelledby="opportunites-jour">
          <SectionTitle id="opportunites-jour" to="/opportunites" linkLabel="Toutes">
            Opportunités du jour
          </SectionTitle>
          {today.length === 0 && shown.length > 0 && (
            <p className="mb-3 text-sm text-muted-foreground">
              Rien de nouveau aujourd'hui. Voici les plus récentes.
            </p>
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
            <p className="text-sm text-muted-foreground">Aucune opportunité à afficher.</p>
          )}
        </section>

        <section aria-labelledby="alertes">
          <SectionTitle id="alertes">Alertes récentes</SectionTitle>
          {alerts.length > 0 ? (
            <ul className="divide-y border-y">
              {alerts.map((alert) => {
                const Icon = ALERT_ICONS[alert.kind];
                return (
                  <li key={alert.id}>
                    <Link
                      to={alert.kind === "opportunite" ? "/opportunites" : "/journal"}
                      {...(alert.kind === "opportunite" && {
                        search: { marche: marketOf(opportunities, alert) },
                      })}
                      className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3 py-3.5"
                    >
                      <Icon
                        className={`mt-0.5 size-5 ${alert.kind === "opportunite" ? "text-primary" : "text-loss"}`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block font-medium">{alert.title}</span>
                        <span className="block text-sm text-muted-foreground">{alert.detail}</span>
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
            <p className="text-sm text-muted-foreground">
              Aucune alerte. Vous verrez ici les opportunités sur vos actifs suivis, les positions
              sans stop et les trades trop risqués.
            </p>
          )}
        </section>
      </div>
    </>
  );
}

function marketOf(opportunities: Opportunity[], alert: Alert): string {
  const match = opportunities.find((o) => alert.id === `opportunite-${o.id}`);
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
          className="-my-2 inline-flex items-center gap-1 py-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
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
      <dd className="mt-1 font-mono text-sm font-semibold tabular-nums md:text-lg">{children}</dd>
    </div>
  );
}

function OpportunityRow({ opportunity: o }: { opportunity: Opportunity }) {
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
            <span className="block font-mono font-semibold tabular-nums">
              {formatNumber(riskReward(o), 1)}
            </span>
            <span className="block text-xs text-muted-foreground">gain/risque</span>
          </span>
          <DirectionTag direction={o.direction} />
        </span>
      </span>
      <PriceLadder levels={o} compact />
    </Link>
  );
}
