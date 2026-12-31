import { useSuspenseQueries } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { FileUp, Plus, TriangleAlert } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { z } from "zod";

import { PageHeader } from "@/components/page-header";
import { AiAnalysis } from "@/components/portfolio/ai-analysis";
import { Associations } from "@/components/portfolio/associations";
import { BreakdownCharts } from "@/components/portfolio/breakdown-charts";
import { DividendTable } from "@/components/portfolio/dividend-table";
import { History } from "@/components/portfolio/history";
import { DeletePortfolio, ImportPanel } from "@/components/portfolio/import-panel";
import { ImportReport } from "@/components/portfolio/import-report";
import { MovementDialog } from "@/components/portfolio/movement-dialog";
import { MovementList, sourceOf } from "@/components/portfolio/movement-list";
import { PositionList } from "@/components/portfolio/position-list";
import { RefreshQuotes } from "@/components/portfolio/refresh-quotes";
import { Summary } from "@/components/portfolio/summary";
import { SyncButton } from "@/components/portfolio/sync-button";
import { ValueChart } from "@/components/portfolio/value-chart";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  holdingRatingsQuery,
  opportunitiesQuery,
  portfolioQuery,
  positionLevelsQuery,
} from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { isChartRange } from "@/lib/portfolio/chart-range";
import { computeBook, titleKey, valueBook } from "@/lib/portfolio/compute";
import type { SheetFailure } from "@/lib/portfolio/report";

