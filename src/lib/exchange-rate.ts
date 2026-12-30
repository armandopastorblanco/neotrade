/** How much of `to` one unit of `from` buys, from the central banks' daily rates. Null offline. */
export async function readExchangeRate(from: string, to: string): Promise<number | null> {
  if (from === to) return 1;
  try {
    const response = await fetch(`https://api.frankfurter.dev/v2/rates?base=${from}&quotes=${to}`, {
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
