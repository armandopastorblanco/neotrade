import { heldStop } from "@/lib/scan/chart";
import { openRisk } from "@/lib/trading";

export interface RiskPosition {
  ticker: string;
  currency: string;
  quantity: number;
  averageCost: number;
  /** Opening day of the position. */
  openedOn: string;
  /** From the last sell check. Null when the prices of the stock could not be read. */
  trailingStop: number | null;
}

/** A stop the owner typed. It only counts for the position it was typed for. */
export interface SavedStop {
  ticker: string;
  currency: string;
  opened_on: string;
  stop_price: number;
}

/**
 * What the held stocks would lose from their average cost if each one were sold at its stop, in
 * euros, with the stop of the sell cards. A position without a stop is counted apart: its risk is
 * unknown, not zero.
 */
export function heldRisk(
  positions: RiskPosition[],
  stops: SavedStop[],
  /** Dollars for one euro. */
  usdRate: number | null,
): { riskEur: number; withoutStop: number } {
  let riskEur = 0;
  let withoutStop = 0;
  for (const p of positions) {
    const typed = stops.find(
      (s) => s.ticker === p.ticker && s.currency === p.currency && s.opened_on === p.openedOn,
    );
    const risk = openRisk({
      direction: "achat",
      entry_price: p.averageCost,
      stop_price: heldStop(p.trailingStop, typed?.stop_price ?? null)?.price ?? null,
      size: p.quantity,
    });
    const rate = p.currency === "EUR" ? 1 : usdRate;
    if (risk === null || !rate) withoutStop += 1;
    else riskEur += risk / rate;
  }
  return { riskEur, withoutStop };
}
