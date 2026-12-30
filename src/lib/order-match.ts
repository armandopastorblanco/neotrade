import { countable, type Movement } from "@/lib/portfolio/compute";
import type { Direction } from "@/lib/trading";

/** An order placed at the broker that still waits for all or part of its execution. */
export interface PlacedOrder {
  id: string;
  ticker: string;
  currency: string;
  direction: Direction;
  quantity: number;
  executed_quantity: number;
  created_at: string;
  /** Movements the owner said are not this order. */
  declined_movement_ids: string[];
}

export type OrderMatch =
  { state: "found"; movementId: string } | { state: "ask"; movementIds: string[] };

/** How far the executed quantity may be from the order's. */
const TOLERANCE = 0.02;

export const isComplete = (quantity: number, executed: number) =>
  executed >= quantity * (1 - TOLERANCE) - 1e-9;

type Trade = Movement & { id: string; at: string; quantity: number };

/** Imported purchases or sales of the order's stock that confirm no order yet. */
export function freeTrades(
  order: Pick<PlacedOrder, "ticker" | "currency" | "direction">,
  movements: Movement[],
  used: Set<string>,
): Trade[] {
  return countable(movements).flatMap(({ id, quantity, ...m }) =>
    id &&
    quantity &&
    !used.has(id) &&
    m.kind === order.direction &&
    m.ticker === order.ticker &&
    m.currency === order.currency
      ? [{ ...m, id, quantity }]
      : [],
  );
}

/**
 * Finds the imported movement of each placed order: same ticker, same side, on the day of the
 * ticket or later, and the quantity still expected within 2%. A smaller movement is a partial
 * execution. Whenever a movement or an order has more than one candidate, nothing is chosen: the
 * owner says which one it is.
 */
export function matchOrders(
  orders: PlacedOrder[],
  movements: Movement[],
  used: Set<string>,
): Map<string, OrderMatch> {
  const matches = new Map<string, OrderMatch>();
  const taken = new Set<string>();

  const settle = (
    waiting: PlacedOrder[],
    fits: (quantity: number, expected: number) => boolean,
  ) => {
    const candidates = waiting.map((order) => {
      const expected = order.quantity - order.executed_quantity;
      const ids = freeTrades(order, movements, used)
        .filter(
          (m) =>
            !taken.has(m.id) &&
            !order.declined_movement_ids.includes(m.id) &&
            m.at.slice(0, 10) >= order.created_at.slice(0, 10) &&
            fits(m.quantity, expected),
        )
        .map((m) => m.id);
      return { order, ids };
    });
    const claims = new Map<string, number>();
    for (const id of candidates.flatMap((c) => c.ids)) claims.set(id, (claims.get(id) ?? 0) + 1);
    for (const { order, ids } of candidates) {
      const [only] = ids;
      if (only === undefined) continue;
      if (ids.length === 1 && claims.get(only) === 1)
        matches.set(order.id, { state: "found", movementId: only });
      else matches.set(order.id, { state: "ask", movementIds: ids });
    }
    // Even while the owner has not answered, these movements belong to one of these orders.
    claims.forEach((_, id) => taken.add(id));
  };

  const near = (quantity: number, expected: number) =>
    Math.abs(quantity - expected) <= expected * TOLERANCE + 1e-9;
  settle(orders, near);
  settle(
    orders.filter((o) => !matches.has(o.id)),
    (quantity, expected) => quantity < expected && !near(quantity, expected),
  );
  return matches;
}
