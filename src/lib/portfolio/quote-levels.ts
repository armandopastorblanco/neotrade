/** Signed distance as a share of the current quote, not a sell decision. */
export function quoteDistance(price: number | null, level: number | null): number | null {
  return price !== null && price > 0 && level !== null && level > 0
    ? (level / price - 1) * 100
    : null;
}
