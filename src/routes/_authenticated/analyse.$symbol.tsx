import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, ExternalLink, Plus, RefreshCw, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { ChartButton } from "@/components/chart-button";
import { PageHeader } from "@/components/page-header";
import {
  CurrentRecommendation,
  PastRecommendation,
  recommendationKey,
} from "@/components/recommendation-card";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { Stars } from "@/components/stars";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isOutdated } from "@/lib/annual-figures";
import {
  addToWatchlist,
  holdingRatingsQuery,
  isAdminQuery,
  latestReportsQuery,
  opportunitiesQuery,
  reportHistoryQuery,
  watchlistQuery,
} from "@/lib/data";
import { plainSymbol } from "@/lib/finnhub-symbol";
import { formatDateTime, formatNumber, formatPercent } from "@/lib/format";
import {
  CRITERIA,
  FIGURE,
  UNITS,
  type Criterion,
  type FundamentalReport,
  type ReportSource,
} from "@/lib/fundamentals";
import type { SavedReport } from "@/lib/fundamentals-history";
import { getFundamentalReport } from "@/lib/fundamentals.functions";
import { getLocale, getMessages, useI18n, type Messages } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { getRecommendation } from "@/lib/scan/recommendation.functions";

export const Route = createFileRoute("/_authenticated/analyse/$symbol")({
  validateSearch: z.object({
    onglet: z.string().optional().catch(undefined),
    /** A past analysis to open again. */
    fiche: z.string().optional().catch(undefined),
  }),
  head: () => pageMeta("analysis"),
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(isAdminQuery),
  component: AnalysisPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString(getLocale(), { day: "numeric", month: "long", year: "numeric" });

function AnalysisPage() {
  const { m } = useI18n();
  const symbol = Route.useParams().symbol.toUpperCase();
  const { onglet, fiche } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const load = useServerFn(getFundamentalReport);
  const reportKey = ["fundamental-report", symbol];

  /** A new analysis also changes every list that quotes the latest one. */
  async function run(refresh: boolean) {
    const answer = await load({ data: { symbol, refresh } });
    if ("created" in answer && answer.created) {
      queryClient.setQueryData(recommendationKey(symbol), answer.created);
      void queryClient.invalidateQueries({ queryKey: ["fundamental-reports"] });
      void queryClient.invalidateQueries({ queryKey: holdingRatingsQuery.queryKey });
      if (answer.created.card.state === "signal")
        void queryClient.invalidateQueries({ queryKey: opportunitiesQuery.queryKey });
    }
    return answer;
  }

  // Not a loader: the first reading takes a while, and the page says what it is doing.
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: reportKey,
    queryFn: () => run(false),
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const refresh = useMutation({
    mutationFn: () => run(true),
    onSuccess: (answer) => {
      if (answer.error !== null) {
        toast.error(getMessages().fundamentals.failures[answer.error]);
        return;
      }
      queryClient.setQueryData(reportKey, answer);
      toast.success(getMessages().fundamentals.refreshed);
    },
    onError: () => toast.error(getMessages().fundamentals.refreshFailed),
  });

  if (isFetching) {
    return (
      <div className="max-w-3xl">
        <PageHeader title={symbol} description={m.fundamentals.title} />
        <p role="status" className="mb-6">
          {m.fundamentals.working}
        </p>
        <div className="space-y-4" aria-hidden="true">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      </div>
    );
  }
  if (isError || !data || data.error !== null) {
    return (
      <div className="max-w-3xl">
        <PageHeader title={symbol} description={m.fundamentals.title} />
        <p role="alert" className="max-w-prose">
          {m.fundamentals.failures[data?.error ?? "unavailable"]}
        </p>
        <Button className="mt-6" onClick={() => void refetch()}>
          {m.common.retry}
        </Button>
      </div>
    );
  }

  const { report } = data;
  const past = fiche !== undefined && fiche !== report.id ? fiche : null;
  return (
    <div className="max-w-3xl">
      <PageHeader
        title={report.name}
        description={[report.symbol, report.sector].filter(Boolean).join(", ")}
        action={
          <div className="flex flex-col gap-2 sm:flex-row">
            <ChartButton
              stock={{ symbol: report.symbol, name: report.name, type: "action", currency: null }}
            />
            <Button
              variant="outline"
              disabled={refresh.isPending}
              onClick={() => {
                refresh.mutate(undefined, {
                  onSuccess: (answer) => {
                    if (answer.error !== null) return;
                    // Leaves a past analysis for the new one, but not the history.
                    void navigate({ to: ".", search: ({ fiche: _, ...prev }) => prev });
                  },
                });
              }}
            >
              <RefreshCw className={refresh.isPending ? "animate-spin" : ""} />
              {refresh.isPending ? m.fundamentals.refreshing : m.fundamentals.refresh}
            </Button>
          </div>
        }
      />
      <Tabs
        value={onglet === "historique" ? "historique" : "analyse"}
        onValueChange={(value) =>
          void navigate({
            to: ".",
            search: value === "historique" ? { onglet: value } : {},
          })
        }
      >
        <TabsList className="grid h-12 w-full grid-cols-2 md:inline-grid md:h-11 md:w-auto">
          <TabsTrigger value="analyse" className="h-full min-w-0 px-2 md:px-5">
            {m.fundamentals.tabAnalysis}
          </TabsTrigger>
          <TabsTrigger value="historique" className="h-full min-w-0 px-2 md:px-5">
            {m.fundamentals.tabHistory}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="analyse" className="mt-5">
          {past ? (
            <PastAnalysis symbol={symbol} id={past} />
          ) : (
            <>
              <Report report={report} />
              <LiveCard symbol={symbol} />
            </>
          )}
        </TabsContent>
        <TabsContent value="historique" className="mt-5">
          <History symbol={symbol} latest={report.id} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function CardSection({ note, children }: { note?: string; children: ReactNode }) {
  const { m } = useI18n();
  return (
    <section aria-labelledby="recommandation" className="mt-10 max-w-xl">
      <h2 id="recommandation" className="text-lg font-semibold">
        {m.recommendation.title}
      </h2>
      {note && <p className="mt-1 text-sm font-medium text-primary">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Today's card: the latest analysis always shows the current state. */
function LiveCard({ symbol }: { symbol: string }) {
  const { m } = useI18n();
  const read = useServerFn(getRecommendation);
  const queryClient = useQueryClient();
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: recommendationKey(symbol),
    queryFn: async () => {
      const found = await read({ data: { symbol } });
      // The reading may have found a signal, or closed one.
      void queryClient.invalidateQueries({ queryKey: opportunitiesQuery.queryKey });
      return found;
    },
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const retry = () => void refetch();
  return (
    <CardSection>
      {isPending || (isFetching && data?.card.state === "unavailable") ? (
        <>
          <p role="status" className="mb-3 text-sm text-muted-foreground">
            {m.recommendation.working}
          </p>
          <Skeleton className="h-64 w-full" aria-hidden="true" />
        </>
      ) : isError || !data ? (
        <>
          <p role="alert">{m.recommendation.failed}</p>
          <Button variant="outline" className="mt-3" onClick={retry}>
            {m.common.retry}
          </Button>
        </>
      ) : (
        <CurrentRecommendation symbol={symbol} recommendation={data} onRetry={retry} />
      )}
    </CardSection>
  );
}

/** An analysis of the past, exactly as it was saved, with the card of that day. */
function PastAnalysis({ symbol, id }: { symbol: string; id: string }) {
  const { m } = useI18n();
  const { data, isPending, isError } = useQuery(reportHistoryQuery(symbol));
  if (isPending) return <Skeleton className="h-64 w-full" aria-hidden="true" />;
  const report = data?.find((r) => r.id === id);
  const back = (
    <Link
      to="."
      search={{}}
      className="inline-flex items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {m.fundamentals.backToLatest}
    </Link>
  );
  if (isError || !report)
    return (
      <div className="space-y-3">
        <p role="alert">{m.fundamentals.pastMissing}</p>
        {back}
      </div>
    );
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border border-dashed border-input px-3 py-2.5 text-sm">
        <p>{m.fundamentals.pastAnalysis(formatDateTime(report.date))}</p>
        {back}
      </div>
      <Report report={report} />
      <CardSection note={m.recommendation.stateOn(longDate(report.date))}>
        <PastRecommendation card={report.card} />
      </CardSection>
    </>
  );
}

function History({ symbol, latest }: { symbol: string; latest: string }) {
  const { m, lang } = useI18n();
  const { data, isPending, isError, refetch } = useQuery(reportHistoryQuery(symbol));
  if (isPending) return <Skeleton className="h-40 w-full" aria-hidden="true" />;
  if (isError)
    return (
      <div className="space-y-3">
        <p role="alert">{m.fundamentals.historyFailed}</p>
        <Button variant="outline" onClick={() => void refetch()}>
          {m.common.retry}
        </Button>
      </div>
    );
  return (
    <ul aria-label={m.fundamentals.tabHistory} className="divide-y border-y">
      {data.map((r) => (
        <li key={r.id}>
          <Link
            to="."
            search={r.id === latest ? {} : { fiche: r.id }}
            className="block py-4 transition-colors hover:bg-card focus-visible:bg-card"
          >
            <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <span className="font-semibold">
                {formatDateTime(r.date)}
                {r.id === latest && (
                  <span className="ml-2 rounded-md bg-secondary px-2 py-1 text-xs">
                    {m.fundamentals.latest}
                  </span>
                )}
              </span>
              {r.global === null ? (
                <span className="text-sm text-muted-foreground">{m.fundamentals.insufficient}</span>
              ) : (
                <Stars value={r.global} />
              )}
            </span>
            <span className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-muted-foreground sm:grid-cols-3">
              {CRITERIA.map((c) => (
                <span key={c}>
                  {m.fundamentals.criteria[c]}
                  {lang === "fr" ? " : " : ": "}
                  <span className="font-semibold text-foreground tabular-nums">
                    {r.scores[c].stars === null ? "–" : `${r.scores[c].stars}/5`}
                  </span>
                </span>
              ))}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Report({ report }: { report: SavedReport }) {
  const { m } = useI18n();
  const { comments, global } = report;
  return (
    <article>
      <section
        aria-label={m.fundamentals.global}
        className="mb-8 rounded-xl border bg-card p-4 md:p-6"
      >
        <h2 className="text-sm font-medium text-muted-foreground">{m.fundamentals.global}</h2>
        {global === null ? (
          <>
            <p className="mt-1 text-2xl font-bold">{m.fundamentals.insufficient}</p>
            <p className="mt-1 text-sm text-muted-foreground">{m.fundamentals.insufficientHint}</p>
          </>
        ) : (
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <Stars value={global} className="text-3xl" />
            <span className="text-2xl font-bold tabular-nums" aria-hidden="true">
              {formatNumber(global, 1)}/5
            </span>
          </p>
        )}
        {comments ? (
          <p className="mt-4 leading-relaxed" lang="fr">
            {comments.summary}
          </p>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">{m.fundamentals.noComments}</p>
        )}
        <Source source={report.source} />
        <WatchlistButton report={report} />
      </section>

      <ul className="divide-y border-y">
        {CRITERIA.map((criterion) => (
          <CriterionRow key={criterion} criterion={criterion} report={report} />
        ))}
      </ul>

      <footer className="mt-5 space-y-1 text-sm text-muted-foreground">
        <p>
          {m.fundamentals.dataDate(
            longDate(report.date),
            longDate(report.figuresAt),
            longDate(report.keptUntil),
          )}
        </p>
        {comments && <p>{m.fundamentals.aiNote}</p>}
      </footer>
    </article>
  );
}

/** Where the figures come from, and why they may need caution. */
function Source({ source }: { source: ReportSource }) {
  const { m, lang } = useI18n();
  const year = source.yearEnd?.slice(0, 4) ?? "";
  const label = {
    esef: m.fundamentals.annualReport(year),
    yahoo: m.fundamentals.yahoo(year),
    finnhub: "Finnhub",
  }[source.provider];
  return (
    <div className="mt-4 space-y-2 text-sm">
      <p>
        <span className="text-muted-foreground">
          {m.fundamentals.source}
          {lang === "fr" ? " : " : ": "}
        </span>
        {source.url ? (
          <a
            href={source.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium underline underline-offset-4"
          >
            {label}
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        ) : (
          <span className="font-medium">{label}</span>
        )}
      </p>
      {source.yearEnd && isOutdated(source.yearEnd) && <Caution>{m.fundamentals.outdated}</Caution>}
      {source.fallback && <Caution>{m.fundamentals.fallback}</Caution>}
    </div>
  );
}

function Caution({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 font-medium">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      {children}
    </p>
  );
}

function figureText(c: Criterion, { figures: f }: FundamentalReport, m: Messages["fundamentals"]) {
  if (c === "valuation" && f.loss) return m.loss;
  if (c === "debt" && f.negativeEbitda) return m.negativeEbitda;
  if (c === "dividend" && f.loss && f.paysDividend) return m.paidAtLoss;
  const value = f[FIGURE[c]];
  if (value === null) return null;
  return UNITS[c] === "%" ? formatPercent(value) : `${formatNumber(value, 1)} x`;
}

function CriterionRow({ criterion, report }: { criterion: Criterion; report: FundamentalReport }) {
  const { m, lang } = useI18n();
  const { yearEnd } = report.source;
  const score = report.scores[criterion];
  const figure = figureText(criterion, report, m.fundamentals);
  const comment = report.comments?.criteria[criterion];
  const change = criterion === "dividend" ? report.figures.dividendChange : null;
  return (
    <li className="py-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4">
        <h2 className="font-semibold">{m.fundamentals.criteria[criterion]}</h2>
        {score.stars === null ? (
          <span className="text-sm text-muted-foreground">{m.fundamentals.notRated}</span>
        ) : (
          <Stars value={score.stars} className="text-lg" />
        )}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {criterion === "valuation" && yearEnd
          ? m.fundamentals.perOfYear(yearEnd.slice(0, 4))
          : m.fundamentals.measures[criterion]}
        {figure && (
          <>
            {lang === "fr" ? " : " : ": "}
            <span className="font-semibold text-foreground tabular-nums">{figure}</span>
          </>
        )}
      </p>
      {change !== null && score.stars !== null && (
        <p className="mt-0.5 text-sm text-muted-foreground">
          {m.fundamentals.dividendChange(formatPercent(change, true))}
        </p>
      )}
      {score.stars === null ? (
        <p className="mt-2 text-sm">{m.fundamentals.reasons[score.reason]}</p>
      ) : (
        comment && (
          <p className="mt-2 text-sm leading-relaxed" lang="fr">
            {comment}
          </p>
        )
      )}
    </li>
  );
}

function WatchlistButton({ report }: { report: FundamentalReport }) {
  const { m } = useI18n();
  const queryClient = useQueryClient();
  const { data: watchlist } = useQuery(watchlistQuery);
  const symbol = plainSymbol(report.symbol);
  const known = watchlist?.some((w) => w.symbol === symbol && w.asset_type === "action");
  const add = useMutation({
    mutationFn: addToWatchlist,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: watchlistQuery.queryKey });
      toast.success(getMessages().watchlist.added(symbol));
    },
    onError: () => toast.error(getMessages().watchlist.failed),
  });
  return (
    <Button
      className="mt-5 w-full md:w-auto"
      variant={known ? "outline" : "default"}
      disabled={known !== false || add.isPending}
      onClick={() => add.mutate({ symbol, name: report.name.slice(0, 80), asset_type: "action" })}
    >
      {known ? <Check /> : <Plus />}
      {known ? m.fundamentals.inWatchlist : m.fundamentals.addToWatchlist}
    </Button>
  );
}
