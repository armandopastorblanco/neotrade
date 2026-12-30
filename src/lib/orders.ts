import { isSameCompany } from "@/lib/company-name";
import type { Title } from "@/lib/portfolio/compute";
import type { Sector } from "@/lib/sectors";
import { openRisk, type Direction } from "@/lib/trading";

export const ORDER_TYPES = ["limite", "marche"] as const;
export type OrderType = (typeof ORDER_TYPES)[number];
export type OrderStatus = "brouillon" | "passe" | "partiel" | "confirme" | "annule" | "expire";

/** Typed at the broker, and not entirely executed yet. */
export const WAITING: readonly OrderStatus[] = ["passe", "partiel"];
export const isWaiting = (order: { status: OrderStatus }) => WAITING.includes(order.status);
export const isOpen = (order: { status: OrderStatus }) =>
  order.status === "brouillon" || isWaiting(order);

/** What Revolut accepts: whole shares in a limit order, up to eight decimals at the market. */
export function orderQuantity(quantity: number, type: OrderType): number {
  // The tiny factor absorbs binary rounding (9.9999999999 is 10), never a real share.
  if (type === "limite") return Math.floor(quantity * (1 + 1e-10));
  return Math.floor(quantity * 1e8 * (1 + 1e-15) + 1e-3) / 1e8;
}

/**
 * Whole shares bringing the invested amount closest to the target. Zero is not an order, so an
 * expensive share still gives one; the amount warning then tells the owner it costs more.
 */
export function quantityForAmount(amount: number, price: number): number | null {
  if (!Number.isFinite(amount) || !Number.isFinite(price) || amount <= 0 || price <= 0) return null;
  const raw = amount / price;
  return Math.max(1, Math.floor(raw + 0.5 + Number.EPSILON * Math.max(1, raw) * 4));
}

/** Part of a held quantity, as the order type allows it. */
export const saleQuantity = (held: number, percent: number, type: OrderType) =>
  orderQuantity((held * percent) / 100, type);

/** Why a typed quantity is refused, or null. */
export function quantityProblem(quantity: number, type: OrderType): "positive" | "whole" | null {
  if (type === "limite" && !Number.isNaN(quantity) && !Number.isInteger(quantity)) return "whole";
  return quantity > 0 ? null : "positive";
}

export interface HeldQuantity {
  quantity: number;
  averageCost: number;
}

export interface OrderFigures {
  amount: number;
  /** Null while the exchange rate is unknown. */
  amountEur: number | null;
  /** Null without a stop, or while the exchange rate is unknown. */
  riskEur: number | null;
  riskPercent: number | null;
}

/**
 * Amounts of an order for the quantity on screen. The risk of a purchase is what the bought shares
 * lose at the stop; the risk of a sale is what the shares kept would still lose.
 */
export function orderFigures(input: {
  direction: Direction;
  quantity: number;
  price: number;
  stop: number | null;
  held: HeldQuantity | null;
  /** How much of the order's currency one euro buys. */
  rate: number | null;
  capitalEur: number | null;
}): OrderFigures {
  const { direction, quantity, price, stop, held, rate, capitalEur } = input;
  const inEur = (value: number | null) => (value === null || !rate ? null : value / rate);
  const exposed =
    direction === "achat"
      ? { entry_price: price, size: quantity }
      : {
          entry_price: held?.averageCost ?? 0,
          size: Math.max(0, orderQuantity((held?.quantity ?? 0) - quantity, "marche")),
        };
  const risk =
    exposed.size === 0 ? 0 : openRisk({ ...exposed, direction: "achat", stop_price: stop });
  const riskEur = inEur(risk);
  return {
    amount: quantity * price,
    amountEur: inEur(quantity * price),
    riskEur,
    riskPercent: riskEur !== null && capitalEur ? (riskEur / capitalEur) * 100 : null,
  };
}

export type OrderWarning =
  /** One share alone risks more than allowed. */
  | { kind: "tooBig"; fraction: number; riskEur: number | null; riskPercent: number | null }
  /** Less than one share is held, so a limit order cannot sell it. */
  | { kind: "belowOne"; held: number }
  | { kind: "fraction"; rest: number }
  | { kind: "risk"; share: number; limit: number }
  | { kind: "oversell"; held: number }
  | { kind: "positions"; count: number; limit: number }
  | { kind: "sector"; sector: Sector; share: number; limit: number }
  | { kind: "cash"; cashEur: number }
  | { kind: "earnings"; on: string }
  | { kind: "held" }
  | { kind: "pending"; count: number };

