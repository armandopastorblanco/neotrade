import { nameOf, type MappingsByKey } from "@/components/portfolio/shared";
import { formatMoney, formatPercent } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { breakdowns } from "@/lib/portfolio/breakdown";
import { titleKey, type Book, type Valuation } from "@/lib/portfolio/compute";

interface Bar {
  id: string;
  label: string;
  share: number;
  valueEur: number;
}

export function BreakdownCharts({
  book,
  valuation,
  byKey,
  usdRate,
}: {
  book: Book;
  valuation: Valuation;
  byKey: MappingsByKey;
  usdRate: number;
}) {
  const { m } = useI18n();
  const b = m.portfolio.breakdown;
  const ready = valuation.totalEur !== null && valuation.totalEur > 0;
  const parts = breakdowns(
    valuation,
    book.cash,
    usdRate,
    (p) => byKey.get(titleKey(p))?.sector ?? null,
  );
  const topFive = valuation.positions.slice(0, 5).map((p): Bar => ({
    id: titleKey(p),
    label: nameOf(byKey, p),
    share: p.weight ?? 0,
    valueEur: p.valueEur ?? 0,
  }));
  return (
    <section aria-labelledby="repartitions">
      <h2 id="repartitions" className="mb-3 text-lg font-semibold">
        {b.title}
      </h2>
      {ready ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Chart
            title={b.topFive}
            note={b.topFiveTotal(formatPercent(parts.topFive))}
            bars={topFive}
          />
          <Chart
            title={b.sector}
            bars={parts.sector.map((s) => ({
              ...s,
              id: s.key,
              label: s.key === "cash" ? b.cash : s.key === "unknown" ? b.unknown : m.sectors[s.key],
            }))}
          />
          <Chart
            title={b.currency}
            bars={parts.currency.map((s) => ({
              ...s,
              id: s.key,
              label: s.key === "EUR" || s.key === "USD" ? m.settings.currencies[s.key] : s.key,
            }))}
          />
          <Chart
            title={b.market}
            bars={parts.market.map((s) => ({ ...s, id: s.key, label: b[s.key] }))}
          />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{b.later}</p>
      )}
    </section>
  );
}

function Chart({ title, note, bars }: { title: string; note?: string; bars: Bar[] }) {
  return (
    <figure className="rounded-xl border bg-card p-4 md:p-5">
      <figcaption className="mb-4 flex items-baseline justify-between gap-4">
        <span className="font-medium">{title}</span>
        {note && <span className="text-sm text-muted-foreground">{note}</span>}
      </figcaption>
      <ul className="space-y-3 text-sm">
        {bars.map((bar) => (
          <li key={bar.id}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-3 tabular-nums">
              <span className="truncate">{bar.label}</span>
              <span className="text-xs text-muted-foreground">
                {formatMoney(bar.valueEur, "EUR")}
              </span>
              <span className="min-w-14 text-right font-semibold">{formatPercent(bar.share)}</span>
            </div>
            <div
              className="mt-1.5 h-2 overflow-hidden rounded-full bg-secondary"
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.min(100, Math.max(0, bar.share))}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </figure>
  );
}
