import { useMutation, useQueryClient, useSuspenseQueries } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  ChartNoAxesColumn,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { AnalysisSearch, StockSearch } from "@/components/analysis-search";
import { ChartButton } from "@/components/chart-button";
import { Choice, TextField } from "@/components/fields";
import { PreselectionStatus } from "@/components/preselection-status";
import {
  preselectionQuery,
  referencesQuery,
  referenceRequestsQuery,
} from "@/lib/preselection-data";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { Stars } from "@/components/stars";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UniverseList } from "@/components/universe-list";
import {
  addToWatchlist,
  isAdminQuery,
  latestReportsQuery,
  removeFromWatchlist,
  universeQuery,
  watchlistQuery,
  type WatchlistItem,
} from "@/lib/data";
import { formatDate, formatNumber } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { ASSET_TYPES, type AssetType } from "@/lib/trading";
import {
  analysisSymbol,
  arrangeWatchlist,
  scoreTrend,
  WATCHLIST_SORTS,
  type LatestReport,
} from "@/lib/watchlist-view";

export const Route = createFileRoute("/_authenticated/watchlist")({
  validateSearch: z.object({
    liste: z.string().default("actifs").catch("actifs"),
    tri: z.string().optional().catch(undefined),
    ordre: z.string().optional().catch(undefined),
    note: z.number().optional().catch(undefined),
  }),
  head: () => pageMeta("watchlist"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(preselectionQuery),
      queryClient.ensureQueryData(referencesQuery),
      queryClient.ensureQueryData(referenceRequestsQuery),
      queryClient.ensureQueryData(watchlistQuery),
      queryClient.ensureQueryData(universeQuery),
      queryClient.ensureQueryData(isAdminQuery),
      queryClient.ensureQueryData(latestReportsQuery),
    ]),
  component: WatchlistPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

/** Lowest scores the filter offers. */
const MINIMUMS = [2, 2.5, 3, 3.5, 4, 4.5];

const isDuplicate = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === "23505";

function WatchlistPage() {
  const { m } = useI18n();
  const { liste } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <>
      <PageHeader title={m.nav.watchlist} />
      <Tabs
        value={liste === "univers" ? "univers" : "actifs"}
        onValueChange={(value) =>
          void navigate({ to: ".", search: (prev) => ({ ...prev, liste: value }) })
        }
      >
        <TabsList className="grid h-12 w-full grid-cols-2 md:inline-grid md:h-11 md:w-auto">
          <TabsTrigger value="actifs" className="h-full min-w-0 px-2 md:px-5">
            {m.watchlist.tabMine}
          </TabsTrigger>
          <TabsTrigger value="univers" className="h-full min-w-0 px-2 md:px-5">
            {m.watchlist.tabUniverse}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="actifs" className="mt-5">
          <WatchedAssets />
        </TabsContent>
        <TabsContent value="univers" className="mt-5">
          <PreselectionStatus />
          <UniverseList />
        </TabsContent>
      </Tabs>
      <AnalysisSearch />
    </>
  );
}

