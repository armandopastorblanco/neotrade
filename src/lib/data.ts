import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables, TablesInsert } from "@/integrations/supabase/types";
import { readDailyRates, readExchangeRate } from "@/lib/exchange-rate";
import { getLang, isLang, isLangPending, markLangPending, setLang, type Lang } from "@/lib/i18n";
import { changedFields, readPreferences, type Preferences } from "@/lib/preferences";
import { isSameCompany } from "@/lib/company-name";
import { finnhubSymbol } from "@/lib/finnhub-symbol";
import { readReport, type SavedReport } from "@/lib/fundamentals-history";
import type { OrderStatus, OrderType } from "@/lib/orders";
import { titleKey, type Movement } from "@/lib/portfolio/compute";
import { isHeld } from "@/lib/portfolio/held";
import { analysisSchema, syncReportSchema, type Source } from "@/lib/portfolio/report";
import {
  isActiveSale,
  saleCategory,
  saleSignalsSchema,
  type SaleAnswer,
  type SaleCategory,
  type SaleSignal,
} from "@/lib/sales";
import { ratingOf } from "@/lib/scan/evaluate";
import type { CloseReason } from "@/lib/scan/indicators";
import { readFacts } from "@/lib/scan/market-data";
import type { Listing } from "@/lib/scan/recommendation";
import { sectorOf, type Sector } from "@/lib/sectors";
import {
  journalHoldings,
  type AssetType,
  type Direction,
  type Emotion,
  type Holding,
  type OpportunityStatus,
  type SignalType,
} from "@/lib/trading";
import type { LatestReport } from "@/lib/watchlist-view";

// The database checks these columns, so the narrower types hold for every row read here.
export type Opportunity = Omit<
  Tables<"opportunities">,
  "asset_type" | "direction" | "signal_type" | "close_reason"
> & {
  asset_type: AssetType;
  direction: Direction;
  signal_type: SignalType | null;
  close_reason: CloseReason | "retire" | null;
  status: OpportunityStatus;
};
export type WatchlistItem = Omit<Tables<"watchlist">, "asset_type"> & { asset_type: AssetType };
export type Trade = Omit<Tables<"trades">, "direction" | "emotion"> & {
  direction: Direction;
  emotion: Emotion;
};
export type Settings = Preferences & { language: string | null; version: number };
export type TradeInput = Omit<TablesInsert<"trades">, "id" | "user_id" | "created_at">;

export const opportunitiesQuery = queryOptions({
  queryKey: ["opportunities"],
  queryFn: async (): Promise<Opportunity[]> => {
    // Row-level security returns only the signed-in user's own status rows.
    const [active, closed, scanned, settings] = await Promise.all([
      supabase
        .from("opportunities")
        .select("*, opportunity_statuses(status)")
        .is("closed_on", null)
        .order("published_on", { ascending: false })
        .order("id")
        .limit(300),
      // A finished signal stays visible only to the person who follows it.
      supabase
        .from("opportunities")
        .select("*, opportunity_statuses!inner(status)")
        .not("closed_on", "is", null)
        .eq("opportunity_statuses.status", "suivie")
        .order("closed_on", { ascending: false })
        .order("id")
        .limit(50),
      supabase.from("opportunities").select("id").not("signal_type", "is", null).limit(1),
      supabase.from("settings").select("min_stars").maybeSingle(),
    ]);
    if (active.error) throw active.error;
    if (closed.error) throw closed.error;
    if (scanned.error) throw scanned.error;
    if (settings.error) throw settings.error;
    const minStars = settings.data?.min_stars ?? 0;
    // Made-up stock examples leave as soon as the scan has found a real signal.
    const hideExamples = scanned.data.length > 0;
    return [...active.data, ...closed.data]
      .filter((o) => !(hideExamples && o.is_demo && o.asset_type !== "crypto"))
      .map(({ opportunity_statuses, ...row }) => ({
        ...row,
        asset_type: row.asset_type as AssetType,
        direction: row.direction as Direction,
        signal_type: row.signal_type as Opportunity["signal_type"],
        close_reason: row.close_reason as Opportunity["close_reason"],
        status: (opportunity_statuses[0]?.status ?? "nouvelle") as OpportunityStatus,
      }))
      .filter((o) => o.status === "suivie" || (o.fundamental_score ?? minStars) >= minStars);
  },
});

export const watchlistQuery = queryOptions({
  queryKey: ["watchlist"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("watchlist")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1000);
    if (error) throw error;
    return data as WatchlistItem[];
  },
});

