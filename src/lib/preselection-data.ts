import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { parisNow } from "@/lib/format";
export const preselectionQuery = queryOptions({
  queryKey: ["preselection"],
  queryFn: async () => {
    const ingestion = await supabase.from("market_ingestion").select("*").order("market");
    if (ingestion.error) throw ingestion.error;
    const date = parisNow().day;
    const results = [];
    for (const market of ["us", "europe"]) {
      const run = await supabase
        .from("preselection_runs")
        .select("*")
        .eq("market", market)
        .order("date", { ascending: false })
        .limit(1);
      if (run.error) throw run.error;
      const signals = await supabase
        .from("opportunities")
        .select("id", { count: "exact", head: true })
        .eq("published_on", date)
        .not("signal_type", "is", null)
        .in(
          "exchange",
          market === "us" ? ["XNAS", "XNYS"] : ["XPAR", "XETR", "XAMS", "XBRU", "XLIS", "XMAD"],
        );
      if (signals.error) throw signals.error;
      results.push({
        market,
        run: run.data[0] ?? null,
        signals: signals.count ?? 0,
        history: ingestion.data.find((r) => r.market === market) ?? null,
      });
    }
    return results;
  },
});
export const referencesQuery = queryOptions({
  queryKey: ["references"],
  queryFn: async () => {
    const rows: Tables<"reference_universe">[] = [];
    for (;;) {
      const r = await supabase
        .from("reference_universe")
        .select("*")
        .order("exchange")
        .order("symbol")
        .range(rows.length, rows.length + 399);
      if (r.error) throw r.error;
      if (!r.data.length) break;
      rows.push(...r.data);
    }
    return rows;
  },
});
export const referenceRequestsQuery = queryOptions({
  queryKey: ["reference-requests"],
  queryFn: async () => {
    const rows: Tables<"reference_requests">[] = [];
    for (;;) {
      const r = await supabase
        .from("reference_requests")
        .select("*")
        .order("id")
        .range(rows.length, rows.length + 399);
      if (r.error) throw r.error;
      if (!r.data.length) break;
      rows.push(...r.data);
    }
    return rows;
  },
});
export async function toggleReference(id: string, enabled: boolean) {
  const r = await supabase.from("reference_universe").update({ enabled }).eq("id", id);
  if (r.error) throw r.error;
}
