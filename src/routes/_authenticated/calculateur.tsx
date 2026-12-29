import { useSuspenseQueries } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";

import { Choice, NumberField } from "@/components/fields";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { settingsQuery, tradesQuery } from "@/lib/data";
import { useNumberText } from "@/hooks/use-number-text";
import { formatMoney, formatNumber, formatPercent } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { computeStats, parseDecimal, positionSize } from "@/lib/trading";

export const Route = createFileRoute("/_authenticated/calculateur")({
  validateSearch: z.object({
    actif: z.string().catch("").optional(),
    type: z.string().catch("").optional(),
    entree: z.number().catch(0).optional(),
    stop: z.number().catch(0).optional(),
  }),
  head: () => pageMeta("calculator"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(settingsQuery),
      queryClient.ensureQueryData(tradesQuery),
    ]),
  component: CalculatorPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const UNITS = ["whole", "fractional"] as const;

function CalculatorPage() {
  const { m, lang } = useI18n();
  const [{ data: settings }, { data: trades }] = useSuspenseQueries({
    queries: [settingsQuery, tradesQuery],
  });
  const search = Route.useSearch();
  const currentCapital = Math.max(
    0,
    settings.capital + computeStats(trades, settings.capital).realized,
  );
  const [capital, setCapital] = useNumberText(
    settings.capital > 0 ? Math.round(currentCapital * 100) / 100 : null,
  );
  const [risk, setRisk] = useNumberText(settings.risk_percent);
  const [entry, setEntry] = useNumberText(search.entree || null);
  const [stop, setStop] = useNumberText(search.stop || null);
  const [units, setUnits] = useState<(typeof UNITS)[number]>(
    search.type === "crypto" ? "fractional" : "whole",
  );

  const values = {
    capital: parseDecimal(capital, lang),
    risk: parseDecimal(risk, lang),
    entry: parseDecimal(entry, lang),
    stop: parseDecimal(stop, lang),
  };
  const invalid = (text: string, value: number | null) =>
    text.trim() && !value ? m.common.positiveNumber : undefined;
  const riskError =
    invalid(risk, values.risk) ?? ((values.risk ?? 0) > 100 ? m.calculator.riskTooHigh : undefined);
  const sameLevel = values.entry !== null && values.entry > 0 && values.entry === values.stop;

  const result = riskError
    ? null
    : positionSize({
        capital: values.capital ?? 0,
        riskPercent: values.risk ?? 0,
        entry: values.entry ?? 0,
        stop: values.stop ?? 0,
        wholeUnits: units === "whole",
      });
  const money = (value: number) => formatMoney(value, settings.currency);

  return (
    <>
      <PageHeader
        title={m.meta.calculator.title}
        description={
          search.actif ? m.calculator.fromOpportunity(search.actif) : m.calculator.description
        }
      />
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
        <form className="space-y-5" onSubmit={(e) => e.preventDefault()} noValidate>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              label={m.calculator.capital}
              suffix={settings.currency}
              value={capital}
              onChange={setCapital}
              error={invalid(capital, values.capital)}
            />
            <NumberField
              label={m.calculator.risk}
              suffix="%"
              value={risk}
              onChange={setRisk}
              error={riskError}
            />
            <NumberField
              label={m.calculator.entry}
              value={entry}
              onChange={setEntry}
              error={invalid(entry, values.entry)}
            />
            <NumberField
              label={m.calculator.stop}
              value={stop}
              onChange={setStop}
              error={sameLevel ? m.calculator.sameLevel : invalid(stop, values.stop)}
            />
          </div>
          <Choice
            label={m.calculator.assetType}
            options={[...UNITS]}
            labels={m.calculator}
            value={units}
            onChange={setUnits}
          />
          <p className="text-sm text-muted-foreground">{m.calculator.note}</p>
        </form>

        <section
          aria-live="polite"
          aria-label={m.calculator.size}
          className="self-start rounded-xl border bg-card p-4 md:p-6"
        >
          <h2 className="text-sm font-medium text-muted-foreground">{m.calculator.size}</h2>
          {result ? (
            <>
              <p className="mt-1 text-5xl font-bold tracking-tight break-all text-primary tabular-nums">
                {formatNumber(result.size, 6)}
              </p>
              {result.size === 0 && (
                <p className="mt-3 text-sm text-loss">{m.calculator.tooSmall}</p>
              )}
              {result.value > (values.capital ?? 0) && (
                <p className="mt-3 text-sm text-loss">{m.calculator.leverage}</p>
              )}
              <dl className="mt-5 divide-y border-t text-sm">
                <Row label={m.calculator.direction}>{m.direction[result.direction]}</Row>
                <Row label={m.calculator.maxRisk}>{money(result.maxRisk)}</Row>
                <Row label={m.calculator.loss}>
                  <span className="text-loss">{money(result.actualRisk)}</span>
                </Row>
                <Row label={m.calculator.value}>{money(result.value)}</Row>
                <Row label={m.calculator.share}>
                  {formatPercent((result.value / (values.capital ?? 1)) * 100)}
                </Row>
              </dl>
            </>
          ) : (
            <p className="mt-2">{m.calculator.empty}</p>
          )}
        </section>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-semibold tabular-nums">{children}</dd>
    </div>
  );
}
