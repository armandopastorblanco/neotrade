/** How much of `to` one unit of `from` buys, from the central banks' daily rates. Null offline. */
export async function readExchangeRate(from: string, to: string): Promise<number | null> {
  if (from === to) return 1;
  try {
    const response = await fetch(`https://api.frankfurter.dev/v2/rates?base=${from}&quotes=${to}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    const rates: unknown = await response.json();
    const rate: unknown = Array.isArray(rates) ? rates[0]?.rate : null;
    return typeof rate === "number" && rate > 0 ? rate : null;
  } catch (error) {
    console.error("Exchange rate unknown", from, to, error);
    return null;
  }
}

const DAY = 86_400_000;

/** Daily rates since a day, null when nobody answers. A day without a rate takes the last one. */
export async function readDailyRates(
  from: string,
  to: string,
  since: string,
  until = since,
): Promise<((day: string) => number | null) | null> {
  const start = new Date(Date.parse(since) - 7 * DAY).toISOString().slice(0, 10);
  try {
    const response = await fetch(
      `https://api.frankfurter.dev/v2/rates?base=${from}&quotes=${to}&from=${start}&to=${until}`,
      { signal: AbortSignal.timeout(10_000) },
    );
    const rows: unknown = await response.json();
    if (!response.ok || !Array.isArray(rows)) throw new Error(`${response.status}`);
    const rates = rows
      .flatMap((row: { date?: unknown; rate?: unknown }): [string, number][] =>
        typeof row.date === "string" && typeof row.rate === "number" && row.rate > 0
          ? [[row.date, row.rate]]
          : [],
      )
      .sort(([a], [b]) => b.localeCompare(a));
    return (day) => rates.find(([known]) => known <= day)?.[1] ?? null;
  } catch (error) {
    console.error("Daily rates unknown", from, to, error);
    return null;
  }
}