export const tradesQuery = queryOptions({
  queryKey: ["trades"],
  queryFn: async () => {
    // Statistics need every trade, and one response is capped, so read page after page.
    const rows: Trade[] = [];
    for (;;) {
      const { data, error, count } = await supabase
        .from("trades")
        .select("*", { count: "exact" })
        .order("opened_on", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id")
        .range(rows.length, rows.length + 999);
      if (error) throw error;
      rows.push(...(data as Trade[]));
      if (data.length === 0 || rows.length >= (count ?? 0)) return rows;
    }
  },
});

export const settingsQuery = queryOptions({
  queryKey: ["settings"],
  queryFn: async (): Promise<Settings> => {
    const read = () => supabase.from("settings").select("*").maybeSingle();
    let { data, error } = await read();
    if (!error && !data) {
      // The scan and the history need a row for everyone: the database fills in the defaults.
      const created = await supabase
        .from("settings")
        .upsert({ currency: "EUR" }, { onConflict: "user_id", ignoreDuplicates: true });
      if (created.error) throw created.error;
      ({ data, error } = await read());
    }
    if (error) throw error;
    if (!data) throw new Error("The settings could not be created.");
    return { ...readPreferences(data), language: data.language, version: data.version };
  },
});

/** Sector of each symbol the scan has read. */
export const sectorsQuery = queryOptions({
  queryKey: ["sectors"],
  queryFn: async (): Promise<Record<string, Sector>> => {
    const { data, error } = await supabase
      .from("market_data")
      .select("symbol, industry")
      .not("industry", "is", null)
      .order("symbol")
      .order("exchange")
      .limit(1000);
    if (error) throw error;
    return Object.fromEntries(
      data.flatMap((row) => {
        const sector = sectorOf(row.industry);
        return sector ? [[row.symbol, sector]] : [];
      }),
    );
  },
});

/** Latest analysis of each stock, whatever its age. */
export const latestReportsQuery = queryOptions({
  queryKey: ["fundamental-reports", "latest"],
  queryFn: async (): Promise<LatestReport[]> => {
    const { data, error } = await supabase
      .from("latest_fundamental_reports")
      .select("symbol, name, global_score, previous_score, created_at")
      .order("created_at", { ascending: false })
      .order("symbol")
      .limit(1000);
    if (error) throw error;
    // The columns of a view are typed as optional, but none of these three can be empty.
    return data.map((row) => ({
      symbol: row.symbol ?? "",
      name: row.name ?? "",
      score: row.global_score,
      previousScore: row.previous_score,
      date: row.created_at ?? "",
    }));
  },
});

const HISTORY_PAGE = 200;

/** Past analyses of one stock, latest first. */
export const reportHistoryQuery = (symbol: string) =>
  queryOptions({
    queryKey: ["fundamental-reports", "history", symbol],
    queryFn: async (): Promise<SavedReport[]> => {
      const { data, error } = await supabase
        .from("fundamental_reports")
        .select("*")
        .eq("symbol", symbol)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(HISTORY_PAGE);
      if (error) throw error;
      return data.flatMap((row) => readReport(row) ?? []);
    },
  });

/** Stocks whose next signal the person asked to hear about. */
export const signalAlertsQuery = queryOptions({
  queryKey: ["signal-alerts"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("signal_alerts")
      .select("symbol, exchange")
      .order("created_at")
      .limit(1000);
    if (error) throw error;
    return data;
  },
});

export async function setSignalAlert({ listing, on }: { listing: Listing; on: boolean }) {
  const { symbol, exchange, name } = listing;
  const { error } = on
    ? await supabase
        .from("signal_alerts")
        .upsert(
          { symbol, exchange, name },
          { onConflict: "user_id,symbol,exchange", ignoreDuplicates: true },
        )
    : await supabase.from("signal_alerts").delete().eq("symbol", symbol).eq("exchange", exchange);
  if (error) throw error;
}

export async function setOpportunityStatus(input: { id: string; status: OpportunityStatus }) {
  const { error } = await supabase
    .from("opportunity_statuses")
    .upsert(
      { opportunity_id: input.id, status: input.status, updated_at: new Date().toISOString() },
      { onConflict: "user_id,opportunity_id" },
    );
  if (error) throw error;
}

export async function addToWatchlist(input: {
  symbol: string;
  name: string | null;
  asset_type: AssetType;
}) {
  const { error } = await supabase.from("watchlist").insert(input);
  if (error) throw error;
}

export async function removeFromWatchlist(id: string) {
  const { error } = await supabase.from("watchlist").delete().eq("id", id);
  if (error) throw error;
}

export async function saveTrade({ id, values }: { id: string | null; values: TradeInput }) {
  const { error } = id
    ? await supabase.from("trades").update(values).eq("id", id)
    : await supabase.from("trades").insert(values);
  if (error) throw error;
}

export async function deleteTrade(id: string) {
  const { error } = await supabase.from("trades").delete().eq("id", id);
  if (error) throw error;
}

/** Sends only what changed, so that two open pages do not undo each other. Returns the version. */
export async function saveSettings({ before, after }: { before: Preferences; after: Preferences }) {
  const changes = Object.fromEntries(changedFields(before, after).map((key) => [key, after[key]]));
  const { data, error } = await supabase
    .from("settings")
    .update(changes as Partial<Omit<Preferences, "fundamental_grid">> & { fundamental_grid?: Json })
    .gte("version", 1)
    .select("version")
    .single(); // Fails when the change was refused, instead of passing in silence.
  if (error) throw error;
  return data.version;
}

/** Whether the signed-in user may change what the shared scan reads. */
export const isAdminQuery = queryOptions({
  queryKey: ["is-admin"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("user_roles")
      .select("role")
      .eq("role", "admin")
      .limit(1);
    if (error) throw error;
    return data.length > 0;
  },
});

export type UniverseStock = Tables<"universe">;
export type UniverseInput = Pick<
  UniverseStock,
  | "symbol"
  | "name"
  | "exchange"
  | "currency"
  | "benchmark"
  | "asset_type"
  | "lei"
  | "symbole_tradingview"
>;

export const universeQuery = queryOptions({
  queryKey: ["universe"],
  queryFn: async (): Promise<UniverseStock[]> => {
    const { data, error } = await supabase
      .from("universe")
      .select("*")
      .order("name")
      .order("id")
      .limit(1000);
    if (error) throw error;
    return data;
  },
});

/** Saves a stock and returns its id. */
export async function saveUniverseStock(input: {
  id: string | null;
  values: UniverseInput;
  /** The same stock on the same market: what the last scan said of it still holds. */
  isSameListing?: boolean;
}) {
  const { data, error } = input.id
    ? await supabase
        .from("universe")
        .update({
          ...input.values,
          ...(!input.isSameListing && { last_error: null, last_bar_on: null }),
        })
        .eq("id", input.id)
        .select("id")
        .single()
    : await supabase.from("universe").insert(input.values).select("id").single();
  if (error) throw error;
  return data.id;
}

export async function removeUniverseStock(id: string) {
  const { error } = await supabase.from("universe").delete().eq("id", id);
  if (error) throw error;
}

export type PortfolioMovement = Movement & {
  id: string;
  type: string;
  raw: string;
  source: Source;
  note: string;
  fees: number | null;
};
export type TickerMapping = Omit<Tables<"ticker_mapping">, "user_id" | "closes" | "sector"> & {
  sector: Sector | null;
};

/** Everything the portfolio page shows. The server alone writes these tables. */
export const portfolioQuery = queryOptions({
  queryKey: ["portfolio"],
  queryFn: async () => {
    const [sync, mappings, snapshots, sheet] = await Promise.all([
      supabase
        .from("portfolio_sync")
        .select(
          "attempted_at, synced_at, sheet_synced_at, csv_imported_at, error, error_detail, report, usd_rate, valued_at, quotes_updated_at, quotes_report, analysis, analysis_at, sales_checked_at, sales_unread",
        )
        .maybeSingle(),
      supabase
        .from("ticker_mapping")
        .select(
          "ticker, currency, symbol, name, imported_name, isin, sector, last_price, priced_at, quote_checked_at, quote_failed, quote_market_open, created_at, updated_at",
        )
        .order("ticker")
        .order("currency")
        .limit(1000),
      supabase
        .from("portfolio_snapshots")
        .select("week_on, value_eur, net_deposits_eur, rebuilt")
        // Newest first, so that a very long history only loses its oldest weeks.
        .order("week_on", { ascending: false })
        .limit(1000),
      // The address itself is out of reach of the browser.
      supabase.from("portfolio_sheets").select("connected_at").maybeSingle(),
    ]);
    if (sync.error) throw sync.error;
    if (mappings.error) throw mappings.error;
    if (snapshots.error) throw snapshots.error;
    if (sheet.error) throw sheet.error;
    const movements: PortfolioMovement[] = [];
    for (;;) {
      const { data, error } = await supabase
        .from("portfolio_movements")
        .select(
          "id, occurred_at, ticker, type, kind, quantity, price, amount, currency, fx_rate, issues, raw, source, note, fees",
        )
        .order("occurred_at")
        .order("id")
        .range(movements.length, movements.length + 999);
      if (error) throw error;
      if (data.length === 0) break;
      movements.push(...(data as PortfolioMovement[]));
    }
    return {
      sync: sync.data && {
        ...sync.data,
        report: syncReportSchema.safeParse(sync.data.report).data ?? null,
        analysis: analysisSchema.safeParse(sync.data.analysis).data ?? null,
      },
      mappings: mappings.data as TickerMapping[],
      snapshots: snapshots.data.reverse(),
      /** Day the person connected a Google Sheet, null without one. */
      sheetConnectedAt: sheet.data?.connected_at ?? null,
      movements,
    };
  },
});

/** Charts depend on the settings, the portfolio and the scanned list: one key to refresh them. */
export const chartKey = ["chart"] as const;

/** Stops and targets typed on held stocks, with the opening day of the position they are for. */
export const positionLevelsQuery = queryOptions({
  queryKey: ["position-levels"],
  queryFn: async () => {
    const [stops, targets] = await Promise.all([
      supabase.from("position_stops").select("ticker, currency, opened_on, stop_price").limit(1000),
      supabase
        .from("position_targets")
        .select("ticker, currency, opened_on, target_price")
        .limit(1000),
    ]);
    if (stops.error) throw stops.error;
    if (targets.error) throw targets.error;
    return { stops: stops.data, targets: targets.data };
  },
});

export type PositionLevels = Awaited<ReturnType<NonNullable<typeof positionLevelsQuery.queryFn>>>;

/** Saves the stop or the target of a position, or removes it when the price is null. */
export async function savePositionLevel({
  kind,
  position: { ticker, currency, openedOn },
  price,
}: {
  kind: "stop" | "target";
  position: { ticker: string; currency: string; openedOn: string };
  price: number | null;
}) {
  const row = { ticker, currency, opened_on: openedOn, updated_at: new Date().toISOString() };
  const options = { onConflict: "user_id,ticker,currency" };
  if (kind === "target") {
    // An empty target stays saved: the one of the opportunity must not come back on its own.
    const { error } = await supabase
      .from("position_targets")
      .upsert({ ...row, target_price: price }, options);
    if (error) throw error;
    return;
  }
  const { error } =
    price === null
      ? await supabase.from("position_stops").delete().eq("ticker", ticker).eq("currency", currency)
      : await supabase.from("position_stops").upsert({ ...row, stop_price: price }, options);
  if (error) throw error;
}

export interface HeldStock {
  ticker: string;
  symbol: string | null;
  name: string | null;
  sector: Sector | null;
  valueEur: number | null;
  currency: string;
  quantity: number;
  averageCost: number;
  openedOn: string;
  trailingStop: number | null;
}

/** What the other pages need to know about the portfolio. */
export const holdingsQuery = queryOptions({
  queryKey: ["holdings"],
  queryFn: async () => {
    const [sync, positions] = await Promise.all([
      supabase.from("portfolio_sync").select("synced_at, total_eur").maybeSingle(),
      supabase
        .from("portfolio_positions")
        .select(
          "ticker, symbol, name, sector, value_eur, currency, quantity, average_cost, opened_on, trailing_stop",
        )
        .order("ticker")
        .order("currency")
        .limit(1000),
    ]);
    if (sync.error) throw sync.error;
    if (positions.error) throw positions.error;
    return {
      /** Null while nothing has been imported: the journal then stands for the portfolio. */
      syncedAt: sync.data?.synced_at ?? null,
      /** Last complete value. The capital of the settings follows it. */
      totalEur: sync.data?.total_eur ?? null,
      stocks: positions.data.map((p): HeldStock => ({
        ticker: p.ticker,
        symbol: p.symbol,
        name: p.name,
        sector: p.sector as Sector | null,
        valueEur: p.value_eur,
        currency: p.currency,
        quantity: p.quantity,
        averageCost: p.average_cost,
        openedOn: p.opened_on,
        trailingStop: p.trailing_stop,
      })),
    };
  },
});
export type Holdings = Awaited<ReturnType<NonNullable<typeof holdingsQuery.queryFn>>>;

/** The positions the limits apply to: the real ones, or the journal's without a portfolio. */
export function limitHoldings(
  { syncedAt, totalEur, stocks }: Pick<Holdings, "syncedAt" | "totalEur" | "stocks">,
  trades: Trade[],
  sectors: Record<string, Sector>,
  capital: number,
): Holding[] {
  if (!syncedAt) return journalHoldings(trades, sectors, capital);
  return stocks.map((s) => ({
    sector: s.sector,
    share: totalEur && s.valueEur !== null ? (s.valueEur / totalEur) * 100 : null,
    date: syncedAt.slice(0, 10),
  }));
}

/** Star rating of each held stock that has one, by title: latest report first, then the scan. */
export const holdingRatingsQuery = queryOptions({
  queryKey: ["holding-ratings"],
  queryFn: async (): Promise<Record<string, { stars: number; symbol: string }>> => {
    const [positions, reports, universe, facts, settings] = await Promise.all([
      supabase.from("portfolio_positions").select("ticker, currency, symbol, name").limit(1000),
      supabase
        .from("latest_fundamental_reports")
        .select("symbol, name, global_score")
        .not("global_score", "is", null)
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase.from("universe").select("symbol, name, exchange, asset_type").limit(1000),
      supabase
        .from("market_data")
        .select("symbol, exchange, industry, market_cap, figures")
        .not("figures", "is", null)
        .limit(1000),
      supabase.from("settings").select("*").maybeSingle(),
    ]);
    for (const { error } of [positions, reports, universe, facts, settings]) if (error) throw error;
    const preferences = settings.data && readPreferences(settings.data);
    const ratings: Record<string, { stars: number; symbol: string }> = {};
    for (const p of positions.data ?? []) {
      if (!p.symbol) continue;
      const report = reports.data?.find(
        (r) =>
          r.symbol === p.symbol ||
          (r.name !== null && p.name !== null && isSameCompany(r.name, p.name)),
      );
      if (report?.symbol && report.global_score !== null) {
        ratings[titleKey(p)] = { stars: report.global_score, symbol: report.symbol };
        continue;
      }
      const stock = universe.data?.find((s) => isHeld(s, [p]));
      const data =
        stock &&
        facts.data?.find((d) => d.symbol === stock.symbol && d.exchange === stock.exchange);
      const stars =
        stock && data && preferences ? ratingOf(readFacts(stock, data), preferences) : null;
      if (stock && stars !== null)
        ratings[titleKey(p)] = { stars, symbol: finnhubSymbol(stock.symbol, stock.exchange) };
    }
    return ratings;
  },
});

export type SaleCard = Omit<
  Tables<"sell_cards">,
  "user_id" | "signals" | "answer" | "created_at" | "updated_at"
> & { signals: SaleSignal[]; answer: SaleAnswer | null; active: boolean; category: SaleCategory };

/** Reasons to sell the held stocks: protection first, then the latest. Sold ones are left out. */
export const salesQuery = queryOptions({
  queryKey: ["sales"],
  queryFn: async (): Promise<SaleCard[]> => {
    const { data, error } = await supabase
      .from("sell_cards")
      .select("*")
      .order("published_on", { ascending: false })
      .order("name")
      .order("id")
      .limit(1000);
    if (error) throw error;
    const rank = (card: SaleCard) =>
      (card.active ? 0 : 2) + (card.category === "protection" ? 0 : 1);
    return data
      .map((row): SaleCard => {
        const { user_id: _u, created_at: _c, updated_at: _d, ...card } = row;
        const signals = saleSignalsSchema.safeParse(row.signals).data ?? [];
        const kinds = signals.map((s) => s.kind);
        return {
          ...card,
          signals,
          answer: row.answer as SaleAnswer | null,
          active: isActiveSale({ kinds, answered_kinds: row.answered_kinds }),
          category: saleCategory(kinds),
        };
      })
      .filter((card) => card.signals.length > 0 && (card.active || card.answer !== "vendue"))
      .sort((a, b) => rank(a) - rank(b));
  },
});

/** Ignores the signals the card shows today, or brings them back. */
export async function ignoreSale({ card, ignored }: { card: SaleCard; ignored: boolean }) {
  const { error } = await supabase
    .from("sell_cards")
    .update({
      answer: ignored ? "ignoree" : null,
      answered_kinds: ignored ? card.signals.map((s) => s.kind) : [],
    })
    .eq("id", card.id)
    .select("id")
    .single();
  if (error) throw error;
}

export type OrderTicket = Omit<
  Tables<"order_tickets">,
  "user_id" | "direction" | "order_type" | "status"
> & { direction: Direction; order_type: OrderType; status: OrderStatus };
export type OrderInput = Omit<
  TablesInsert<"order_tickets">,
  "id" | "user_id" | "created_at" | "updated_at"
>;

/** Orders the owner types at the broker, latest first, and the movements that executed them. */
export const ordersQuery = queryOptions({
  queryKey: ["orders"],
  queryFn: async () => {
    const [tickets, executions] = await Promise.all([
      supabase
        .from("order_tickets")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id")
        .limit(1000),
      supabase
        .from("order_executions")
        .select("movement_id, ticket_id")
        .order("created_at", { ascending: false })
        .order("movement_id")
        .limit(1000),
    ]);
    if (tickets.error) throw tickets.error;
    if (executions.error) throw executions.error;
    return {
      tickets: tickets.data.map(({ user_id: _u, ...row }) => row as OrderTicket),
      executions: executions.data,
    };
  },
});

export async function createOrders(values: OrderInput[]) {
  const { error } = await supabase.from("order_tickets").insert(values);
  if (error) throw error;
}

/** Changes an order, unless a sync or another page moved it on in the meantime. */
export async function updateOrder({
  order,
  changes,
}: {
  order: Pick<OrderTicket, "id" | "status">;
  changes: Partial<OrderInput>;
}) {
  const { error } = await supabase
    .from("order_tickets")
    .update({ ...changes, updated_at: new Date().toISOString() })
    .eq("id", order.id)
    .eq("status", order.status)
    .select("id")
    .single();
  if (error) throw error;
}

export async function deleteOrder(id: string) {
  const { error } = await supabase
    .from("order_tickets")
    .delete()
    .eq("id", id)
    .eq("status", "brouillon");
  if (error) throw error;
}

/** After a sync or an association, every page that uses the portfolio reads it again. */
export const refreshPortfolio = (queryClient: QueryClient) =>
  Promise.all(
    [
      portfolioQuery.queryKey,
      holdingsQuery.queryKey,
      holdingRatingsQuery.queryKey,
      settingsQuery.queryKey,
      // A sync also confirms orders, which follow opportunities and move stops and targets.
      ordersQuery.queryKey,
      salesQuery.queryKey,
      opportunitiesQuery.queryKey,
      positionLevelsQuery.queryKey,
      chartKey,
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );

/** What the administrator sets for everyone. */
export const appSettingsQuery = queryOptions({
  queryKey: ["app-settings"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("app_settings")
      .select("sheet_template_url")
      .maybeSingle();
    if (error) throw error;
    return { sheetTemplateUrl: data?.sheet_template_url ?? null };
  },
});

export async function saveSheetTemplate(sheet_template_url: string | null) {
  const { error } = await supabase
    .from("app_settings")
    .update({ sheet_template_url, updated_at: new Date().toISOString() })
    .eq("id", true)
    .select("id")
    .single(); // Fails when the change was refused, instead of passing in silence.
  if (error) throw error;
}

/** The central banks' rate of a day, or the last one before it. */
export const dayRateQuery = (from: string, to: string, day: string) =>
  queryOptions({
    queryKey: ["day-rate", from, to, day],
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => (await readDailyRates(from, to, day))?.(day) ?? null,
  });

/** The calculator asks for the rate when this one is null. */
export const exchangeRateQuery = (from: string, to: string) =>
  queryOptions({
    queryKey: ["exchange-rate", from, to],
    staleTime: 60 * 60 * 1000,
    queryFn: () => readExchangeRate(from, to),
  });

/** Signed out, the choice waits on the device and reaches the account at the next sign-in. */
export async function saveLanguage(queryClient: QueryClient, language: Lang) {
  markLangPending(true);
  queryClient.setQueryData(settingsQuery.queryKey, (s) => s && { ...s, language });
  const { data } = await supabase.auth.getSession();
  if (!data.session) return;
  const { error } = await supabase.from("settings").upsert({ language }, { onConflict: "user_id" });
  if (error) throw error;
  if (getLang() === language) markLangPending(false);
}

/** Brings the account's language to this device, or sends a choice made while signed out. */
export async function syncLanguage(queryClient: QueryClient) {
  try {
    if (isLangPending()) {
      await saveLanguage(queryClient, getLang());
      return;
    }
    const { language } = await queryClient.ensureQueryData(settingsQuery);
    if (isLang(language) && language !== getLang()) setLang(language);
  } catch (error) {
    console.error(error); // The page still opens, in the language already on this device.
  }
}
