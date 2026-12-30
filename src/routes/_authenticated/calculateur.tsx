import { useSuspenseQueries, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";

import { Choice, NumberField } from "@/components/fields";
import { OrderButton } from "@/components/orders/order-button";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  exchangeRateQuery,
  holdingsQuery,
  limitHoldings,
  opportunitiesQuery,
  sectorsQuery,
  settingsQuery,
  tradesQuery,
  universeQuery,
} from "@/lib/data";
import { useNumberText } from "@/hooks/use-number-text";
import { finnhubSymbol } from "@/lib/finnhub-symbol";
import { formatMoney, formatNumber, formatPercent } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { capitalOf, CURRENCIES, parseDecimal, positionSize, sectorShares } from "@/lib/trading";

export const Route = createFileRoute("/_authenticated/calculateur")({
  validateSearch: z.object({
    actif: z.string().catch("").optional(),
    opportunite: z.string().catch("").optional(),
    type: z.string().catch("").optional(),
    entree: z.number().catch(0).optional(),
    stop: z.number().catch(0).optional(),
    devise: z.string().catch("").optional(),
  }),
  loaderDeps: ({ search }) => ({ devise: search.devise }),
  head: () => pageMeta("calculator"),
  loader: async ({ context: { queryClient }, deps: { devise } }) => {
    const [settings] = await Promise.all([
      queryClient.ensureQueryData(settingsQuery),
      queryClient.ensureQueryData(tradesQuery),
      queryClient.ensureQueryData(sectorsQuery),
      queryClient.ensureQueryData(holdingsQuery),
      queryClient.ensureQueryData(opportunitiesQuery),
      queryClient.ensureQueryData(universeQuery),
    ]);
    const prices = priceCurrency(devise, settings.currency);
    await queryClient.ensureQueryData(exchangeRateQuery(settings.currency, prices));
  },
  component: CalculatorPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

/** The opportunity's currency when it names a known one, else the capital's. */
const priceCurrency = (asked: string | undefined, capital: string) =>
  CURRENCIES.find((c) => c === asked) ?? capital;

const UNITS = ["whole", "fractional"] as const;

function CalculatorPage() {
  const { m, lang } = useI18n();
  const [
    { data: settings },
    { data: trades },
    { data: sectors },
    { data: held },
    { data: opportunities },
    { data: universe },
  ] = useSuspenseQueries({
    queries: [
      settingsQuery,
      tradesQuery,
      sectorsQuery,
      holdingsQuery,
      opportunitiesQuery,
      universeQuery,
    ],
  });
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const prices = priceCurrency(search.devise, settings.currency);
  const foreign = prices !== settings.currency;
  const { data: dailyRate } = useSuspenseQuery(exchangeRateQuery(settings.currency, prices));
  const [capital, setCapital] = useNumberText(settings.calculator_capital);
  const [risk, setRisk] = useNumberText(settings.risk_percent);
  const [entry, setEntry] = useNumberText(search.entree || null);
  const [stop, setStop] = useNumberText(search.stop || null);
  const [rate, setRate] = useNumberText(dailyRate);
  const [units, setUnits] = useState<(typeof UNITS)[number]>(
    search.type === "crypto" ? "fractional" : "whole",
  );

  const values = {
    capital: parseDecimal(capital, lang),
    risk: parseDecimal(risk, lang),
    entry: parseDecimal(entry, lang),
    stop: parseDecimal(stop, lang),
    rate: foreign ? parseDecimal(rate, lang) : 1,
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
        rate: values.rate ?? 0,
      });
  const money = (value: number) => formatMoney(value, settings.currency);

  // The amount typed here sizes one trade; the sector limit is about everything the person owns.
  const owned = capitalOf(trades, settings.capital, held.totalEur !== null).now;
  const totalCapital = settings.capital > 0 && owned > 0 ? owned : (values.capital ?? 0);
  const holdings = limitHoldings(held, trades, sectors, totalCapital);
  const openCount = holdings.length;
  const sector = search.actif ? sectors[search.actif] : undefined;
  const sectorShare =
    sector && result && totalCapital > 0
      ? (result.value / totalCapital) * 100 + (sectorShares(holdings).get(sector) ?? 0)
      : 0;
  const opportunity = opportunities.find(
    (o) => o.id === search.opportunite && o.signal_type && !o.closed_on,
  );
  const listed = universe.find(
    (stock) => stock.symbol === search.actif && stock.currency === prices,
  );
  const orderStock = opportunity
    ? {
        symbol: finnhubSymbol(opportunity.symbol, opportunity.exchange),
        name: opportunity.name,
        currency: opportunity.currency,
      }
    : !search.opportunite && listed
      ? {
          symbol: finnhubSymbol(listed.symbol, listed.exchange),
          name: listed.name,
          currency: listed.currency,
        }
      : null;
  const stocks = universe.filter((stock) => stock.asset_type !== "crypto");

  function chooseStock(symbol: string) {
    const stock = stocks.find((row) => row.symbol === symbol);
    if (!stock) return;
    setUnits(stock.asset_type === "crypto" ? "fractional" : "whole");
    void navigate({
      to: ".",
      search: (prev) => ({
        ...prev,
        actif: stock.symbol,
        opportunite: undefined,
        type: stock.asset_type,
        devise: stock.currency,
      }),
    });
  }

  return (
    <>
      <PageHeader
        title={m.meta.calculator.title}
        description={
          search.opportunite
            ? m.calculator.fromOpportunity(search.actif ?? "")
            : m.calculator.description
        }
      />
      <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
        <form className="space-y-5" onSubmit={(e) => e.preventDefault()} noValidate>
          <div className="space-y-2">
            <Label htmlFor="calculator-asset">{m.calculator.orderAsset}</Label>
            <Select value={search.actif ?? ""} onValueChange={chooseStock}>
              <SelectTrigger id="calculator-asset">
                <SelectValue placeholder={m.calculator.chooseAsset} />
              </SelectTrigger>
              <SelectContent>
                {stocks.map((stock) => (
                  <SelectItem key={stock.id} value={stock.symbol}>
                    {stock.name} ({stock.symbol})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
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
              suffix={prices}
              value={entry}
              onChange={setEntry}
              error={invalid(entry, values.entry)}
            />
            <NumberField
              label={m.calculator.stop}
              suffix={prices}
              value={stop}
              onChange={setStop}
              error={sameLevel ? m.calculator.sameLevel : invalid(stop, values.stop)}
            />
          </div>
          {foreign && (
            <NumberField
              label={m.calculator.rate(settings.currency, prices)}
              value={rate}
              onChange={setRate}
              error={
                rate.trim()
                  ? invalid(rate, values.rate)
                  : dailyRate === null
                    ? m.calculator.rateMissing
                    : m.common.positiveNumber
              }
              hint={m.calculator.rateHint}
            />
          )}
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
              {openCount >= settings.max_open_positions && (
                <p className="mt-3 text-sm text-loss">
                  {m.calculator.positionsReached(openCount, settings.max_open_positions)}
                </p>
              )}
              {sector && sectorShare > settings.max_sector_percent + 1e-6 && (
                <p className="mt-3 text-sm text-loss">
                  {m.calculator.sectorReached(
                    m.sectors[sector],
                    formatPercent(sectorShare),
                    formatPercent(settings.max_sector_percent),
                  )}
                </p>
              )}
              <dl className="mt-5 divide-y border-t text-sm">
                <Row label={m.calculator.direction}>{m.direction[result.direction]}</Row>
                <Row label={m.calculator.maxRisk}>{money(result.maxRisk)}</Row>
                <Row label={m.calculator.loss}>
                  <span className="text-loss">{money(result.actualRisk)}</span>
                </Row>
                <Row label={m.calculator.value}>
                  {foreign && `${formatMoney(result.value * (values.rate ?? 0), prices)}, `}
                  {money(result.value)}
                </Row>
                <Row label={m.calculator.share}>
                  {formatPercent((result.value / (values.capital ?? 1)) * 100)}
                </Row>
              </dl>
              {result.size > 0 && orderStock && (
                <div className="mt-5">
                  <OrderButton
                    primary
                    draft={{
                      ...orderStock,
                      direction: result.direction,
                      quantity: result.size,
                      orderType: units === "whole" ? "limite" : "marche",
                      levels: {
                        price: values.entry ?? 0,
                        stop: values.stop ?? 0,
                        target: opportunity?.target_price ?? null,
                      },
                      ...(opportunity && {
                        opportunityId: opportunity.id,
                        earningsOn: opportunity.earnings_soon ? opportunity.next_earnings_on : null,
                      }),
                    }}
                  />
                  <p className="mt-2 text-sm text-muted-foreground">{m.calculator.orderHint}</p>
                </div>
              )}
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
