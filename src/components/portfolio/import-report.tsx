import { nameOf, Stat, type MappingsByKey } from "@/components/portfolio/shared";
import type { PortfolioMovement } from "@/lib/data";
import { formatNumber } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { titleKey, type TitleCount } from "@/lib/portfolio/compute";
import type { SyncReport } from "@/lib/portfolio/report";

/** What the last import did with each line, what needs a look, and the quantities of each stock. */
export function ImportReport({
  report,
  movements,
  titles,
  byKey,
}: {
  report: SyncReport | null;
  movements: PortfolioMovement[];
  titles: TitleCount[];
  byKey: MappingsByKey;
}) {
  const { m, lang } = useI18n();
  const r = m.portfolio.report;
  const colon = lang === "fr" ? " : " : ": ";
  const toCheck = movements.filter((movement) => movement.issues.length > 0);
  const rows = [...titles].sort(
    (a, b) =>
      Number(b.remaining < 0) - Number(a.remaining < 0) ||
      nameOf(byKey, a).localeCompare(nameOf(byKey, b)),
  );
  const columns = ["bought", "sold", "split", "remaining"] as const;

  return (
    <>
      {report && (
        <section aria-labelledby="rapport">
          <h2 id="rapport" className="mb-3 text-lg font-semibold">
            {r.title}
          </h2>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-4">
            <Stat label={r.lines}>{report.lines}</Stat>
            <Stat label={r.imported}>{report.imported}</Stat>
            <Stat label={r.known}>{report.known}</Stat>
            <Stat label={r.ignored}>{report.blank + report.duplicates + report.transfers}</Stat>
          </dl>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
            {(["duplicates", "blank", "transfers"] as const).map((key) => (
              <li key={key}>
                {r[key]}
                {colon}
                <span className="font-semibold text-foreground tabular-nums">{report[key]}</span>
              </li>
            ))}
          </ul>
          {report.errors > 0 && (
            <p className="mt-3 text-sm text-loss">{m.importer.sheetErrors(report.errors)}</p>
          )}
          {report.gone > 0 && <p className="mt-3 text-sm">{r.gone(report.gone)}</p>}
        </section>
      )}

      <section aria-labelledby="a-verifier">
        <h2 id="a-verifier" className="text-lg font-semibold">
          {r.toCheck}
          {toCheck.length > 0 && ` (${toCheck.length})`}
        </h2>
        {toCheck.length > 0 ? (
          <ul className="mt-3 divide-y border-y text-sm">
            {toCheck.map((movement) => (
              <li key={movement.id} className="py-3">
                <p className="font-medium text-loss">
                  {movement.issues.map((issue) => r.issues[issue] ?? issue).join(", ")}
                </p>
                <p className="mt-0.5 break-words text-muted-foreground">{movement.raw}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">{r.nothingToCheck}</p>
        )}
      </section>

      <section aria-labelledby="quantites">
        <h2 id="quantites" className="text-lg font-semibold">
          {r.titles}
        </h2>
        {rows.some((t) => t.remaining < 0) && (
          <p role="alert" className="mt-1 text-sm text-loss">
            {r.negative}
          </p>
        )}
        <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label={r.titles}>
          <table className="w-full text-sm tabular-nums">
            <thead className="border-b text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-3 text-left font-medium">
                  {m.portfolio.position.title}
                </th>
                {columns.map((key) => (
                  <th key={key} scope="col" className="px-1.5 py-2 text-right font-medium">
                    {r[key]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((t) => (
                <tr key={titleKey(t)} className={t.remaining < 0 ? "text-loss" : ""}>
                  <th
                    scope="row"
                    className="max-w-28 truncate py-2.5 pr-3 text-left font-medium md:max-w-72"
                    title={nameOf(byKey, t)}
                  >
                    {t.ticker}
                    <span className="hidden font-normal text-muted-foreground md:inline">
                      {" "}
                      {byKey.get(titleKey(t))?.name}
                    </span>
                  </th>
                  {columns.map((key) => (
                    <td
                      key={key}
                      className={`px-1.5 py-2.5 text-right ${key === "remaining" ? "font-semibold" : ""}`}
                    >
                      {t[key] === 0 && key === "split" ? "–" : formatNumber(t[key], 4)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
