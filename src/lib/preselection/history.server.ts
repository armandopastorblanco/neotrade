import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { parisNow } from "@/lib/format";
import { groupedDay, referencePage, splitPage, splitHistory } from "./massive.server";
const dayBefore = (day: string) => new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);
export async function ingestion(market: string) {
  const { data, error } = await supabaseAdmin
    .from("market_ingestion")
    .select("*")
    .eq("market", market)
    .single();
  if (error) throw error;
  return data;
}
export async function recordFailure(market: string, reason: string) {
  const { error } = await supabaseAdmin
    .from("market_ingestion")
    .update({ state: "failed", reason, updated_at: new Date().toISOString() })
    .eq("market", market);
  if (error) throw error;
}
/** A Supabase error is a plain object: String() turns it into "[object Object]". */
function describe(failure: unknown): string {
  if (failure instanceof Error) return failure.message;
  try {
    return JSON.stringify(failure);
  } catch {
    return String(failure);
  }
}
async function refreshReferencesOnce() {
  const state = await ingestion("us");
  if (state.reference_at && Date.now() - Date.parse(state.reference_at) < 7 * 86400000) return;
  const checked = new Date().toISOString();
  let path: string | null = "/v3/reference/tickers?market=stocks&type=CS&active=true&limit=1000";
  for (let page = 0; path && page < 20; page += 1) {
    const answer = await referencePage(path);
    const rows = answer.rows
      .filter((r) => ["XNAS", "XNYS"].includes(r.primary_exchange) && r.type === "CS")
      .map((r) => ({
        symbol: r.ticker,
        exchange: r.primary_exchange,
        name: r.name,
        type: r.type,
        active: r.active,
        checked_at: checked,
      }));
    if (rows.length) {
      const saved = await supabaseAdmin
        .from("market_reference")
        .upsert(rows, { onConflict: "exchange,symbol" });
      if (saved.error) throw saved.error;
    }
    path = answer.next;
  }
  if (path) throw new Error("Reference pagination incomplete");
  const retired = await supabaseAdmin
    .from("market_reference")
    .update({ active: false })
    .lt("checked_at", checked);
  if (retired.error) throw retired.error;
  const saved = await supabaseAdmin
    .from("market_ingestion")
    .update({ reference_at: checked })
    .eq("market", "us");
  if (saved.error) throw saved.error;
}
export async function refreshReferences() {
  try {
    await refreshReferencesOnce();
  } catch (failure) {
    console.error("US reference refresh failed:", describe(failure));
    throw failure;
  }
}
/** Ten calendar dates per operation; checkpoint only after the complete date is persisted. */
export async function fillHistory() {
  let state = await ingestion("us");
  const today = parisNow().day;
  if (!state.reference_at) return { complete: false, sessions: state.sessions };
  if (state.sessions >= 300) return { complete: true, sessions: state.sessions };
  let cursor = state.cursor ?? dayBefore(today);
  for (let n = 0; n < 10 && state.sessions < 300; n += 1) {
    const weekend = [0, 6].includes(new Date(cursor).getUTCDay());
    if (!weekend) {
      const answer = await groupedDay(cursor);
      if (answer.rows.length > 0) {
        const saved = await supabaseAdmin.rpc("ingest_grouped_day", {
          _date: cursor,
          _rows: answer.rows,
        });
        if (saved.error) throw saved.error;
        if (saved.data === 0) throw new Error("No eligible US reference stocks");
        state = await ingestion("us");
      }
    }
    cursor = dayBefore(cursor);
    const saved = await supabaseAdmin
      .from("market_ingestion")
      .update({
        sessions: state.sessions,
        cursor,
        oldest_on: state.oldest_on,
        latest_on: state.latest_on,
        state: state.sessions >= 300 ? "ready" : "loading",
        reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq("market", "us");
    if (saved.error) throw saved.error;
  }
  return { complete: state.sessions >= 300, sessions: state.sessions };
}
export async function latestUS() {
  const state = await ingestion("us");
  if (state.sessions < 300 || !state.latest_on) return;
  const until = dayBefore(parisNow().day);
  let day = new Date(Date.parse(state.latest_on) + 86400000).toISOString().slice(0, 10);
  for (let n = 0; day <= until && n < 20; n += 1) {
    if (![0, 6].includes(new Date(day).getUTCDay())) {
      const answer = await groupedDay(day);
      if (answer.rows.length) {
        const saved = await supabaseAdmin.rpc("ingest_grouped_day", {
          _date: day,
          _rows: answer.rows,
        });
        if (saved.error) throw saved.error;
        const done = await supabaseAdmin
          .from("market_ingestion")
          .update({
            latest_on: day,
            state: "ready",
            reason: null,
            updated_at: new Date().toISOString(),
          })
          .eq("market", "us");
        if (done.error) throw done.error;
      }
    }
    day = new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10);
  }
}
export async function splitsToRefresh() {
  const state = await ingestion("us");
  if (state.sessions < 300) return [];
  const since = state.oldest_on ?? new Date(Date.now() - 8 * 86400000).toISOString().slice(0, 10);
  let path: string | undefined;
  for (let n = 0; n < 5; n += 1) {
    const answer = await splitPage(since, path);
    if (answer.rows.length) {
      const saved = await supabaseAdmin.from("market_splits").upsert(
        answer.rows.map((s) => ({ id: s.id, symbol: s.ticker, execution_on: s.execution_date })),
        { onConflict: "id", ignoreDuplicates: true },
      );
      if (saved.error) throw saved.error;
    }
    if (!answer.next) break;
    path = answer.next;
    if (n === 4) throw new Error("Splits pagination incomplete");
  }
  const { data, error } = await supabaseAdmin
    .from("market_splits")
    .select("id,symbol")
    .is("refreshed_at", null)
    .lte("execution_on", parisNow().day)
    .order("id")
    .limit(20);
  if (error) throw error;
  return data;
}
export async function refreshSplit(row: { id: string; symbol: string }) {
  const state = await ingestion("us");
  const refs = await supabaseAdmin
    .from("market_reference")
    .select("exchange")
    .eq("symbol", row.symbol)
    .eq("active", true);
  if (refs.error) throw refs.error;
  if (refs.data.length && state.oldest_on && state.latest_on) {
    const bars = await splitHistory(row.symbol, state.oldest_on, state.latest_on);
    if (!bars.length) throw new Error("Split history unavailable");
    for (const ref of refs.data) {
      const saved = await supabaseAdmin.from("market_history").upsert(
        bars.map((b) => ({ market: "us", symbol: row.symbol, exchange: ref.exchange, ...b })),
        { onConflict: "market,exchange,symbol,date" },
      );
      if (saved.error) throw saved.error;
    }
  }
  const done = await supabaseAdmin
    .from("market_splits")
    .update({ refreshed_at: new Date().toISOString() })
    .eq("id", row.id);
  if (done.error) throw done.error;
}
