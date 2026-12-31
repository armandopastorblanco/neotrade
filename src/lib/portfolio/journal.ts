import {
  computeBook,
  titleKey,
  type Movement,
  type Title,
  type ValuedPosition,
} from "@/lib/portfolio/compute";
import { computeStats, tradePnl, type TradeLike } from "@/lib/trading";

export interface ImportedTrade extends TradeLike {
  currency: string;
  name: string | null;
  ticker: string;
  result: number | null;
  resultEur: number | null;
  /** Cost of sold shares converted at the same historical rate as their result. */
  costEur?: number | null;
  /** Net dividends received by the shares of this card only, tax corrections included. */
  dividends: number;
  dividendsEur: number;
}

type Mapping = Title & { symbol: string | null; name: string | null };

/** Never present a partial valuation as the total latent gain. */
export function latentGain(positions: Pick<ValuedPosition, "gainEur">[]): number | null {
  return positions.some((p) => p.gainEur === null)
    ? null
    : positions.reduce((sum, p) => sum + (p.gainEur ?? 0), 0);
}

/** Read the existing import, never copy its sales into the editable trades table. */
export function importedJournal(movements: Movement[], mappings: Mapping[]): ImportedTrade[] {
  const book = computeBook(movements);
  const byKey = new Map(mappings.map((m) => [titleKey(m), m]));
  const byId = new Map(movements.map((m) => [m.id, m]));
  const base = (t: Title & Pick<ImportedTrade, "dividends" | "dividendsEur">) => ({
    ticker: t.ticker,
    currency: t.currency,
    symbol: byKey.get(titleKey(t))?.symbol ?? t.ticker,
    name: byKey.get(titleKey(t))?.name ?? null,
    direction: "achat" as const,
    stop_price: null,
    dividends: t.dividends,
    dividendsEur: t.dividendsEur,
  });
  return [
    ...book.sales.map((s) => ({
      ...base(s),
      id: `sheet:${s.id}`,
      entry_price: s.entryPrice,
      exit_price: s.exitPrice,
      size: s.quantity,
      opened_on: s.openedOn,
      closed_on: s.date,
      created_at: s.occurredAt,
      result: s.result,
      resultEur: s.resultEur,
      costEur:
        s.currency === "EUR"
          ? s.entryPrice * s.quantity
          : (byId.get(s.id)?.fx_rate ?? 0) > 0
            ? (s.entryPrice * s.quantity) / (byId.get(s.id)?.fx_rate ?? 1)
            : null,
    })),
    ...book.open.map((p) => ({
      ...base(p),
      id: `sheet:open:${titleKey(p)}`,
      entry_price: p.averageCost,
      exit_price: null,
      size: p.quantity,
      opened_on: p.openedOn,
      closed_on: null,
      created_at: p.openedOn,
      result: null,
      resultEur: null,
    })),
  ].sort(
    (a, b) =>
      (b.closed_on ?? b.opened_on).localeCompare(a.closed_on ?? a.opened_on) ||
      b.created_at.localeCompare(a.created_at),
  );
}

/** A manual copy of the same execution must not add its result a second time. */
export function uniqueImported(imported: ImportedTrade[], manual: TradeLike[]): ImportedTrade[] {
  const near = (a: number, b: number) =>
    Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
  return imported.filter(
    (s) =>
      !manual.some(
        (t) =>
          (t.symbol === s.symbol || t.symbol === s.ticker) &&
          t.direction === s.direction &&
          t.opened_on === s.opened_on &&
          t.closed_on === s.closed_on &&
          near(t.size, s.size) &&
          near(t.entry_price, s.entry_price) &&
          (t.exit_price === null
            ? s.exit_price === null
            : s.exit_price !== null && near(t.exit_price, s.exit_price)),
      ),
  );
}

/** Aggregate in EUR, with the sale's historical FX rate, not today's rate. */
export function journalStats(
  manual: TradeLike[],
  imported: ImportedTrade[],
  manualRate: number,
  capital: number,
) {
  const trades = [
    ...manual.map((t) => ({
      ...t,
      result: tradePnl(t) === null ? null : tradePnl(t)! / manualRate,
    })),
    ...imported.map((t) => ({ ...t, result: t.resultEur })),
  ].map((t) => ({
    ...t,
    entry_price: 0,
    size: 1,
    direction: "achat" as const,
    exit_price: t.result,
  }));
  return computeStats(trades, capital);
}