/** What deserves a look before the order is typed at the broker. None of it blocks the ticket. */
export function orderWarnings(input: {
  direction: Direction;
  type: OrderType;
  quantity: number;
  figures: OrderFigures;
  held: HeldQuantity | null;
  /** Opened from the position itself, so its owner knows it is held. */
  fromPosition: boolean;
  /** Shares the settings allow, fractions included. Null when it cannot be worked out. */
  allowed: number | null;
  /** The same order for a single share. */
  oneShare: OrderFigures;
  riskLimit: number;
  positions: { count: number; limit: number };
  sector: { sector: Sector; share: number; limit: number } | null;
  capitalEur: number | null;
  cashEur: number | null;
  /** Day of the results when they are close. */
  earningsOn: string | null;
  pending: number;
}): OrderWarning[] {
  const { direction, type, quantity, figures, held } = input;
  const warnings: OrderWarning[] = [];
  const above = (value: number | null, limit: number) => value !== null && value > limit + 1e-6;

  if (direction === "achat") {
    if (type === "limite" && quantity === 0 && input.allowed !== null) {
      const { riskEur, riskPercent } = input.oneShare;
      warnings.push({ kind: "tooBig", fraction: input.allowed, riskEur, riskPercent });
    }
    if (above(figures.riskPercent, input.riskLimit) && figures.riskPercent !== null)
      warnings.push({ kind: "risk", share: figures.riskPercent, limit: input.riskLimit });
    if (!held && input.positions.count + 1 > input.positions.limit)
      warnings.push({ kind: "positions", ...input.positions });
    if (input.sector && input.capitalEur && figures.amountEur !== null) {
      const share = input.sector.share + (figures.amountEur / input.capitalEur) * 100;
      if (above(share, input.sector.limit))
        warnings.push({ kind: "sector", ...input.sector, share });
    }
    if (input.cashEur !== null && above(figures.amountEur, input.cashEur))
      warnings.push({ kind: "cash", cashEur: input.cashEur });
    if (held && !input.fromPosition) warnings.push({ kind: "held" });
  } else if (held) {
    const rest = orderQuantity(held.quantity - quantity, "marche");
    if (type === "limite" && quantity === 0 && held.quantity < 1)
      warnings.push({ kind: "belowOne", held: held.quantity });
    else if (type === "limite" && quantity > 0 && rest > 0 && rest < 1)
      warnings.push({ kind: "fraction", rest });
    if (quantity > held.quantity + 5e-8) warnings.push({ kind: "oversell", held: held.quantity });
  }
  if (input.earningsOn) warnings.push({ kind: "earnings", on: input.earningsOn });
  if (input.pending > 0) warnings.push({ kind: "pending", count: input.pending });
  return warnings;
}

/**
 * Tickers Revolut may give a stock, from the owner's associations. One: that is it. Several: the
 * owner chooses. None: the owner types it. A dollar ticker is the American symbol itself.
 */
export function revolutTickers(
  stock: { symbol: string; name: string; currency: string },
  mappings: (Title & { symbol: string | null; name: string | null })[],
): string[] {
  const rows = mappings.filter((row) => row.currency === stock.currency && row.symbol);
  const exact = rows.filter((row) => row.symbol === stock.symbol);
  if (exact.length > 0) return exact.map((row) => row.ticker);
  if (stock.currency === "USD") return [stock.symbol];
  return rows
    .filter((row) => row.name !== null && isSameCompany(row.name, stock.name))
    .map((row) => row.ticker);
}

const WAIT_DAYS = 14;

/** Whether two weeks went by since the order was placed, or since the owner last answered. */
export function needsAnswer(
  order: { status: OrderStatus; placed_at: string | null; asked_at: string | null },
  now = Date.now(),
): boolean {
  const since = order.asked_at ?? order.placed_at;
  return isWaiting(order) && since !== null && now - Date.parse(since) >= WAIT_DAYS * 86_400_000;
}

/** Executed orders behind an entry of the journal: its sale, and the purchases that opened it. */
export function ordersOf<
  T extends Title & {
    id: string;
    direction: Direction;
    executed_on: string | null;
  },
>(
  entry: Title & { id: string; opened_on: string; closed_on: string | null },
  orders: T[],
  executions: { movement_id: string; ticket_id: string }[],
): T[] {
  const sales = new Set(
    executions.filter((e) => entry.id === `sheet:${e.movement_id}`).map((e) => e.ticket_id),
  );
  return orders.filter(
    (o) =>
      sales.has(o.id) ||
      (o.direction === "achat" &&
        o.ticker === entry.ticker &&
        o.currency === entry.currency &&
        o.executed_on !== null &&
        o.executed_on >= entry.opened_on &&
        (entry.closed_on === null || o.executed_on <= entry.closed_on)),
  );
}
