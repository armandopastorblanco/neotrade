import { useMutation, useQueryClient, useSuspenseQueries } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { PageHeader } from "@/components/page-header";
import { AiAnalysis } from "@/components/portfolio/ai-analysis";
import { Associations } from "@/components/portfolio/associations";
import { BreakdownCharts } from "@/components/portfolio/breakdown-charts";
import { DividendTable } from "@/components/portfolio/dividend-table";
import { History } from "@/components/portfolio/history";
import { ImportReport } from "@/components/portfolio/import-report";
import { PositionList } from "@/components/portfolio/position-list";
import { Summary } from "@/components/portfolio/summary";
import { ValueChart } from "@/components/portfolio/value-chart";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  holdingRatingsQuery,
  isAdminQuery,
  opportunitiesQuery,
  portfolioQuery,
  positionLevelsQuery,
  refreshPortfolio,
} from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { syncNow } from "@/lib/portfolio.functions";
import { isChartRange } from "@/lib/portfolio/chart-range";
import { computeBook, titleKey, valueBook } from "@/lib/portfolio/compute";
import type { SheetFailure } from "@/lib/portfolio/report";

export const Route = createFileRoute("/_authenticated/portefeuille")({
  validateSearch: z.object({
    onglet: z.string().default("positions").catch("positions"),
    periode: z.string().default("annees").catch("annees"),
  }),
  head: () => pageMeta("portfolio"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(portfolioQuery),
      queryClient.ensureQueryData(holdingRatingsQuery),
      queryClient.ensureQueryData(positionLevelsQuery),
      queryClient.ensureQueryData(opportunitiesQuery),
      queryClient.ensureQueryData(isAdminQuery),
    ]),
  component: PortfolioPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const TABS = ["positions", "historique", "dividendes", "import"] as const;

function PortfolioPage() {
  const { m } = useI18n();
  const { onglet, periode } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [
    { data: portfolio },
    { data: ratings },
    { data: isOwner },
    { data: levels },
    { data: opportunities },
  ] = useSuspenseQueries({
    queries: [
      portfolioQuery,
      holdingRatingsQuery,
      isAdminQuery,
      positionLevelsQuery,
      opportunitiesQuery,
    ],
  });
  const { sync, mappings, movements, snapshots } = portfolio;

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

  return (
    <>
      <PageHeader
        title={m.nav.portfolio}
        {...(syncedAt && { description: m.portfolio.lastSync(formatDateTime(syncedAt)) })}
      />
      {isOwner && syncedAt && (
        <div className="-mt-3 mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
          <SyncButton />
          <p className="text-sm text-muted-foreground">{m.portfolio.schedule}</p>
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
              {m.portfolio.kept(formatDateTime(syncedAt))}
            </p>
          )}
        </Notice>
      )}

      {!syncedAt ? (
        <div className="max-w-prose py-6">
          <h2 className="text-lg font-semibold">{m.portfolio.emptyTitle}</h2>
          <p className="mt-2 mb-5 text-muted-foreground">
            {isOwner ? m.portfolio.emptyText : m.portfolio.emptyReadOnly}
          </p>
          {isOwner && <SyncButton />}
        </div>
      ) : (
        <>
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
              <History book={book} byKey={byKey} />
            </TabsContent>
            <TabsContent value="dividendes" className="mt-5">
              <DividendTable dividends={book.dividends} byKey={byKey} />
            </TabsContent>
            <TabsContent value="import" className="mt-5 space-y-10">
              <Associations mappings={mappings} movements={movements} open={book.open} />
              <ImportReport
                report={sync?.report ?? null}
                movements={movements}
                titles={book.titles}
                byKey={byKey}
              />
            </TabsContent>
          </Tabs>
        </>
      )}
    </>
  );
}

function SyncButton() {
  const { m } = useI18n();
  const queryClient = useQueryClient();
  const run = useServerFn(syncNow);
  const { mutate, isPending } = useMutation({
    mutationFn: () => run(),
    onSuccess: async ({ error }) => {
      await refreshPortfolio(queryClient);
      const texts = getMessages().portfolio;
      if (error) toast.error(texts.failures[error]);
      else toast.success(texts.synced);
    },
    onError: () => toast.error(getMessages().portfolio.syncFailed),
  });
  return (
    <Button onClick={() => mutate()} disabled={isPending}>
      <RefreshCw className={isPending ? "animate-spin" : ""} aria-hidden="true" />
      {isPending ? m.portfolio.syncing : m.portfolio.sync}
    </Button>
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
