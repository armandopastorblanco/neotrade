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

/** European markets by suffix, with the country whose authority collects the annual reports. */
const COUNTRIES: Record<string, string | null> = {
  PA: "FR",
  DE: "DE",
  AS: "NL",
  BR: "BE",
  LS: "PT",
  MC: "ES",
  MI: "IT",
  L: "GB",
  IR: "IE",
  VI: "AT",
  ST: "SE",
  HE: "FI",
  CO: "DK",
  OL: "NO",
  WA: "PL",
  AT: "GR",
  SW: null, // Swiss companies file no European report.
};

/** Country of a European stock market, null when it has no reports, undefined outside Europe. */
export const europeanCountry = (symbol: string): string | null | undefined =>
  COUNTRIES[/\.([A-Z]+)$/.exec(symbol)?.[1] ?? ""];

/** Market and plain symbol of a stock, as the list of scanned stocks writes them. */
export function splitSymbol(symbol: string): { symbol: string; exchange: string } | null {
  const found = Object.entries(SUFFIXES).find(([, suffix]) => symbol.endsWith(suffix));
  return found ? { symbol: symbol.slice(0, -found[1].length), exchange: found[0] } : null;
}
