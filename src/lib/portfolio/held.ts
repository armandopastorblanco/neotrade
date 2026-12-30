import { isSameCompany } from "@/lib/company-name";
import { finnhubSymbol } from "@/lib/finnhub-symbol";

/** Whether a stock is one of those held, on any market. */
export const isHeld = (
  stock: { symbol: string; name: string; exchange: string | null },
  held: { symbol: string | null; name: string | null }[],
) =>
  held.some(
    (h) =>
      h.symbol === finnhubSymbol(stock.symbol, stock.exchange) ||
      (h.name !== null && isSameCompany(h.name, stock.name)),
  );
