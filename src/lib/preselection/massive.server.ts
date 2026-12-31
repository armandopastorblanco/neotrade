import { z } from "zod";

const reference = z.object({
  ticker: z.string(),
  name: z.string(),
  primary_exchange: z.string(),
  type: z.string(),
  active: z.boolean().default(true),
});
const grouped = z.object({
  T: z.string(),
  h: z.number(),
  l: z.number(),
  c: z.number(),
  v: z.number(),
});
const split = z.object({ id: z.string(), ticker: z.string(), execution_date: z.string() });
/** Sequential provider pacing, local to one step. Never log a provider URL or credential. */
export async function massive<T>(path: string, item: z.ZodType<T>) {
  const key = process.env["MASSIVE_API_KEY"];
  if (!key) throw new Error("Massive key missing");
  const url = new URL(path, "https://api.massive.com");
  if (url.origin !== "https://api.massive.com") throw new Error("Unexpected Massive origin");
  url.searchParams.delete("apiKey");
  await new Promise((resolve) => setTimeout(resolve, 13000));
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Massive HTTP ${response.status}`);
  const data = z
    .object({
      status: z.string().optional(),
      results: z.array(item).default([]),
      next_url: z.string().optional(),
    })
    .parse(await response.json());
  if (data.status && !["OK", "DELAYED"].includes(data.status))
    throw new Error("Massive unavailable");
  const next = data.next_url ? new URL(data.next_url) : null;
  if (next) {
    if (next.origin !== "https://api.massive.com") throw new Error("Unexpected Massive pagination");
    next.searchParams.delete("apiKey");
  }
  return { rows: data.results, next: next ? next.pathname + next.search : null };
}
export const referencePage = (
  path = "/v3/reference/tickers?market=stocks&type=CS&active=true&limit=1000",
) => massive(path, reference);
export const groupedDay = (day: string) =>
  massive(
    `/v2/aggs/grouped/locale/us/market/stocks/${day}?adjusted=true&include_otc=false`,
    grouped,
  );
export const splitPage = (since: string, path?: string) =>
  massive(path ?? `/stocks/v1/splits?execution_date.gte=${since}&limit=1000`, split);
export async function splitHistory(symbol: string, from: string, until: string) {
  const page = await massive(
    `/v2/aggs/ticker/${encodeURIComponent(symbol)}/range/1/day/${from}/${until}?adjusted=true&sort=asc&limit=50000`,
    z.object({ h: z.number(), l: z.number(), c: z.number(), v: z.number(), t: z.number() }),
  );
  return page.rows.map((r) => ({
    date: new Date(r.t).toISOString().slice(0, 10),
    high: r.h,
    low: r.l,
    close: r.c,
    volume: r.v,
  }));
}
