import { useSuspenseQueries } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";

import { Choice, NumberField } from "@/components/fields";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { settingsQuery, tradesQuery } from "@/lib/data";
import { formatMoney, formatNumber, formatPercent, toInput } from "@/lib/format";
import { pageMeta } from "@/lib/page-meta";
import { computeStats, DIRECTIONS, labelOf, parseDecimal, positionSize } from "@/lib/trading";

export const Route = createFileRoute("/_authenticated/calculateur")({
  validateSearch: z.object({
    actif: z.string().catch("").optional(),
    type: z.string().catch("").optional(),
    entree: z.number().catch(0).optional(),
    stop: z.number().catch(0).optional(),
  }),
  head: () =>
    pageMeta("Calculateur de risque", "Calculez la taille de position adaptée à votre risque."),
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

const UNITS: { value: "entieres" | "fractions"; label: string }[] = [
  { value: "entieres", label: "Action, ETF" },
  { value: "fractions", label: "Crypto" },
];

function CalculatorPage() {
  const [{ data: settings }, { data: trades }] = useSuspenseQueries({
    queries: [settingsQuery, tradesQuery],
  });
  const search = Route.useSearch();
  const currentCapital = Math.max(
    0,
    settings.capital + computeStats(trades, settings.capital).realized,
  );
  const [capital, setCapital] = useState(
    settings.capital > 0 ? toInput(Math.round(currentCapital * 100) / 100) : "",
  );
  const [risk, setRisk] = useState(toInput(settings.risk_percent));
  const [entry, setEntry] = useState(search.entree ? toInput(search.entree) : "");
  const [stop, setStop] = useState(search.stop ? toInput(search.stop) : "");
  const [units, setUnits] = useState<"entieres" | "fractions">(
    search.type === "crypto" ? "fractions" : "entieres",
  );

  const values = {
    capital: parseDecimal(capital),
    risk: parseDecimal(risk),
    entry: parseDecimal(entry),
    stop: parseDecimal(stop),
  };
  const invalid = (text: string, value: number | null) =>
    text.trim() && !value ? "Indiquez un nombre supérieur à 0." : undefined;
  const riskError =
    invalid(risk, values.risk) ??
    ((values.risk ?? 0) > 100 ? "Le risque ne peut pas dépasser 100 %." : undefined);
  const sameLevel = values.entry !== null && values.entry > 0 && values.entry === values.stop;

  const result = riskError
    ? null
    : positionSize({
        capital: values.capital ?? 0,
        riskPercent: values.risk ?? 0,
        entry: values.entry ?? 0,
        stop: values.stop ?? 0,
        wholeUnits: units === "entieres",
      });
  const money = (value: number) => formatMoney(value, settings.currency);

  return (
    <>
      <PageHeader
        title="Calculateur de risque"
        description={
          search.actif
            ? `Niveaux repris de l'opportunité ${search.actif}.`
            : "La taille à prendre pour ne jamais perdre plus que prévu."
        }
      />
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
        <form className="space-y-5" onSubmit={(e) => e.preventDefault()} noValidate>
          <div className="grid grid-cols-2 gap-4">
            <NumberField
              label="Capital"
              suffix={settings.currency}
              value={capital}
              onChange={setCapital}
              error={invalid(capital, values.capital)}
            />
            <NumberField
              label="Risque par trade"
              suffix="%"
              value={risk}
              onChange={setRisk}
              error={riskError}
            />
            <NumberField
              label="Prix d'entrée"
              value={entry}
              onChange={setEntry}
              error={invalid(entry, values.entry)}
            />
            <NumberField
              label="Stop"
              value={stop}
              onChange={setStop}
              error={sameLevel ? "Le stop doit différer de l'entrée." : invalid(stop, values.stop)}
            />
          </div>
          <Choice label="Type d'actif" options={UNITS} value={units} onChange={setUnits} />
          <p className="text-sm text-muted-foreground">
            Les prix et le capital doivent être dans la même devise. Actions et ETF sont arrondis à
            l'unité inférieure.
          </p>
        </form>

        <section
          aria-live="polite"
          aria-label="Taille de position"
          className="self-start rounded-xl border bg-card p-4 md:p-6"
        >
          <h2 className="text-sm font-medium text-muted-foreground">Taille de position</h2>
          {result ? (
            <>
              <p className="mt-1 text-5xl font-bold tracking-tight break-all text-primary tabular-nums">
                {formatNumber(result.size, 6)}
              </p>
              {result.size === 0 && (
                <p className="mt-3 text-sm text-loss">
                  Le risque autorisé ne couvre pas une seule unité. Rapprochez le stop ou renoncez à
                  ce trade.
                </p>
              )}
              {result.value > (values.capital ?? 0) && (
                <p className="mt-3 text-sm text-loss">
                  Cette position dépasse votre capital : elle demande un effet de levier.
                </p>
              )}
              <dl className="mt-5 divide-y border-t text-sm">
                <Row label="Sens">{labelOf(DIRECTIONS, result.direction)}</Row>
                <Row label="Risque maximal autorisé">{money(result.maxRisk)}</Row>
                <Row label="Perte si le stop est touché">
                  <span className="text-loss">{money(result.actualRisk)}</span>
                </Row>
                <Row label="Valeur de la position">{money(result.value)}</Row>
                <Row label="Part du capital">
                  {formatPercent((result.value / (values.capital ?? 1)) * 100)}
                </Row>
              </dl>
            </>
          ) : (
            <p className="mt-2">
              Remplissez le capital, le risque, l'entrée et le stop pour obtenir la taille.
            </p>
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
      <dd className="text-right font-mono font-semibold tabular-nums">{children}</dd>
    </div>
  );
}
