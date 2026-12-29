import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import { getLang, isLang, isLangPending, markLangPending, setLang, type Lang } from "@/lib/i18n";
import { readGrid, type Grid } from "@/lib/fundamentals";
import type { CloseReason } from "@/lib/scan/indicators";
import { DEFAULT_RULES, type RuleSettings } from "@/lib/scan/rules";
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
export type Settings = Pick<
  Tables<"settings">,
  "capital" | "risk_percent" | "currency" | "language"
>;
export type TradeInput = Omit<TablesInsert<"trades">, "id" | "user_id" | "created_at">;

const DEFAULT_SETTINGS: Settings = { capital: 0, risk_percent: 1, currency: "EUR", language: null };

export const opportunitiesQuery = queryOptions({
  queryKey: ["opportunities"],
  queryFn: async (): Promise<Opportunity[]> => {
    // Row-level security returns only the signed-in user's own status rows.
    const [active, closed, scanned] = await Promise.all([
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
    ]);
    if (active.error) throw active.error;
    if (closed.error) throw closed.error;
    if (scanned.error) throw scanned.error;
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
      }));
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
    const { data, error } = await supabase
      .from("settings")
      .select("capital, risk_percent, currency, language")
      .maybeSingle();
    if (error) throw error;
    return data ?? DEFAULT_SETTINGS;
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

export async function saveSettings(input: Omit<Settings, "language">) {
  const { error } = await supabase.from("settings").upsert(input, { onConflict: "user_id" });
  if (error) throw error;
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
  "symbol" | "name" | "exchange" | "currency" | "benchmark"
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

export const scanSettingsQuery = queryOptions({
  queryKey: ["scan-settings"],
  queryFn: async (): Promise<RuleSettings> => {
    const { data, error } = await supabase.from("scan_settings").select("*").maybeSingle();
    if (error) throw error;
    if (!data) return DEFAULT_RULES;
    const { id: _id, updated_at: _updated, ...rules } = data;
    return rules;
  },
});

export async function saveScanSettings(input: RuleSettings) {
  const { error } = await supabase
    .from("scan_settings")
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq("id", true)
    .select("id")
    .single(); // Fails when the change was refused, instead of passing in silence.
  if (error) throw error;
}

export const gridQuery = queryOptions({
  queryKey: ["fundamental-grid"],
  queryFn: async (): Promise<Grid> => {
    const { data, error } = await supabase
      .from("settings")
      .select("fundamental_grid")
      .maybeSingle();
    if (error) throw error;
    return readGrid(data?.fundamental_grid);
  },
});

export async function saveGrid(fundamental_grid: Grid) {
  const { error } = await supabase
    .from("settings")
    .upsert({ fundamental_grid }, { onConflict: "user_id" });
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

/** Thesis and horizon in the current language, or in French when not translated. */
export function opportunityText(o: Opportunity, lang: Lang): { thesis: string; horizon: string } {
  if (lang === "en") return { thesis: o.thesis_en ?? o.thesis, horizon: o.horizon_en ?? o.horizon };
  if (lang === "es") return { thesis: o.thesis_es ?? o.thesis, horizon: o.horizon_es ?? o.horizon };
  return { thesis: o.thesis, horizon: o.horizon };
}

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
