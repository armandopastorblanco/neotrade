import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isSameCompany } from "@/lib/company-name";
import { splitSymbol, finnhubSymbol } from "@/lib/finnhub-symbol";
import { fetchYahooBars } from "@/lib/scan/daily-bars.server";
import { EXCHANGES } from "@/lib/scan/exchanges";
import { searchListings } from "@/lib/yahoo.server";
import { ingestion } from "./history.server";

export async function referenceRequests() {
  const { data, error } = await supabaseAdmin
    .from("reference_requests")
    .select("id,name,expected_exchange,source")
    .eq("state", "pending")
    .order("id")
    .limit(40);
  if (error) throw error;
  const groups = [];
  for (let i = 0; i < data.length; i += 10)
    groups.push({ id: String(i), rows: data.slice(i, i + 10) });
  return groups;
}
export async function verifyReference(
  stock: { symbol: string; exchange: string; name: string },
  source: string | null = null,
) {
  if (EXCHANGES[stock.exchange]?.currency !== "EUR") return { error: "market" as const };
  const answer = await fetchYahooBars(
    { symbol: finnhubSymbol(stock.symbol, stock.exchange), currency: "EUR" },
    300,
    new Date(),
  );
  if ("error" in answer) return { error: answer.error };
  if (!answer.name || !isSameCompany(stock.name, answer.name)) return { error: "name" as const };
  const saved = await supabaseAdmin
    .from("reference_universe")
    .upsert(
      {
        ...stock,
        name: answer.name,
        currency: "EUR",
        benchmark: "STOXX Europe 600",
        source,
        verified_at: new Date().toISOString(),
      },
      { onConflict: "exchange,symbol" },
    );
  if (saved.error) throw saved.error;
  const history = await supabaseAdmin.from("market_history").upsert(
    answer.bars.map((b) => ({
      market: "europe",
      symbol: stock.symbol,
      exchange: stock.exchange,
      ...b,
    })),
    { onConflict: "market,exchange,symbol,date" },
  );
  if (history.error) throw history.error;
  return { error: null };
}
export async function verifyRequests(group: Awaited<ReturnType<typeof referenceRequests>>[number]) {
  for (const row of group.rows) {
    let reason: string | null = "symbol";
    try {
      const listings = await searchListings(row.name);
      for (const listing of listings) {
        const stock = splitSymbol(listing.symbol);
        if (
          !stock ||
          (row.expected_exchange && stock.exchange !== row.expected_exchange) ||
          EXCHANGES[stock.exchange]?.currency !== "EUR" ||
          !isSameCompany(row.name, listing.name)
        )
          continue;
        const result = await verifyReference({ ...stock, name: row.name }, row.source);
        reason = result.error;
        if (!reason) break;
      }
    } catch {
      reason = "unavailable";
    }
    const done = await supabaseAdmin
      .from("reference_requests")
      .update({
        state: reason ? "rejected" : "verified",
        reason,
        checked_at: new Date().toISOString(),
      })
      .eq("id", row.id);
    if (done.error) throw done.error;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}
export async function europeanGroups() {
  const { data, error } = await supabaseAdmin
    .from("reference_universe")
    .select("id,symbol,exchange,name")
    .eq("enabled", true)
    .order("id")
    .limit(400);
  if (error) throw error;
  const groups = [];
  for (let i = 0; i < data.length; i += 10)
    groups.push({ id: String(i), rows: data.slice(i, i + 10) });
  return groups;
}
/** One retry per stock, two seconds between stocks, and only missing sessions are inserted. */
export async function refreshEuropean(group: Awaited<ReturnType<typeof europeanGroups>>[number]) {
  let updated = 0;
  const failed: string[] = [];
  for (const row of group.rows) {
    let answer = await fetchYahooBars(
      { symbol: finnhubSymbol(row.symbol, row.exchange), currency: "EUR" },
      300,
      new Date(),
    );
    if ("error" in answer) {
      await new Promise((r) => setTimeout(r, 2000));
      answer = await fetchYahooBars(
        { symbol: finnhubSymbol(row.symbol, row.exchange), currency: "EUR" },
        300,
        new Date(),
      );
    }
    if ("error" in answer) failed.push(row.symbol);
    else {
      const saved = await supabaseAdmin.from("market_history").upsert(
        answer.bars.map((b) => ({
          market: "europe",
          symbol: row.symbol,
          exchange: row.exchange,
          ...b,
        })),
        { onConflict: "market,exchange,symbol,date", ignoreDuplicates: true },
      );
      if (saved.error) throw saved.error;
      updated += 1;
    }
    const status = await supabaseAdmin
      .from("reference_universe")
      .update({
        last_read_at: new Date().toISOString(),
        last_error: "error" in answer ? answer.error : null,
      })
      .eq("id", row.id);
    if (status.error) throw status.error;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return { updated, failed };
}
export async function finishEuropean() {
  const state = await ingestion("europe");
  const status = await supabaseAdmin
    .from("reference_universe")
    .select("symbol,last_error,last_read_at")
    .eq("enabled", true)
    .order("id")
    .limit(400);
  if (status.error) throw status.error;
  const failed = status.data.filter((r) => r.last_error !== null).map((r) => r.symbol);
  const updated = status.data.length - failed.length;
  const saved = await supabaseAdmin
    .from("market_ingestion")
    .update({
      state:
        state.state === "failed"
          ? "failed"
          : !status.data.length
            ? "pending"
            : failed.length
              ? updated
                ? "partial"
                : "failed"
              : "ready",
      reason: state.state === "failed" ? state.reason : failed.length ? "unavailable" : null,
      source_report: failed,
      updated_at: new Date().toISOString(),
      sessions: state.sessions,
    })
    .eq("market", "europe");
  if (saved.error) throw saved.error;
}
