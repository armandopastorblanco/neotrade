import type { ReactNode } from "react";

import { tone } from "@/components/portfolio/shared";
import { formatMoney, formatPercent } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Book, Valuation } from "@/lib/portfolio/compute";

const eur = (value: number, signed = false) => formatMoney(value, "EUR", signed);

export function Summary({ book, valuation }: { book: Book; valuation: Valuation }) {
  const { m } = useI18n();
  const p = m.portfolio;
  const { gain, totalEur, knownEur } = valuation;
  const parts: { label: string; value: number | null; hint?: string }[] = [
    { label: p.latent, value: gain?.latent ?? null },
    { label: p.realized, value: book.realizedEur },
    { label: p.dividends, value: book.dividendsEur },
    { label: p.fees, value: book.feesEur },
    ...(gain ? [{ label: p.exchange, value: gain.exchange, hint: p.exchangeHint }] : []),
  ];
  const cash = Object.entries(book.cash).filter(([, value]) => Math.abs(value) >= 0.005);

  return (
    <section aria-labelledby="valeur" className="rounded-xl border bg-card p-4 md:p-6">
      <h2 id="valeur" className="text-sm font-medium text-muted-foreground">
        {totalEur === null ? p.partial : p.total}
      </h2>
      <p className="mt-1 text-4xl font-bold tracking-tight tabular-nums md:text-5xl">
        {eur(knownEur)}
      </p>
      <dl className="mt-5 grid grid-cols-2 gap-4">
        <div>
          <dt className="text-sm text-muted-foreground">{p.netDeposits}</dt>
          <dd className="mt-0.5 text-lg font-semibold tabular-nums">{eur(book.netDepositsEur)}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">{p.totalGain}</dt>
          <dd className={`mt-0.5 text-lg font-semibold tabular-nums ${tone(gain?.total ?? null)}`}>
            {gain ? eur(gain.total, true) : "–"}
            {gain && gain.percent !== null && (
              <span className="block text-sm">{formatPercent(gain.percent, true)}</span>
            )}
          </dd>
        </div>
      </dl>
      <dl className="mt-5 divide-y border-t text-sm">
        {parts.map(({ label, value, hint }) => (
          <Row key={label} label={label} hint={hint}>
            <span className={tone(value)}>{value === null ? "–" : eur(value, true)}</span>
          </Row>
        ))}
        <Row label={p.cash} hint={p.cashHint}>
          {cash.length > 0
            ? cash.map(([currency, value]) => (
                <span key={currency} className="block">
                  {formatMoney(value, currency)}
                </span>
              ))
            : eur(0)}
        </Row>
      </dl>
    </section>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-4 py-2.5">
      <dt>
        {label}
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </dt>
      <dd className="text-right font-semibold tabular-nums">{children}</dd>
    </div>
  );
}
