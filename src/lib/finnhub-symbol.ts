/** Finnhub names European stocks with a market suffix: LVMH in Paris is "MC.PA". */
const SUFFIXES: Record<string, string> = {
  XPAR: ".PA",
  XETR: ".DE",
  XAMS: ".AS",
  XBRU: ".BR",
  XLIS: ".LS",
  XMAD: ".MC",
};

export const finnhubSymbol = (symbol: string, exchange: string | null) =>
  symbol + (exchange ? (SUFFIXES[exchange] ?? "") : "");

/** The symbol without its market suffix, as the watchlist and the opportunities write it. */
export function plainSymbol(symbol: string): string {
  const suffix = Object.values(SUFFIXES).find((s) => symbol.endsWith(s));
  return suffix ? symbol.slice(0, -suffix.length) : symbol;
}
