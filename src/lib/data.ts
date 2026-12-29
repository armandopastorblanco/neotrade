import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables, TablesInsert } from "@/integrations/supabase/types";
import { getLang, isLang, isLangPending, markLangPending, setLang, type Lang } from "@/lib/i18n";
import { changedFields, readPreferences, type Preferences } from "@/lib/preferences";
import type { CloseReason } from "@/lib/scan/indicators";
import { sectorOf, type Sector } from "@/lib/sectors";
import type { AssetType, Direction, Emotion, OpportunityStatus, SignalType } from "@/lib/trading";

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
  "symbol" | "name" | "exchange" | "currency" | "benchmark" | "asset_type"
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

export async function saveUniverseStock(input: { id: string | null; values: UniverseInput }) {
  // The last reading belongs to the previous symbol, so a change clears it.
  const { error } = input.id
    ? await supabase
        .from("universe")
        .update({ ...input.values, last_error: null, last_bar_on: null })
        .eq("id", input.id)
        .select("id")
        .single()
    : await supabase.from("universe").insert(input.values);
  if (error) throw error;
}

export async function removeUniverseStock(id: string) {
  const { error } = await supabase.from("universe").delete().eq("id", id);
  if (error) throw error;
}

/** How much of `to` one unit of `from` buys, from the central banks' daily rates. Null offline. */
export const exchangeRateQuery = (from: string, to: string) =>
  queryOptions({
    queryKey: ["exchange-rate", from, to],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<number | null> => {
      if (from === to) return 1;
      try {
        const response = await fetch(
          `https://api.frankfurter.dev/v2/rates?base=${from}&quotes=${to}`,
          { signal: AbortSignal.timeout(5000) },
        );
        const rates: unknown = await response.json();
        const rate: unknown = Array.isArray(rates) ? rates[0]?.rate : null;
        return typeof rate === "number" && rate > 0 ? rate : null;
      } catch (error) {
        console.error(error); // The calculator then asks for the rate.
        return null;
      }
    },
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
