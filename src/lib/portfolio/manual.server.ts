import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { readDailyRates } from "@/lib/exchange-rate";
import { parisNow } from "@/lib/format";
import {
  confirmOrders,
  executeTicket,
  isWaitingFor,
  refreshExecutions,
  ticketsOf,
} from "@/lib/orders.server";
import { titleKey } from "@/lib/portfolio/compute";
import { manualRow, type ManualMovement } from "@/lib/portfolio/manual";
import { withDayRates } from "@/lib/portfolio/model";
import {
  addTicker,
  loadMappings,
  loadMovements,
  refreshPrices,
  revalue,
} from "@/lib/portfolio/sync.server";

export type ManualFailure =
  /** After today. */
  | "future"
  /** The movement or its order is no longer there, or cannot be changed. */
  | "gone"
  | "taken"
  | "unknown"
  | "currency"
  | "price";

/** Everything but the sell signals, which the page asks for next. */
async function recompute(userId: string, since: string, ticketIds: string[] = []) {
  const movements = await loadMovements(userId);
  await refreshPrices(userId, movements, { onlyMissing: true });
  const done = await revalue(userId, since);
  await refreshExecutions(userId, ticketIds, movements);
  if (!done) return;
  await confirmOrders(userId, movements);
  const { error } = await supabaseAdmin
    .from("portfolio_sync")
    .update({ synced_at: new Date().toISOString() })
    .eq("user_id", userId);
  if (error) throw error;
}

/** Only a movement typed by hand, and only its owner's. */
async function readManual(userId: string, id: string) {
  const { data, error } = await supabaseAdmin
    .from("portfolio_movements")
    .select("occurred_at")
    .eq("id", id)
    .eq("user_id", userId)
    .eq("source", "manuel")
    .maybeSingle();
  if (error) throw error;
  return data && { day: data.occurred_at?.slice(0, 10) ?? "9999" };
}

/** Finds the code of the chosen stock, and associates a code never seen before. */
async function resolveTicker(
  userId: string,
  { ticker, symbol, currency }: ManualMovement,
  row: ReturnType<typeof manualRow>,
): Promise<{ ticker: string | null; error: ManualFailure | null }> {
  if (!row.ticker || !ticker) return { ticker: null, error: null };
  const mappings = await loadMappings(userId);
  const own = mappings.find((m) => titleKey(m) === titleKey({ ticker, currency }));
  if (!symbol) {
    if (!own) {
      const { error } = await supabaseAdmin
        .from("ticker_mapping")
        .insert({ user_id: userId, ticker, currency });
      if (error) throw error;
    }
    return { ticker, error: null };
  }
  // Already known under the broker's code: one stock keeps one position.
  const known = mappings.find((m) => m.symbol === symbol && m.currency === currency);
  if (known) return { ticker: known.ticker, error: null };
  const { error } = await addTicker(userId, { ticker, currency }, symbol, row);
  return { ticker, error };
}

export async function saveManual(
  userId: string,
  input: ManualMovement,
): Promise<{ error: ManualFailure | null }> {
  if (input.day > parisNow().day) return { error: "future" };
  const before = input.id ? await readManual(userId, input.id) : null;
  if (input.id && !before) return { error: "gone" };
  let row = manualRow(input);
  if (input.ticketId && !(await isWaitingFor(userId, input.ticketId, row)))
    return { error: "gone" };
  if (row.fx_rate === null) {
    const rateOn = await readDailyRates("EUR", "USD", input.day);
    if (rateOn) row = withDayRates([row], rateOn)[0] ?? row;
  }
  // The first movement opens the portfolio.
  const opened = await supabaseAdmin
    .from("portfolio_sync")
    .upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
  if (opened.error) throw opened.error;
  const title = await resolveTicker(userId, input, row);
  if (title.error) return { error: title.error };

  const values = { ...row, ticker: title.ticker };
  let id = input.id;
  let ticketIds: string[] = [];
  if (id) {
    const { data, error } = await supabaseAdmin
      .from("portfolio_movements")
      .update(values)
      .eq("id", id)
      .eq("user_id", userId)
      .eq("source", "manuel")
      .select("id");
    if (error) throw error;
    if (data.length === 0) return { error: "gone" };
    ticketIds = await ticketsOf(userId, [id]);
  } else {
    const { data, error } = await supabaseAdmin
      .from("portfolio_movements")
      .insert({
        ...values,
        user_id: userId,
        source: "manuel",
        fingerprint: `manuel:${crypto.randomUUID()}`,
      })
      .select("id")
      .single();
    if (error) throw error;
    id = data.id;
  }
  if (input.ticketId) {
    const linked = await executeTicket(userId, input.ticketId, id, await loadMovements(userId));
    if (linked.error) return linked;
  }
  await recompute(userId, [input.day, before?.day ?? "9999"].sort()[0] ?? input.day, ticketIds);
  return { error: null };
}

export async function deleteManual(
  userId: string,
  id: string,
): Promise<{ error: ManualFailure | null }> {
  const before = await readManual(userId, id);
  if (!before) return { error: "gone" };
  const ticketIds = await ticketsOf(userId, [id]);
  const { error } = await supabaseAdmin
    .from("portfolio_movements")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .eq("source", "manuel");
  if (error) throw error;
  await recompute(userId, before.day, ticketIds);
  return { error: null };
}
