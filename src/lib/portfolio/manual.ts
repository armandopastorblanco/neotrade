import { z } from "zod";

import { SYMBOL_PATTERN } from "@/lib/fundamentals";
import {
  instantOf,
  isAmountOff,
  isTrade,
  MODEL_KINDS,
  needsTitle,
  signedAmount,
} from "@/lib/portfolio/model";
import type { Issue } from "@/lib/portfolio/parse";

const positive = z.number().positive().max(1e12);

/** A movement typed by hand. */
export const manualMovementSchema = z
  .object({
    /** A typed movement to change. */
    id: z.string().uuid().nullable(),
    /** An order placed at the broker that this movement executes. */
    ticketId: z.string().uuid().nullable(),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    kind: z.enum(MODEL_KINDS),
    ticker: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9 .:_-]{0,29}$/)
      .nullable(),
    /** Stock chosen for a code never seen before. */
    symbol: z.string().regex(SYMBOL_PATTERN).nullable(),
    quantity: positive.nullable(),
    price: positive.nullable(),
    amount: z.number().min(-1e12).max(1e12),
    currency: z.enum(["EUR", "USD"]),
    fees: z.number().min(0).max(1e12).nullable(),
    /** Euros for one unit of the currency. */
    toEur: positive.nullable(),
    note: z.string().trim().max(2000),
  })
  .refine((m) => !needsTitle(m.kind) || m.ticker !== null, { path: ["ticker"] })
  .refine((m) => !(isTrade(m.kind) || m.kind === "division") || m.quantity !== null, {
    path: ["quantity"],
  })
  .refine((m) => m.kind === "dividende" || m.amount >= 0, { path: ["amount"] });
export type ManualMovement = z.infer<typeof manualMovementSchema>;

/** The movement as it is kept, with the sign rules of an import. */
export function manualRow(m: ManualMovement) {
  const quantity = needsTitle(m.kind) ? m.quantity : null;
  const price = isTrade(m.kind) ? m.price : null;
  const amount = signedAmount(m.kind, m.amount);
  const fx_rate = m.currency === "EUR" ? 1 : m.toEur === null ? null : 1 / m.toEur;
  const issues: Issue[] = [];
  if (isAmountOff(m.kind, { quantity, price, amount, fees: m.fees })) issues.push("ecart");
  if (fx_rate === null) issues.push("taux");
  return {
    occurred_at: instantOf(m.day, m.kind),
    ticker: needsTitle(m.kind) ? m.ticker : null,
    type: m.kind,
    kind: m.kind,
    quantity,
    price,
    amount,
    currency: m.currency,
    fx_rate,
    fees: m.kind === "frais" ? null : m.fees,
    issues,
    note: m.note,
    raw: [m.day, m.kind, m.ticker, quantity, price, amount, m.currency]
      .filter((v) => v !== null)
      .join(" | "),
  };
}
