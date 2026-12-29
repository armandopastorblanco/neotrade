import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Choice, TextField } from "@/components/fields";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { Button } from "@/components/ui/button";
import {
  addToWatchlist,
  removeFromWatchlist,
  watchlistQuery,
  type WatchlistItem,
} from "@/lib/data";
import { pageMeta } from "@/lib/page-meta";
import { ASSET_TYPES, labelOf, type AssetType } from "@/lib/trading";

export const Route = createFileRoute("/_authenticated/watchlist")({
  head: () => pageMeta("Watchlist", "Les actions, ETF et cryptos que vous surveillez."),
  loader: ({ context }) => context.queryClient.ensureQueryData(watchlistQuery),
  component: WatchlistPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const isDuplicate = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === "23505";

function WatchlistPage() {
  const { data: items } = useSuspenseQuery(watchlistQuery);
  const queryClient = useQueryClient();
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<AssetType>("action");
  const [error, setError] = useState<string>();
  const refresh = () => queryClient.invalidateQueries({ queryKey: watchlistQuery.queryKey });

  const add = useMutation({ mutationFn: addToWatchlist, onSuccess: refresh });
  const remove = useMutation({
    mutationFn: (item: WatchlistItem) => removeFromWatchlist(item.id),
    onSuccess: async (_, item) => {
      await refresh();
      toast(`${item.symbol} retiré de la watchlist`, {
        action: {
          label: "Annuler",
          onClick: () =>
            add.mutate(
              { symbol: item.symbol, name: item.name, asset_type: item.asset_type },
              { onError: () => toast.error(`${item.symbol} n'a pas pu être rétabli.`) },
            ),
        },
      });
    },
    onError: () => toast.error("La suppression a échoué. Réessayez."),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const clean = symbol.trim().toUpperCase();
    if (!clean) {
      setError("Indiquez un symbole.");
      return;
    }
    add.mutate(
      { symbol: clean, name: name.trim() || null, asset_type: type },
      {
        onSuccess: () => {
          setSymbol("");
          setName("");
          toast.success(`${clean} ajouté à la watchlist`);
        },
        onError: (e) =>
          setError(
            isDuplicate(e)
              ? `${clean} est déjà dans votre watchlist.`
              : "L'ajout a échoué. Réessayez.",
          ),
      },
    );
  }

  return (
    <>
      <PageHeader
        title="Watchlist"
        description="Une alerte s'affiche quand une opportunité concerne l'un de ces actifs."
      />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-10">
        <form
          onSubmit={submit}
          noValidate
          aria-label="Ajouter un actif"
          className="space-y-5 self-start rounded-xl border bg-card p-4 md:p-5"
        >
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4">
            <TextField
              label="Symbole"
              placeholder="BTC"
              maxLength={20}
              autoCapitalize="characters"
              autoComplete="off"
              value={symbol}
              onChange={(v) => {
                setSymbol(v);
                setError(undefined);
              }}
              error={error}
            />
            <TextField
              label="Nom (facultatif)"
              placeholder="Bitcoin"
              maxLength={80}
              autoComplete="off"
              value={name}
              onChange={setName}
            />
          </div>
          <Choice label="Type" options={ASSET_TYPES} value={type} onChange={setType} />
          <Button type="submit" className="w-full" disabled={add.isPending}>
            <Plus /> Ajouter
          </Button>
        </form>

        {items.length > 0 ? (
          <ul aria-label="Actifs suivis" className="divide-y self-start border-y">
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
                  {labelOf(ASSET_TYPES, item.asset_type)}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Retirer ${item.symbol}`}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(item)}
                >
                  <Trash2 className="text-muted-foreground" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="self-start text-muted-foreground">
            Votre watchlist est vide. Ajoutez un premier actif pour commencer.
          </p>
        )}
      </div>
    </>
  );
}
