import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { AnalysisSearch } from "@/components/analysis-search";
import { Choice, TextField } from "@/components/fields";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UniverseList } from "@/components/universe-list";
import {
  addToWatchlist,
  isAdminQuery,
  removeFromWatchlist,
  universeQuery,
  watchlistQuery,
  type WatchlistItem,
} from "@/lib/data";
import { getMessages, useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { ASSET_TYPES, type AssetType } from "@/lib/trading";

export const Route = createFileRoute("/_authenticated/watchlist")({
  validateSearch: z.object({ liste: z.string().default("actifs").catch("actifs") }),
  head: () => pageMeta("watchlist"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(watchlistQuery),
      queryClient.ensureQueryData(universeQuery),
      queryClient.ensureQueryData(isAdminQuery),
    ]),
  component: WatchlistPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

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
        onValueChange={(value) => void navigate({ to: ".", search: { liste: value } })}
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
          <UniverseList />
        </TabsContent>
      </Tabs>
      <AnalysisSearch />
    </>
  );
}

function WatchedAssets() {
  const { m } = useI18n();
  const { data: items } = useSuspenseQuery(watchlistQuery);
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
            <TextField
              label={m.watchlist.name}
              placeholder="Bitcoin"
              maxLength={80}
              autoComplete="off"
              value={name}
              onChange={setName}
            />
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
          <ul aria-label={m.watchlist.listLabel} className="divide-y self-start border-y">
            {items.map((item) => (
              <li
                key={item.id}
                className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold">{item.symbol}</p>
                  {item.name && (
                    <p className="truncate text-sm text-muted-foreground">{item.name}</p>
                  )}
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
        ) : (
          <p className="self-start text-muted-foreground">{m.watchlist.empty}</p>
        )}
      </div>
    </>
  );
}
