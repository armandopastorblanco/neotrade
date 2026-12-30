import { isHeld } from "@/lib/portfolio/held";
import type { Direction } from "@/lib/trading";

export interface TargetPosition {
  ticker: string;
  currency: string;
  /** Opening day of the position. */
  openedOn: string;
  symbol: string | null;
  name: string | null;
}

/** A target the owner typed. A null price means they want none. */
export interface SavedTarget {
  ticker: string;
  currency: string;
  opened_on: string;
  target_price: number | null;
}

/** An opportunity the owner follows. */
export interface FollowedSignal {
  symbol: string;
  name: string;
  exchange: string | null;
  currency: string;
  direction: Direction;
  signal_type: string | null;
  published_on: string;
  closed_on: string | null;
  target_price: number;
}

/**
 * Target of a held stock: the one the owner typed, else the one of the followed opportunity the
 * position comes from, that is a signal still active on the day of the purchase. Null when there is
 * none: nothing is ever computed in its place.
 */
export function positionTarget(
  position: TargetPosition,
  saved: SavedTarget[],
  followed: FollowedSignal[],
): { price: number; from: "typed" | "opportunity" } | null {
  const typed = saved.find(
    (t) =>
      t.ticker === position.ticker &&
      t.currency === position.currency &&
      t.opened_on === position.openedOn,
  );
  if (typed)
    return typed.target_price === null ? null : { price: typed.target_price, from: "typed" };
  const [origin] = followed
    .filter(
      (o) =>
        o.signal_type !== null &&
        o.direction === "achat" &&
        o.currency === position.currency &&
        o.published_on <= position.openedOn &&
        (o.closed_on === null || o.closed_on >= position.openedOn) &&
        isHeld(o, [position]),
    )
    .sort((a, b) => b.published_on.localeCompare(a.published_on));
  return origin ? { price: origin.target_price, from: "opportunity" } : null;
}
