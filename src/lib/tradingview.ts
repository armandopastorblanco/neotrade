/** TradingView's name of each market the scan reads, by ISO 10383 code. */
const PLACES: Record<string, string> = {
  XNAS: "NASDAQ",
  XNYS: "NYSE",
  XPAR: "EURONEXT",
  XAMS: "EURONEXT",
  XBRU: "EURONEXT",
  XLIS: "EURONEXT",
  XETR: "XETR",
  XMAD: "BME",
};

/** Markets the scan does not read but a portfolio may use, by the suffix of their symbols. */
const OTHER_PLACES: Record<string, { place: string; isEuro: boolean }> = {
  F: { place: "FWB", isEuro: true },
  HA: { place: "HAN", isEuro: true },
  SG: { place: "SWB", isEuro: true },
  MU: { place: "MUN", isEuro: true },
  DU: { place: "DUS", isEuro: true },
  HM: { place: "HAM", isEuro: true },
  BE: { place: "BER", isEuro: true },
  MI: { place: "MIL", isEuro: true },
  L: { place: "LSE", isEuro: false },
  SW: { place: "SIX", isEuro: false },
};

/** PLACE:SYMBOL, as the database also checks it. */
export const TRADINGVIEW_PATTERN = /^[A-Z0-9_]{1,20}:[A-Z0-9._-]{1,30}$/;

/** Default TradingView symbol of a stock. Without a known market, TradingView chooses one. */
export function tradingViewSymbol(symbol: string, exchange: string | null): string {
  const place = exchange ? PLACES[exchange] : undefined;
  return place ? `${place}:${symbol}` : symbol;
}

/** Symbol such as "BYG.F", on a market outside the scan. Null for any other symbol. */
export function otherMarket(symbol: string): { tradingView: string; isEuro: boolean } | null {
  const [, plain, suffix] = /^(.+)\.([A-Z]{1,2})$/.exec(symbol) ?? [];
  const market = suffix ? OTHER_PLACES[suffix] : undefined;
  return plain && market
    ? { tradingView: `${market.place}:${plain}`, isEuro: market.isEuro }
    : null;
}

export const tradingViewUrl = (symbol: string) =>
  `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(symbol)}`;
