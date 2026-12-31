import { useSuspenseQuery } from "@tanstack/react-query";
import { holdingsQuery } from "@/lib/data";
import { heldStop } from "@/lib/scan/chart";
import { quoteDistance } from "@/lib/portfolio/quote-levels";
import { Link } from "@tanstack/react-router";

import { ChartButton } from "@/components/chart-button";
import { OrderButton } from "@/components/orders/order-button";
import { PositionLevel } from "@/components/portfolio/position-level";
import { TechnicalAnalysisButton } from "@/components/portfolio/technical-analysis";
import { nameOf, TitleName, tone, type MappingsByKey } from "@/components/portfolio/shared";
import { Stars } from "@/components/stars";
import type { Opportunity, PositionLevels } from "@/lib/data";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
  formatPrice,
} from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { titleKey, totalWithDividends, type ValuedPosition } from "@/lib/portfolio/compute";
import { positionTarget } from "@/lib/portfolio/targets";

type Ratings = Record<string, { stars: number; symbol: string }>;

const dash = (value: number | null, write: (value: number) => string) =>
  value === null ? "–" : write(value);

/** A table on a wide screen, one card per position on a phone. */
export function PositionList({
  positions,
  byKey,
  ratings,
  levels,
  opportunities,
}: {
  positions: ValuedPosition[];
  byKey: MappingsByKey;
  ratings: Ratings;
  levels: PositionLevels;
  opportunities: Opportunity[];
}) {
  const { m } = useI18n();
  const t = m.portfolio.position;
  const { data: held } = useSuspenseQuery(holdingsQuery);
  if (positions.length === 0) return <p className="text-muted-foreground">{t.none}</p>;

  const cells = (p: ValuedPosition) => {
    const money = (value: number) => formatMoney(value, p.currency);
    const rating = ratings[titleKey(p)];
    const total = totalWithDividends(p.gain, p.dividends);
    return {
      quantity: formatNumber(p.quantity, 4),
      cost: formatPrice(p.averageCost, p.currency),
      price:
        p.price === null ? (
          <Link
            to="."
            search={(prev) => ({ ...prev, onglet: "import" })}
            className="text-primary underline"
          >
            {t.noPrice}
          </Link>
        ) : (
          <>
            {formatPrice(p.price, p.currency)}
            {byKey.get(titleKey(p))?.priced_at && (
              <span
                className={`block max-w-40 text-xs whitespace-normal ${byKey.get(titleKey(p))?.quote_failed ? "text-loss" : "text-muted-foreground"}`}
              >
                {byKey.get(titleKey(p))?.quote_failed
                  ? m.portfolio.quotes.kept(formatDateTime(byKey.get(titleKey(p))!.priced_at!))
                  : byKey.get(titleKey(p))?.quote_market_open !== false
                    ? m.portfolio.quotes.at(formatDateTime(byKey.get(titleKey(p))!.priced_at!))
                    : m.portfolio.quotes.close(formatDateTime(byKey.get(titleKey(p))!.priced_at!))}
              </span>
            )}
          </>
        ),
      value: (
        <>
          {dash(p.value, money)}
          {p.currency !== "EUR" && p.valueEur !== null && (
            <span className="block text-xs font-normal text-muted-foreground">
              {formatMoney(p.valueEur, "EUR")}
            </span>
          )}
        </>
      ),
      gain: (
        <span className={tone(p.gain)}>
          {dash(p.gainPercent, (v) => formatPercent(v, true))}
          {p.gain !== null && (
            <span className="block text-xs font-normal">
              {formatMoney(p.gain, p.currency, true)}
            </span>
          )}
          <span className="mt-1 block text-xs font-normal text-muted-foreground">
            {t.dividends} : {formatMoney(p.dividends, p.currency, true)}
          </span>
          <span className={`mt-1 block text-xs font-semibold ${tone(total)}`}>
            {t.totalWithDividends} : {total === null ? "–" : formatMoney(total, p.currency, true)}
          </span>
        </span>
      ),
      weight: dash(p.weight, (v) => formatPercent(v)),
      rating: rating ? (
        <Link to="/analyse/$symbol" params={{ symbol: rating.symbol }} className="inline-flex">
          <Stars value={rating.stars} className="text-sm" />
        </Link>
      ) : (
        "–"
      ),
    };
  };
  const followed = opportunities.filter((o) => o.status === "suivie");
  const actions = (p: ValuedPosition) => {
    const mapping = byKey.get(titleKey(p));
    const stop =
      levels.stops.find(
        (s) => s.ticker === p.ticker && s.currency === p.currency && s.opened_on === p.openedOn,
      )?.stop_price ?? null;
    const target = positionTarget(
      { ...p, symbol: mapping?.symbol ?? null, name: mapping?.name ?? null },
      levels.targets,
      followed,
    );
    const trailing =
      held.stocks.find(
        (s) => s.ticker === p.ticker && s.currency === p.currency && s.openedOn === p.openedOn,
      )?.trailingStop ?? null;
    const effective = heldStop(trailing, stop)?.price ?? null;
    const stopGap = quoteDistance(p.price, effective);
    const targetGap = quoteDistance(p.price, target?.price ?? null);
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">
          {m.portfolio.quotes.stopDistance} :{" "}
          {stopGap === null ? "–" : formatPercent(stopGap, true)} ·{" "}
          {m.portfolio.quotes.targetDistance} :{" "}
          {targetGap === null ? "–" : formatPercent(targetGap, true)}
        </p>
        <div className="flex flex-wrap gap-2">
          {mapping?.symbol && (
            <ChartButton
              size="sm"
              stock={{
                symbol: mapping.symbol,
                name: mapping.name,
                type: "action",
                currency: p.currency,
              }}
            />
          )}
          <OrderButton
            size="sm"
            draft={{
              symbol: mapping?.symbol ?? null,
              name: nameOf(byKey, p),
              currency: p.currency,
              ticker: p.ticker,
              direction: null,
            }}
          />
          <TechnicalAnalysisButton position={p} name={nameOf(byKey, p)} stop={stop} />
          <PositionLevel kind="stop" position={p} name={nameOf(byKey, p)} value={stop} />
          <PositionLevel
            kind="target"
            position={p}
            name={nameOf(byKey, p)}
            value={target?.price ?? null}
            fromOpportunity={target?.from === "opportunity"}
          />
        </div>
      </div>
    );
  };
  const columns = ["quantity", "cost", "price", "value", "gain", "weight", "rating"] as const;

  return (
    <>
      <ul className="divide-y border-y lg:hidden" aria-label={m.portfolio.tabs.positions}>
        {positions.map((p) => {
          const c = cells(p);
          return (
            <li key={titleKey(p)} className="py-4">
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-4 text-sm">
                <TitleName byKey={byKey} title={p} note={t.since(formatDate(p.openedOn))} />
                <span className="text-right font-semibold tabular-nums">{c.value}</span>
                <span className="min-w-16 text-right font-semibold tabular-nums">{c.gain}</span>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-x-4 gap-y-2 text-sm tabular-nums">
                {(["quantity", "cost", "price", "weight", "rating"] as const).map((key) => (
                  <div key={key} className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{t[key]}</dt>
                    <dd>{c[key]}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-3">{actions(p)}</div>
            </li>
          );
        })}
      </ul>

      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full text-sm tabular-nums">
          <thead className="border-b text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="py-2 pr-4 text-left font-medium">
                {t.title}
              </th>
              {columns.map((key) => (
                <th key={key} scope="col" className="px-2 py-2 text-right font-medium">
                  {t[key]}
                </th>
              ))}
            </tr>
          </thead>
          {positions.map((p) => {
            const c = cells(p);
            return (
              <tbody key={titleKey(p)} className="border-b">
                <tr className="align-top">
                  <th scope="row" className="max-w-52 pt-3 pr-4 text-left font-normal">
                    <TitleName byKey={byKey} title={p} note={t.since(formatDate(p.openedOn))} />
                  </th>
                  {columns.map((key) => (
                    <td
                      key={key}
                      className={`px-2 pt-3 text-right whitespace-nowrap ${
                        key === "value" || key === "gain" ? "font-semibold" : ""
                      }`}
                    >
                      {c[key]}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td colSpan={columns.length + 1} className="pt-2 pb-3">
                    {actions(p)}
                  </td>
                </tr>
              </tbody>
            );
          })}
        </table>
      </div>
    </>
  );
}
