export type ScanCurrency = "USD" | "EUR";

interface Exchange {
  /** Proper name, the same in every language. */
  label: string;
  currency: ScanCurrency;
  benchmark: string;
}

const US = { currency: "USD", benchmark: "S&P 500" } as const;
const EUROPE = { currency: "EUR", benchmark: "STOXX Europe 600" } as const;

/** Markets the scan can read, by ISO 10383 code. Milan is absent: Twelve Data does not cover it. */
export const EXCHANGES: Record<string, Exchange> = {
  XNAS: { label: "Nasdaq", ...US },
  XNYS: { label: "NYSE", ...US },
  XPAR: { label: "Euronext Paris", ...EUROPE },
  XETR: { label: "Xetra", ...EUROPE },
  XAMS: { label: "Euronext Amsterdam", ...EUROPE },
  XBRU: { label: "Euronext Brussels", ...EUROPE },
  XLIS: { label: "Euronext Lisbon", ...EUROPE },
  XMAD: { label: "Bolsa de Madrid", ...EUROPE },
};

export const exchangeLabel = (code: string) => EXCHANGES[code]?.label ?? code;

/** Fund that follows each index: Twelve Data sells the indices themselves separately. */
export const BENCHMARKS: Record<string, { symbol: string; exchange: string; currency: string }> = {
  "S&P 500": { symbol: "SPY", exchange: "ARCX", currency: "USD" },
  "Nasdaq 100": { symbol: "QQQ", exchange: "XNAS", currency: "USD" },
  "STOXX Europe 600": { symbol: "MEUD", exchange: "XPAR", currency: "EUR" },
  "Euro Stoxx 50": { symbol: "EXW1", exchange: "XETR", currency: "EUR" },
  "CAC 40": { symbol: "CAC", exchange: "XPAR", currency: "EUR" },
  DAX: { symbol: "EXS1", exchange: "XETR", currency: "EUR" },
};