export const Route = createFileRoute("/_authenticated/portefeuille")({
  validateSearch: z.object({
    onglet: z.string().default("positions").catch("positions"),
    periode: z.string().default("annees").catch("annees"),
    source: z.string().optional().catch(undefined),
  }),
  head: () => pageMeta("portfolio"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(portfolioQuery),
      queryClient.ensureQueryData(holdingRatingsQuery),
      queryClient.ensureQueryData(positionLevelsQuery),
      queryClient.ensureQueryData(opportunitiesQuery),
    ]),
  component: PortfolioPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const TABS = ["positions", "historique", "dividendes", "import"] as const;

function PortfolioPage() {
  const { m } = useI18n();
  const { onglet, periode, source } = Route.useSearch();
  const [adding, setAdding] = useState(false);
  const navigate = Route.useNavigate();
  const [{ data: portfolio }, { data: ratings }, { data: levels }, { data: opportunities }] =
    useSuspenseQueries({
      queries: [portfolioQuery, holdingRatingsQuery, positionLevelsQuery, opportunitiesQuery],
    });
  const { sync, mappings, movements, snapshots, sheetConnectedAt } = portfolio;

  const { book, valuation, byKey } = useMemo(() => {
    const rows = new Map(mappings.map((row) => [titleKey(row), row]));
    const computed = computeBook(movements);
    return {
      book: computed,
      byKey: rows,
      valuation: valueBook(
        computed,
        (t) => {
          const row = rows.get(titleKey(t));
          return row?.symbol ? row.last_price : null;
        },
        sync?.usd_rate ?? 1,
      ),
    };
  }, [mappings, movements, sync?.usd_rate]);

  const failure = sync?.error as SheetFailure | null | undefined;
  const syncedAt = sync?.synced_at;
  const tab = TABS.find((t) => t === onglet) ?? "positions";
  const range = isChartRange(periode) ? periode : "annees";
  const missing = valuation.missing.length;
  const sheetReadAt = sync?.sheet_synced_at ?? null;
  const updated =
    sheetConnectedAt && sheetReadAt
      ? m.portfolio.lastSync(formatDateTime(sheetReadAt))
      : sync?.csv_imported_at
        ? m.importer.lastFile(formatDateTime(sync.csv_imported_at))
        : null;
  const held = sync?.report?.source === "sheet" ? sync.report.held : 0;
  const panel = (
    <ImportPanel
      sheetConnectedAt={sheetConnectedAt}
      csvImportedAt={sync?.csv_imported_at ?? null}
      report={sync?.report ?? null}
    />
  );

  return (
    <>
      <PageHeader
        title={m.nav.portfolio}
        {...(updated && { description: updated })}
        action={
          <Button onClick={() => setAdding(true)}>
            <Plus /> <span className="hidden sm:inline">{m.movement.add}</span>
            <span className="sm:hidden">{m.movement.addShort}</span>
          </Button>
        }
      />
      <MovementDialog open={adding} onClose={() => setAdding(false)} />
      {sheetConnectedAt && syncedAt && (
        <div className="-mt-3 mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
          <SyncButton variant="outline" />
          <p className="text-sm text-muted-foreground">{m.portfolio.schedule}</p>
        </div>
      )}
      {!sheetConnectedAt && sync?.csv_imported_at && tab !== "import" && (
        <div className="-mt-3 mb-6">
          <Button asChild variant="outline">
            <Link to="." search={(prev) => ({ ...prev, onglet: "import" })}>
              <FileUp /> {m.importer.dropAgain}
            </Link>
          </Button>
        </div>
      )}
      {failure && (
        <Notice alert>
          <p className="font-medium">
            {m.portfolio.failures[failure]}
            {failure === "columns" && sync?.error_detail && (
              <> {m.portfolio.missingColumns(sync.error_detail)}</>
            )}
          </p>
          {syncedAt && (
            <p className="mt-1 text-muted-foreground">
              {m.portfolio.kept(formatDateTime(sheetReadAt ?? syncedAt))}
            </p>
          )}
        </Notice>
      )}

      {syncedAt && (
        <RefreshQuotes updatedAt={sync?.quotes_updated_at ?? null} report={sync?.quotes_report} />
      )}
      {!syncedAt ? (
        <>
          <div className="mb-10 max-w-prose">
            <h2 className="text-lg font-semibold">{m.portfolio.emptyTitle}</h2>
            <p className="mt-2 text-muted-foreground">{m.portfolio.emptyText}</p>
          </div>
          {panel}
        </>
      ) : (
        <>
          {held > 0 && sheetConnectedAt && tab !== "import" && (
            <Notice>
              <p>{m.importer.held(held)}</p>
              <Button asChild className="mt-3">
                <Link to="." search={(prev) => ({ ...prev, onglet: "import" })}>
                  {m.importer.answer}
                </Link>
              </Button>
            </Notice>
          )}
          {missing > 0 && tab !== "import" && (
            <Notice>
              <p>{m.portfolio.associateNotice(missing)}</p>
              <Button asChild className="mt-3">
                <Link to="." search={(prev) => ({ ...prev, onglet: "import" })}>
                  {m.portfolio.associateNow}
                </Link>
              </Button>
            </Notice>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <Summary book={book} valuation={valuation} />
            <ValueChart
              snapshots={snapshots}
              range={range}
              onRangeChange={(value) =>
                void navigate({
                  to: ".",
                  search: (prev) => ({ ...prev, periode: value }),
                  resetScroll: false,
                })
              }
            />
          </div>

          <Tabs
            value={tab}
            onValueChange={(value) =>
              void navigate({
                to: ".",
                search: (prev) => ({ ...prev, onglet: value }),
                resetScroll: false,
              })
            }
            className="mt-8"
          >
            <TabsList className="grid h-12 w-full grid-cols-4 md:inline-grid md:h-11 md:w-auto">
              {TABS.map((value) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="h-full min-w-0 px-1 text-[0.8125rem] md:px-5 md:text-sm"
                >
                  {m.portfolio.tabs[value]}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="positions" className="mt-5 space-y-10">
              <PositionList
                positions={valuation.positions}
                byKey={byKey}
                ratings={ratings}
                levels={levels}
                opportunities={opportunities}
              />
              <BreakdownCharts
                book={book}
                valuation={valuation}
                byKey={byKey}
                usdRate={sync?.usd_rate ?? 1}
              />
              <AiAnalysis
                analysis={sync?.analysis ?? null}
                date={sync?.analysis_at ?? null}
                ready={valuation.totalEur !== null && valuation.positions.length > 0}
              />
            </TabsContent>
            <TabsContent value="historique" className="mt-5">
              <MovementList
                movements={movements}
                byKey={byKey}
                source={sourceOf(source ?? "")}
                onSourceChange={(value) =>
                  void navigate({
                    to: ".",
                    search: ({ source: _old, ...prev }) =>
                      value ? { ...prev, source: value } : prev,
                    resetScroll: false,
                  })
                }
              />
              <History book={book} byKey={byKey} />
            </TabsContent>
            <TabsContent value="dividendes" className="mt-5">
              <DividendTable dividends={book.dividends} byKey={byKey} />
            </TabsContent>
            <TabsContent value="import" className="mt-5 space-y-10">
              {panel}
              <Associations mappings={mappings} movements={movements} open={book.open} />
              <ImportReport
                report={sync?.report ?? null}
                movements={movements}
                titles={book.titles}
                byKey={byKey}
              />
              <DeletePortfolio />
            </TabsContent>
          </Tabs>
        </>
      )}
    </>
  );
}

function Notice({ alert = false, children }: { alert?: boolean; children: ReactNode }) {
  return (
    <div
      role={alert ? "alert" : "status"}
      className={`mb-5 grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-xl border p-4 text-sm ${
        alert ? "border-loss" : "border-primary"
      }`}
    >
      <TriangleAlert
        className={`mt-0.5 size-4 ${alert ? "text-loss" : "text-primary"}`}
        aria-hidden="true"
      />
      <div>{children}</div>
    </div>
  );
}
