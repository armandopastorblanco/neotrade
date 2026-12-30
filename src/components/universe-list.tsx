import { useMutation, useQueryClient, useSuspenseQueries, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { StockSearch } from "@/components/analysis-search";
import { ChartButton } from "@/components/chart-button";
import { Choice, TextField } from "@/components/fields";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  chartKey,
  isAdminQuery,
  opportunitiesQuery,
  removeUniverseStock,
  saveUniverseStock,
  universeQuery,
  type UniverseStock,
} from "@/lib/data";
import { finnhubSymbol, splitSymbol } from "@/lib/finnhub-symbol";
import { formatDate } from "@/lib/format";
import { fillLei } from "@/lib/fundamentals.functions";
import { getMessages, useI18n } from "@/lib/i18n";
import { BENCHMARKS, exchangeLabel, EXCHANGES } from "@/lib/scan/exchanges";
import { syncUniverseStock } from "@/lib/scan/scan.functions";
import { TRADINGVIEW_PATTERN, tradingViewSymbol } from "@/lib/tradingview";

type MarketKey = "us" | "europe";
type EditTarget = UniverseStock | { market: MarketKey } | null;

const MARKET_DEFAULTS: Record<MarketKey, { exchange: string; benchmark: string }> = {
  us: { exchange: "XNAS", benchmark: "S&P 500" },
  europe: { exchange: "XPAR", benchmark: "STOXX Europe 600" },
};

const isDuplicate = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === "23505";