function WatchedAssets() {
  const { m } = useI18n();
  const [{ data: items }, { data: reports }, { data: universe }] = useSuspenseQueries({
    queries: [watchlistQuery, latestReportsQuery, universeQuery],
  });
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const sort = WATCHLIST_SORTS.find((value) => value === search.tri) ?? "added";
  const ascending = search.ordre === "asc";
  const minimum = MINIMUMS.find((value) => value === search.note) ?? 0;
  const rows = arrangeWatchlist(
    items.map((item) => {
      // Funds and cryptocurrencies have no accounts to analyse.
      const analysis =
        item.asset_type === "action" ? analysisSymbol(item, reports, universe) : null;
      return {
        ...item,
        analysis,
        chart:
          item.asset_type === "etf"
            ? analysisSymbol(item, [], universe)
            : (analysis ?? item.symbol),
        report: reports.find((r) => r.symbol === analysis) ?? null,
      };
    }),
    sort,
    ascending,
    minimum,
  );
  const queryClient = useQueryClient();
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<AssetType>("action");
  const [error, setError] = useState<"missing" | "duplicate" | "failed">();
  const refresh = () => queryClient.invalidateQueries({ queryKey: watchlistQuery.queryKey });

  const add = useMutation({ mutationFn: addToWatchlist, onSuccess: refresh });
  const remove = useMutation({
    mutationFn: (item: WatchlistItem) => removeFromWatchlist(item.id),
    onSuccess: async (_, item) => {
      await refresh();
      toast(getMessages().watchlist.removed(item.symbol), {
        action: {
          label: getMessages().common.cancel,
          onClick: () =>
            add.mutate(
              { symbol: item.symbol, name: item.name, asset_type: item.asset_type },
              { onError: () => toast.error(getMessages().watchlist.restoreFailed(item.symbol)) },
            ),
        },
      });
    },
    onError: () => toast.error(getMessages().common.deleteFailed),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const clean = symbol.trim().toUpperCase();
    if (!clean) {
      setError("missing");
      return;
    }
    add.mutate(
      { symbol: clean, name: name.trim() || null, asset_type: type },
      {
        onSuccess: () => {
          setSymbol("");
          setName("");
          toast.success(m.watchlist.added(clean));
        },
        onError: (e) => setError(isDuplicate(e) ? "duplicate" : "failed"),
      },
    );
  }

  return (
    <>
      <p className="mb-6 text-sm text-muted-foreground">{m.watchlist.description}</p>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-10">
        <form
          onSubmit={submit}
          noValidate
          aria-label={m.watchlist.formLabel}
          className="space-y-5 self-start rounded-xl border bg-card p-4 md:p-5"
        >
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4">
            <TextField
              label={m.watchlist.symbol}
              placeholder="BTC"
              maxLength={20}
              autoCapitalize="characters"
              autoComplete="off"
              value={symbol}
              onChange={(v) => {
                setSymbol(v);
                setError(undefined);
              }}
              error={error && m.watchlist[error]}
            />
            <div className="space-y-2">
              <Label htmlFor="watchlist-name">{m.watchlist.name}</Label>
              <StockSearch
                id="watchlist-name"
                inputLabel={m.watchlist.name}
                value={name}
                onValueChange={setName}
                onSelect={(match) => {
                  setName(match.name);
                  setSymbol(match.symbol);
                  setType("action");
                  setError(undefined);
                }}
              />
            </div>
          </div>
          <Choice
            label={m.watchlist.type}
            options={ASSET_TYPES}
            labels={m.assetType}
            value={type}
            onChange={setType}
          />
          <Button type="submit" className="w-full" disabled={add.isPending}>
            <Plus /> {m.watchlist.add}
          </Button>
        </form>

        {items.length > 0 ? (
          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1 basis-36 space-y-1.5">
                <span id="watchlist-sort" className="text-sm font-medium">
                  {m.watchlist.sortBy}
                </span>
                <Select
                  value={sort}
                  onValueChange={(tri) =>
                    void navigate({
                      to: ".",
                      search: ({ ordre: _, ...prev }) => ({ ...prev, tri }),
                    })
                  }
                >
                  <SelectTrigger aria-labelledby="watchlist-sort">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WATCHLIST_SORTS.map((value) => (
                      <SelectItem key={value} value={value}>
                        {m.watchlist.sortOptions[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                variant="outline"
                size="icon"
                aria-label={ascending ? m.watchlist.ascending : m.watchlist.descending}
                title={ascending ? m.watchlist.ascending : m.watchlist.descending}
                onClick={() =>
                  void navigate({
                    to: ".",
                    search: (prev) => ({ ...prev, ordre: ascending ? "desc" : "asc" }),
                  })
                }
              >
                {ascending ? <ArrowUpWideNarrow /> : <ArrowDownWideNarrow />}
              </Button>
              <div className="min-w-0 flex-1 basis-36 space-y-1.5">
                <span id="watchlist-minimum" className="text-sm font-medium">
                  {m.watchlist.minimum}
                </span>
                <Select
                  value={String(minimum)}
                  onValueChange={(value) =>
                    void navigate({
                      to: ".",
                      search: ({ note: _, ...prev }) =>
                        value === "0" ? prev : { ...prev, note: Number(value) },
                    })
                  }
                >
                  <SelectTrigger aria-labelledby="watchlist-minimum">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">{m.watchlist.anyScore}</SelectItem>
                    {MINIMUMS.map((value) => (
                      <SelectItem key={value} value={String(value)}>
                        {m.watchlist.atLeast(formatNumber(value, 1))}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {rows.length === 0 && <p className="text-muted-foreground">{m.watchlist.noneAbove}</p>}
            <ul aria-label={m.watchlist.listLabel} className="divide-y border-y empty:hidden">
              {rows.map((item) => (
                <li
                  key={item.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    {item.analysis ? (
                      <Link
                        to="/analyse/$symbol"
                        params={{ symbol: item.analysis }}
                        className="block rounded-sm underline-offset-4 hover:underline"
                      >
                        <Title item={item} />
                      </Link>
                    ) : (
                      <Title item={item} />
                    )}
                    {item.report && <LastScore report={item.report} />}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <ChartButton
                        size="sm"
                        stock={{
                          symbol: item.chart,
                          name: item.name,
                          type: item.asset_type,
                          currency: null,
                        }}
                      />
                      {!item.report && item.analysis && (
                        <Button asChild size="sm" variant="outline">
                          <Link
                            to="/analyse/$symbol"
                            params={{ symbol: item.analysis }}
                            aria-label={m.watchlist.analyseLabel(item.symbol)}
                          >
                            <ChartNoAxesColumn /> {m.watchlist.analyse}
                          </Link>
                        </Button>
                      )}
                    </div>
                  </div>
                  <span className="rounded-md bg-secondary px-2 py-1 text-xs font-semibold">
                    {m.assetType[item.asset_type]}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={m.watchlist.remove(item.symbol)}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(item)}
                  >
                    <Trash2 className="text-muted-foreground" />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="self-start text-muted-foreground">{m.watchlist.empty}</p>
        )}
      </div>
    </>
  );
}

function Title({ item }: { item: Pick<WatchlistItem, "symbol" | "name"> }) {
  return (
    <>
      <span className="block truncate font-bold">{item.symbol}</span>
      {item.name && (
        <span className="block truncate text-sm text-muted-foreground">{item.name}</span>
      )}
    </>
  );
}

/** Score of the latest analysis, its date, and which way it went since the one before. */
function LastScore({ report }: { report: LatestReport }) {
  const { m } = useI18n();
  const trend = scoreTrend(report);
  const previous = formatNumber(report.previousScore ?? 0, 1);
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {report.score === null ? (
        <span className="text-muted-foreground">{m.fundamentals.insufficient}</span>
      ) : (
        <Stars value={report.score} />
      )}
      {trend && (
        <span role="img" aria-label={m.watchlist.trend[trend](previous)}>
          {trend === "up" ? (
            <TrendingUp className="size-4 text-gain" aria-hidden="true" />
          ) : (
            <TrendingDown className="size-4 text-loss" aria-hidden="true" />
          )}
        </span>
      )}
      <span className="text-muted-foreground">
        {formatDate(new Date(report.date).toLocaleDateString("sv-SE"))}
      </span>
    </p>
  );
}
