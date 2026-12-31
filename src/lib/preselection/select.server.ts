import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { parisNow } from "@/lib/format";
import { loadPeople } from "@/lib/workflows/scan-bourse/scan.server";
import { ingestion } from "./history.server";
import { preselect, type Market } from "./rules";
import type { Bar } from "@/lib/scan/indicators";
export async function selectionGroups() {
  const groups: {
    id: string;
    market: Market;
    stocks: { symbol: string; exchange: string; name: string }[];
  }[] = [];
  for (const market of ["us", "europe"] as const) {
    const state = await ingestion(market);
    if (market === "us" && (state.sessions < 300 || state.state !== "ready")) continue;
    let offset = 0;
    for (;;) {
      const response =
        market === "us"
          ? await supabaseAdmin
              .from("market_reference")
              .select("symbol,exchange,name")
              .eq("active", true)
              .order("exchange")
              .order("symbol")
              .range(offset, offset + 499)
          : await supabaseAdmin
              .from("reference_universe")
              .select("symbol,exchange,name")
              .eq("enabled", true)
              .order("exchange")
              .order("symbol")
              .range(offset, offset + 399);
      if (response.error) throw response.error;
      if (!response.data.length) break;
      for (let i = 0; i < response.data.length; i += 20)
        groups.push({
          id: `${market}-${offset + i}`,
          market,
          stocks: response.data.slice(i, i + 20),
        });
      offset += response.data.length;
    }
  }
  const { people } = await loadPeople();
  const date = parisNow().day;
  const cleared = await supabaseAdmin.from("candidates").delete().eq("date", date);
  if (cleared.error) throw cleared.error;
  const totals = {
    us: groups.filter((g) => g.market === "us").reduce((n, g) => n + g.stocks.length, 0),
    europe: groups.filter((g) => g.market === "europe").reduce((n, g) => n + g.stocks.length, 0),
  };
  const runs = await supabaseAdmin.from("preselection_runs").upsert(
    people.flatMap((p) =>
      ["us", "europe"].map((market) => ({
        user_id: p.userId,
        market,
        date,
        state: "loading",
        examined: totals[market as Market],
        candidates: 0,
        reduced: 0,
        reason: null,
      })),
    ),
    { onConflict: "user_id,market,date" },
  );
  if (runs.error) throw runs.error;
  return groups;
}
export async function selectGroup(group: Awaited<ReturnType<typeof selectionGroups>>[number]) {
  const { people, days } = await loadPeople();
  const date = parisNow().day;
  let failed = 0;
  for (const stock of group.stocks) {
    const saved = await supabaseAdmin
      .from("market_history")
      .select("date,high,low,close,volume")
      .eq("market", group.market)
      .eq("symbol", stock.symbol)
      .eq("exchange", stock.exchange)
      .order("date", { ascending: false })
      .limit(Math.min(1000, days));
    if (saved.error) {
      failed += 1;
      continue;
    }
    const bars: Bar[] = saved.data.reverse();
    if (!bars.length) continue;
    const last = bars.at(-1);
    if (!last || Date.now() - Date.parse(last.date) > 5 * 86400000) {
      failed += 1;
      continue;
    }
    const rows = [];
    for (const person of people) {
      const p = person.preferences;
      if (
        !(group.market === "us" ? p.preselection_us : p.preselection_europe) ||
        !p.scan_exchanges.includes(stock.exchange)
      )
        continue;
      const selected = preselect(bars, group.market, p);
      if (selected)
        rows.push({ user_id: person.userId, market: group.market, ...stock, date, ...selected });
    }
    if (rows.length) {
      const added = await supabaseAdmin
        .from("candidates")
        .upsert(rows, { onConflict: "user_id,market,exchange,symbol,date" });
      if (added.error) throw added.error;
    }
  }
  if (failed > 0) {
    const status = await supabaseAdmin
      .from("market_ingestion")
      .update({ state: "partial", reason: "unavailable" })
      .eq("market", group.market)
      .neq("state", "failed");
    if (status.error) throw status.error;
  }
  return { market: group.market, failed };
}
export async function finishSelection() {
  const { people } = await loadPeople();
  const date = parisNow().day;
  for (const market of ["us", "europe"] as const) {
    const state = await ingestion(market);
    for (const person of people) {
      const p = person.preferences;
      const enabled = market === "us" ? p.preselection_us : p.preselection_europe;
      const maximum = market === "us" ? p.preselection_us_limit : p.preselection_europe_limit;
      const cut = await supabaseAdmin.rpc("cap_candidates", {
        _user_id: person.userId,
        _market: market,
        _date: date,
        _limit: maximum,
      });
      if (cut.error) throw cut.error;
      const failures = state.state === "partial";
      const status = !enabled
        ? "disabled"
        : market === "us" && state.sessions < 300
          ? "loading"
          : state.state === "failed"
            ? "failed"
            : failures || state.state === "partial"
              ? "partial"
              : state.state === "pending"
                ? "pending"
                : "ready";
      const saved = await supabaseAdmin
        .from("preselection_runs")
        .update({
          state: status,
          reason: state.reason,
          candidates: cut.data,
          finished_at: new Date().toISOString(),
        })
        .eq("user_id", person.userId)
        .eq("market", market)
        .eq("date", date);
      if (saved.error) throw saved.error;
    }
  }
}
