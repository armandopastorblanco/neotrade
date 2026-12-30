import { Link } from "@tanstack/react-router";

import { TitleName, tone, type MappingsByKey } from "@/components/portfolio/shared";
import { Stars } from "@/components/stars";
import { formatDate, formatMoney, formatNumber, formatPercent, formatPrice } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { titleKey, type ValuedPosition } from "@/lib/portfolio/compute";

type Ratings = Record<string, { stars: number; symbol: string }>;

const dash = (value: number | null, write: (value: number) => string) =>
  value === null ? "–" : write(value);

/** A table on a wide screen, one card per position on a phone. */
export function PositionList({
  positions,
  byKey,
  ratings,
}: {
  positions: ValuedPosition[];
  byKey: MappingsByKey;
  ratings: Ratings;
}) {
  const { m } = useI18n();
  const t = m.portfolio.position;
  if (positions.length === 0) return <p className="text-muted-foreground">{t.none}</p>;

  const cells = (p: ValuedPosition) => {
    const money = (value: number) => formatMoney(value, p.currency);
    const rating = ratings[titleKey(p)];
    return {
      quantity: formatNumber(p.quantity, 4),
      cost: formatPrice(p.averageCost, p.currency),
      price:
        p.price === null ? (
          <Link to="." search={(prev) => ({ ...prev, onglet: "import" })} className="text-primary underline">
            {t.noPrice}
          </Link>
        ) : (
          formatPrice(p.price, p.currency)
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
        </span>
      ),
      weight: dash(p.weight, (v) => formatPercent(v)),
      dividends: p.dividends ? money(p.dividends) : "–",
      rating: rating ? (
        <Link to="/analyse/$symbol" params={{ symbol: rating.symbol }} className="inline-flex">
          <Stars value={rating.stars} className="text-sm" />
        </Link>
      ) : (
        "–"
      ),
    };
  };
  const columns = [
    "quantity",
    "cost",
    "price",
    "value",
    "gain",
    "weight",
    "dividends",
    "rating",
  ] as const;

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
                {(["quantity", "cost", "price", "weight", "dividends", "rating"] as const).map(
                  (key) => (
                    <div key={key} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{t[key]}</dt>
                      <dd>{c[key]}</dd>
                    </div>
                  ),
                )}
              </dl>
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
          <tbody className="divide-y">
            {positions.map((p) => {
              const c = cells(p);
              return (
                <tr key={titleKey(p)} className="align-top">
                  <th scope="row" className="max-w-52 py-3 pr-4 text-left font-normal">
                    <TitleName byKey={byKey} title={p} note={t.since(formatDate(p.openedOn))} />
                  </th>
                  {columns.map((key) => (
                    <td
                      key={key}
                      className={`px-2 py-3 text-right whitespace-nowrap ${
                        key === "value" || key === "gain" ? "font-semibold" : ""
                      }`}
                    >
                      {c[key]}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
