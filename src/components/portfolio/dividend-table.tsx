import { nameOf, type MappingsByKey } from "@/components/portfolio/shared";
import { formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { titleKey, type Book, type Title } from "@/lib/portfolio/compute";

/** One line per stock and one column per year, so both totals read in the same table. */
export function DividendTable({
  dividends,
  byKey,
}: {
  dividends: Book["dividends"];
  byKey: MappingsByKey;
}) {
  const { m } = useI18n();
  const t = m.portfolio.dividendTable;
  if (dividends.length === 0) return <p className="text-muted-foreground">{t.none}</p>;

  const years = [...new Set(dividends.map((d) => d.year))].sort().reverse();
  const rows = new Map<string, { title: Title; total: number; byYear: Map<string, number> }>();
  const totals = new Map<string, number>();
  let total = 0;
  for (const { year, amountEur, ...title } of dividends) {
    const key = titleKey(title);
    const row = rows.get(key) ?? { title, total: 0, byYear: new Map<string, number>() };
    row.total += amountEur;
    row.byYear.set(year, (row.byYear.get(year) ?? 0) + amountEur);
    rows.set(key, row);
    totals.set(year, (totals.get(year) ?? 0) + amountEur);
    total += amountEur;
  }
  const money = (value: number | undefined) =>
    value === undefined || Math.abs(value) < 0.005 ? "–" : formatMoney(value, "EUR");
  const first = "sticky left-0 max-w-32 truncate bg-background py-3 pr-3 text-left md:max-w-60";

  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">{t.note}</p>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t.caption}>
        <table className="w-full text-sm whitespace-nowrap tabular-nums">
          <caption className="sr-only">{t.caption}</caption>
          <thead className="border-b text-xs text-muted-foreground">
            <tr>
              <th scope="col" className={`${first} font-medium`}>
                {m.portfolio.position.title}
              </th>
              <th scope="col" className="px-2 py-3 text-right font-medium">
                {t.total}
              </th>
              {years.map((year) => (
                <th key={year} scope="col" className="px-2 py-3 text-right font-medium">
                  {year}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            <tr className="font-semibold text-primary">
              <th scope="row" className={first}>
                {t.total}
              </th>
              <td className="px-2 py-3 text-right">{money(total)}</td>
              {years.map((year) => (
                <td key={year} className="px-2 py-3 text-right">
                  {money(totals.get(year))}
                </td>
              ))}
            </tr>
            {[...rows]
              .sort(([, a], [, b]) => b.total - a.total)
              .map(([key, row]) => (
                <tr key={key}>
                  <th scope="row" className={`${first} font-medium`}>
                    {nameOf(byKey, row.title)}
                  </th>
                  <td className="px-2 py-3 text-right font-semibold">{money(row.total)}</td>
                  {years.map((year) => (
                    <td key={year} className="px-2 py-3 text-right">
                      {money(row.byYear.get(year))}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
