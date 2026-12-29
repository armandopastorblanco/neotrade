import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import type { AssetType, Direction, Emotion, OpportunityStatus } from "@/lib/trading";

// The database checks these columns, so the narrower types hold for every row read here.
export type Opportunity = Omit<Tables<"opportunities">, "asset_type" | "direction"> & {
  asset_type: AssetType;
  direction: Direction;
  status: OpportunityStatus;
};
export type WatchlistItem = Omit<Tables<"watchlist">, "asset_type"> & { asset_type: AssetType };
export type Trade = Omit<Tables<"trades">, "direction" | "emotion"> & {
  direction: Direction;
  emotion: Emotion;
};
export type Settings = Pick<Tables<"settings">, "capital" | "risk_percent" | "currency">;
export type TradeInput = Omit<TablesInsert<"trades">, "id" | "user_id" | "created_at">;

const DEFAULT_SETTINGS: Settings = { capital: 0, risk_percent: 1, currency: "EUR" };

export const opportunitiesQuery = queryOptions({
  queryKey: ["opportunities"],
  queryFn: async (): Promise<Opportunity[]> => {
    // Row-level security returns only the signed-in user's own status rows.
    const { data, error } = await supabase
      .from("opportunities")
      .select("*, opportunity_statuses(status)")
      .order("published_on", { ascending: false })
      .order("id")
      .limit(300);
    if (error) throw error;
    return data.map(({ opportunity_statuses, ...row }) => ({
      ...row,
      asset_type: row.asset_type as AssetType,
      direction: row.direction as Direction,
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
      .select("capital, risk_percent, currency")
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

export async function saveSettings(input: Settings) {
  const { error } = await supabase.from("settings").upsert(input, { onConflict: "user_id" });
  if (error) throw error;
}
