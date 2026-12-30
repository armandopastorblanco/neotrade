import { Stat, TitleName, tone, type MappingsByKey } from "@/components/portfolio/shared";
import { formatDate, formatMoney, formatPercent } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { saleStats, titleKey, type Book } from "@/lib/portfolio/compute";

export function History({ book, byKey }: { book: Book; byKey: MappingsByKey }) {
  const { m } = useI18n();
  const h = m.portfolio.history;
  const stats = saleStats(book.sales);
  const average = (value: number | null) =>
    value === null ? "–" : formatMoney(value, "EUR", true);
  const closed = [...book.closed].reverse();

  return (
    <>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-4">
        <Stat label={h.wins}>{stats.wins}</Stat>
        <Stat label={h.losses}>{stats.losses}</Stat>
        <Stat label={h.averageGain} className={tone(stats.averageGain)}>
          {average(stats.averageGain)}
        </Stat>
        <Stat label={h.averageLoss} className={tone(stats.averageLoss)}>
          {average(stats.averageLoss)}
        </Stat>
      </dl>
      <h2 className="mt-8 text-lg font-semibold">{h.closed}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{h.note}</p>
      {closed.length > 0 ? (
        <ul className="mt-3 divide-y border-y" aria-label={h.closed}>
          {closed.map((c) => (
            <li
              key={`${titleKey(c)}-${c.openedOn}-${c.closedOn}`}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 py-3 text-sm md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_auto_10rem]"
            >
              <TitleName byKey={byKey} title={c} />
              <p className="col-start-1 text-muted-foreground md:col-start-2">
                {h.period(formatDate(c.openedOn), formatDate(c.closedOn))}
              </p>
              <p className="col-start-1 text-muted-foreground tabular-nums md:col-start-3">
                <span className="sr-only">{h.held} </span>
                {h.days(c.days)}
              </p>
              <p
                className={`col-start-2 row-span-3 row-start-1 text-right font-semibold tabular-nums md:col-start-4 md:row-span-1 ${tone(c.result)}`}
              >
                <span className="sr-only">{h.result} </span>
                {formatPercent(c.percent, true)}
                <span className="block text-xs font-normal">
                  {formatMoney(c.result, c.currency, true)}
                </span>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-muted-foreground">{h.none}</p>
      )}
    </>
  );
}