export function UniverseList() {
  const { m } = useI18n();
  const [{ data: stocks }, { data: isAdmin }] = useSuspenseQueries({
    queries: [universeQuery, isAdminQuery],
  });
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: universeQuery.queryKey });
  const [editing, setEditing] = useState<EditTarget>(null);
  const [syncingIds, setSyncingIds] = useState<Set<string>>(() => new Set());

  const runSync = useServerFn(syncUniverseStock);
  const sync = useMutation({
    mutationFn: (stock: UniverseStock) => runSync({ data: { id: stock.id } }),
    onMutate: (stock) => {
      setSyncingIds((prev) => new Set(prev).add(stock.id));
    },
    onSuccess: async (result, stock) => {
      queryClient.removeQueries({ queryKey: chartKey });
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: opportunitiesQuery.queryKey }),
      ]);
      const texts = getMessages().universe;
      if (result.error) {
        toast.error(texts.problems[result.error] ?? texts.syncFailed(stock.symbol));
      } else if (result.signals > 0) {
        toast.success(texts.syncedWithSignal(stock.symbol));
      } else {
        toast.success(
          texts.synced(stock.symbol, result.lastBar ? formatDate(result.lastBar) : null),
        );
      }
    },
    onError: (_, stock) => toast.error(getMessages().universe.syncFailed(stock.symbol)),
    onSettled: (_, __, stock) => {
      setSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(stock.id);
        return next;
      });
    },
  });

  const restore = useMutation({ mutationFn: saveUniverseStock, onSuccess: refresh });
  const remove = useMutation({
    mutationFn: (stock: UniverseStock) => removeUniverseStock(stock.id),
    onSuccess: async (_, stock) => {
      await refresh();
      const { symbol, name, exchange, currency, benchmark, asset_type, lei } = stock;
      const { symbole_tradingview } = stock;
      toast(getMessages().universe.removed(symbol), {
        action: {
          label: getMessages().common.cancel,
          onClick: () =>
            restore.mutate(
              {
                id: null,
                values: {
                  symbol,
                  name,
                  exchange,
                  currency,
                  benchmark,
                  asset_type,
                  lei,
                  symbole_tradingview,
                },
              },
              { onError: () => toast.error(getMessages().universe.restoreFailed(symbol)) },
            ),
        },
      });
    },
    onError: () => toast.error(getMessages().common.deleteFailed),
  });

  const groups = [
    {
      market: "us" as const,
      label: m.universe.us,
      list: stocks.filter((s) => s.currency === "USD"),
    },
    {
      market: "europe" as const,
      label: m.universe.europe,
      list: stocks.filter((s) => s.currency !== "USD"),
    },
  ];

  return (
    <>
      <p className="mb-6 max-w-prose text-sm text-muted-foreground">
        {m.universe.description} {!isAdmin && m.universe.readOnly}
      </p>
      {stocks.length === 0 && <p className="mb-6 text-muted-foreground">{m.universe.empty}</p>}
      <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
        {groups.map((group) => {
          const title = group.label(group.list.length);
          return (
            <section key={group.market} aria-label={title} className="min-w-0">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="font-semibold">{title}</h2>
                {isAdmin && (
                  <Button
                    size="sm"
                    aria-label={m.universe.addToMarket(title)}
                    onClick={() => setEditing({ market: group.market })}
                  >
                    <Plus /> {m.universe.addShort}
                  </Button>
                )}
              </div>
              <ul className="divide-y border-y">
                {group.list.map((stock) => {
                  const isSyncing = syncingIds.has(stock.id);
                  return (
                    <li
                      key={stock.id}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate">
                          <span className="font-bold">{stock.symbol}</span> {stock.name}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {stock.asset_type === "etf" && `${m.assetType.etf}, `}
                          {exchangeLabel(stock.exchange)}, {stock.currency}, {stock.benchmark}
                        </p>
                        {stock.symbole_tradingview && (
                          <p className="truncate text-xs text-muted-foreground">
                            TradingView {stock.symbole_tradingview}
                          </p>
                        )}
                        {stock.lei && (
                          <p className="text-xs text-muted-foreground">LEI {stock.lei}</p>
                        )}
                        {stock.last_error ? (
                          <p className="text-sm text-loss">
                            {m.universe.problems[stock.last_error] ?? m.universe.failed}
                          </p>
                        ) : (
                          stock.last_bar_on && (
                            <p className="text-xs text-muted-foreground">
                              {m.universe.readOn(formatDate(stock.last_bar_on))}
                            </p>
                          )
                        )}
                      </div>
                      <div className="flex items-center">
                        <ChartButton
                          iconOnly
                          stock={{
                            symbol: finnhubSymbol(stock.symbol, stock.exchange),
                            name: stock.name,
                            type: stock.asset_type === "etf" ? "etf" : "action",
                            currency: stock.currency,
                          }}
                        />
                        {isAdmin && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={m.universe.sync(stock.symbol)}
                              title={m.universe.sync(stock.symbol)}
                              disabled={isSyncing}
                              onClick={() => sync.mutate(stock)}
                              className="px-2 text-muted-foreground"
                            >
                              <RefreshCw className={isSyncing ? "animate-spin text-primary" : ""} />
                              <span className="sr-only sm:not-sr-only">{m.universe.syncShort}</span>
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={m.universe.edit(stock.symbol)}
                              onClick={() => setEditing(stock)}
                            >
                              <Pencil className="text-muted-foreground" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={m.universe.remove(stock.symbol)}
                              disabled={remove.isPending}
                              onClick={() => remove.mutate(stock)}
                            >
                              <Trash2 className="text-muted-foreground" />
                            </Button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing && "id" in editing ? m.universe.editTitle(editing.symbol) : m.universe.add}
            </DialogTitle>
            <DialogDescription>{m.universe.help}</DialogDescription>
          </DialogHeader>
          {editing && (
            <StockForm
              stock={"id" in editing ? editing : null}
              market={"market" in editing ? editing.market : undefined}
              onDone={() => setEditing(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function StockForm({
  stock,
  market,
  onDone,
}: {
  stock: UniverseStock | null;
  market?: MarketKey | undefined;
  onDone: () => void;
}) {
  const { m } = useI18n();
  const queryClient = useQueryClient();
  const { data: listedStocks } = useSuspenseQuery(universeQuery);
  const defaults = MARKET_DEFAULTS[market ?? "us"];
  const [symbol, setSymbol] = useState(stock?.symbol ?? "");
  const [name, setName] = useState(stock?.name ?? "");
  const [exchange, setExchange] = useState(stock?.exchange ?? defaults.exchange);
  const [benchmark, setBenchmark] = useState(stock?.benchmark ?? defaults.benchmark);
  const [type, setType] = useState<"action" | "etf">(
    stock?.asset_type === "etf" ? "etf" : "action",
  );
  const cleanSymbol = symbol.trim().toUpperCase();
  const defaultChart = cleanSymbol && tradingViewSymbol(cleanSymbol, exchange);
  /** Null while it follows the symbol and the exchange. */
  const [chart, setChart] = useState<string | null>(() => {
    const saved = stock?.symbole_tradingview ?? null;
    return stock && saved === tradingViewSymbol(stock.symbol, stock.exchange) ? null : saved;
  });
  const [errors, setErrors] = useState<{ symbol?: string; name?: string; chart?: string }>({});
  const currency = EXCHANGES[exchange]?.currency ?? stock?.currency ?? "EUR";

  const findLei = useServerFn(fillLei);
  const save = useMutation({
    mutationFn: saveUniverseStock,
    onSuccess: async (id, { values }) => {
      const refresh = () => queryClient.invalidateQueries({ queryKey: universeQuery.queryKey });
      queryClient.removeQueries({ queryKey: chartKey });
      await refresh();
      toast.success(getMessages().universe.saved(values.symbol));
      onDone();
      if (values.currency === "USD" || values.lei) return;
      // The search can be slow, so the form does not wait for it.
      try {
        if ((await findLei({ data: { id } })).found) await refresh();
      } catch (error) {
        console.error(error); // The next analysis of this stock looks again.
      }
    },
    onError: (error) => {
      const texts = getMessages().universe;
      if (isDuplicate(error)) setErrors({ symbol: texts.duplicate });
      else toast.error(texts.failed);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const badSymbol = !/^[A-Z0-9.-]{1,20}$/.test(cleanSymbol);
    // An emptied field means the default again.
    const chartSymbol = chart?.trim().toUpperCase() || defaultChart;
    const badChart = !badSymbol && !TRADINGVIEW_PATTERN.test(chartSymbol);
    setErrors({
      ...(badSymbol && { symbol: m.universe.badSymbol }),
      ...(!name.trim() && { name: m.universe.needName }),
      ...(badChart && { chart: m.universe.badTradingView }),
    });
    if (badSymbol || badChart || !name.trim()) return;
    // The LEI belongs to one company: another name or symbol needs a new search.
    const isSameListing = stock?.symbol === cleanSymbol && stock.exchange === exchange;
    const isSameStock = isSameListing && stock.name === name.trim();
    save.mutate({
      id: stock?.id ?? null,
      isSameListing,
      values: {
        symbol: cleanSymbol,
        name: name.trim(),
        exchange,
        currency,
        benchmark,
        asset_type: type,
        lei: isSameStock ? stock.lei : null,
        symbole_tradingview: chartSymbol,
      },
    });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4">
        <TextField
          label={m.universe.symbol}
          maxLength={20}
          autoCapitalize="characters"
          autoComplete="off"
          value={symbol}
          onChange={setSymbol}
          error={errors.symbol}
        />
        <div className="space-y-2">
          <Label htmlFor="universe-name">{m.universe.name}</Label>
          <StockSearch
            id="universe-name"
            inputLabel={m.universe.name}
            value={name}
            onValueChange={setName}
            onSelect={(match) => {
              const listed = splitSymbol(match.symbol);
              const known = listedStocks.find(
                (s) => finnhubSymbol(s.symbol, s.exchange) === match.symbol,
              );
              const nextExchange = known?.exchange ?? listed?.exchange ?? defaults.exchange;
              setSymbol(known?.symbol ?? listed?.symbol ?? match.symbol);
              setName(match.name);
              setType(known?.asset_type === "etf" ? "etf" : "action");
              setExchange(nextExchange);
              setBenchmark(
                known?.benchmark ?? EXCHANGES[nextExchange]?.benchmark ?? defaults.benchmark,
              );
              setChart(null);
              setErrors({});
            }}
          />
          {errors.name && <p className="text-sm text-loss">{errors.name}</p>}
        </div>
      </div>
      <Choice
        label={m.universe.type}
        options={["action", "etf"]}
        labels={m.assetType}
        value={type}
        onChange={setType}
      />
      <div className="space-y-2">
        <Label htmlFor="place">{m.universe.exchange}</Label>
        <Select
          value={exchange}
          onValueChange={(code) => {
            setExchange(code);
            const next = EXCHANGES[code];
            if (next && next.currency !== currency) setBenchmark(next.benchmark);
          }}
        >
          <SelectTrigger id="place">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(EXCHANGES).map(([code, e]) => (
              <SelectItem key={code} value={code}>
                {e.label} ({e.currency})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="indice">{m.universe.benchmark}</Label>
        <Select value={benchmark} onValueChange={setBenchmark}>
          <SelectTrigger id="indice">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.keys(BENCHMARKS).map((index) => (
              <SelectItem key={index} value={index}>
                {index}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <TextField
        label={m.universe.tradingView}
        hint={m.universe.tradingViewHint}
        maxLength={51}
        autoCapitalize="characters"
        autoComplete="off"
        value={chart ?? defaultChart}
        onChange={setChart}
        error={errors.chart}
      />
      <Button type="submit" className="w-full" disabled={save.isPending}>
        {save.isPending ? m.common.saving : m.common.save}
      </Button>
    </form>
  );
}
