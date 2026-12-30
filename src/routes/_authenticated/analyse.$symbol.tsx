import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Check, ExternalLink, Plus, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { Stars } from "@/components/stars";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isOutdated } from "@/lib/annual-figures";
import { addToWatchlist, watchlistQuery } from "@/lib/data";
import { plainSymbol } from "@/lib/finnhub-symbol";
import { formatNumber, formatPercent } from "@/lib/format";
import {
  CRITERIA,
  FIGURE,
  UNITS,
  type Criterion,
  type FundamentalReport,
  type ReportSource,
} from "@/lib/fundamentals";
import { getFundamentalReport } from "@/lib/fundamentals.functions";
import { getLocale, getMessages, useI18n, type Messages } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";

export const Route = createFileRoute("/_authenticated/analyse/$symbol")({
  head: () => pageMeta("analysis"),
  component: AnalysisPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function AnalysisPage() {
  const { m } = useI18n();
  const symbol = Route.useParams().symbol.toUpperCase();
  const load = useServerFn(getFundamentalReport);
  // Not a loader: the first reading takes a while, and the page says what it is doing.
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["fundamental-report", symbol],
    queryFn: () => load({ data: { symbol } }),
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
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
  if (isError || !data || data.error || !("report" in data)) {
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
  return <Report report={data.report} />;
}

function Report({ report }: { report: FundamentalReport }) {
  const { m } = useI18n();
  const { comments, global } = report;
  const longDate = (iso: string) =>
    new Date(iso).toLocaleDateString(getLocale(), {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  return (
    <article className="max-w-3xl">
      <PageHeader
        title={report.name}
        description={[report.symbol, report.sector].filter(Boolean).join(", ")}
      />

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
        <p>{m.fundamentals.dataDate(longDate(report.date), longDate(report.keptUntil))}</p>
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
