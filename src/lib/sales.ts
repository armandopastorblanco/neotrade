import { z } from "zod";

import type { Preferences } from "@/lib/preferences";

export const SALE_KINDS = [
  "stop",
  "target",
  "trend",
  "valuation",
  "weight",
  "fundamentals",
] as const;
export type SaleKind = (typeof SALE_KINDS)[number];

const amount = z.number();
const signalSchema = z.discriminatedUnion("kind", [
  /** Close under the trailing stop, or under the typed one when it is higher. */
  z.object({ kind: z.literal("stop"), stop: amount, manual: z.boolean() }),
  z.object({ kind: z.literal("target"), target: amount }),
  z.object({ kind: z.literal("trend"), average: amount, days: amount }),
  z.object({ kind: z.literal("valuation"), stars: amount, gain: amount, limit: amount }),
  z.object({ kind: z.literal("weight"), weight: amount, limit: amount }),
  z.object({
    kind: z.literal("fundamentals"),
    score: amount,
    /** Score of the analysis before, when the fall since then is a reason. */
    before: amount.nullable(),
    /** The minimum, when the score is under it. */
    minimum: amount.nullable(),
  }),
]);
export type SaleSignal = z.infer<typeof signalSchema>;
export const saleSignalsSchema = z.array(signalSchema);

/** What is known of a held stock. A null figure never gives a signal. */
export interface SaleFacts {
  close: number;
  stop: { price: number; manual: boolean } | null;
  target: number | null;
  longAverage: number | null;
  gainPercent: number | null;
  weightPercent: number | null;
  valuationStars: number | null;
  score: number | null;
  previousScore: number | null;
}

type SaleRules = Pick<
  Preferences,
  Extract<keyof Preferences, `sell_${string}`> | "long_average_days"
>;

/** Every reason to sell a held stock, with the figures that gave it. */
export function detectSales(f: SaleFacts, r: SaleRules): SaleSignal[] {
  const signals: SaleSignal[] = [];
  if (r.sell_stop_enabled && f.stop && f.close < f.stop.price)
    signals.push({ kind: "stop", stop: f.stop.price, manual: f.stop.manual });
  if (r.sell_target_enabled && f.target !== null && f.close >= f.target)
    signals.push({ kind: "target", target: f.target });
  if (r.sell_trend_enabled && f.longAverage !== null && f.close < f.longAverage)
    signals.push({ kind: "trend", average: f.longAverage, days: r.long_average_days });
  if (
    r.sell_valuation_enabled &&
    f.valuationStars !== null &&
    f.gainPercent !== null &&
    f.valuationStars <= r.sell_valuation_stars &&
    f.gainPercent > r.sell_gain_percent
  )
    signals.push({
      kind: "valuation",
      stars: f.valuationStars,
      gain: f.gainPercent,
      limit: r.sell_gain_percent,
    });
  if (r.sell_weight_enabled && f.weightPercent !== null && f.weightPercent > r.sell_weight_percent)
    signals.push({ kind: "weight", weight: f.weightPercent, limit: r.sell_weight_percent });
  if (r.sell_fundamentals_enabled && f.score !== null) {
    const fell = f.previousScore !== null && f.previousScore - f.score >= r.sell_star_drop;
    const low = f.score < r.sell_min_stars;
    if (fell || low)
      signals.push({
        kind: "fundamentals",
        score: f.score,
        before: fell ? f.previousScore : null,
        minimum: low ? r.sell_min_stars : null,
      });
  }
  return signals;
}

export type SaleCategory = "protection" | "benefices";
const PROTECTION: SaleKind[] = ["stop", "trend", "fundamentals"];
export const saleCategory = (kinds: SaleKind[]): SaleCategory =>
  kinds.some((kind) => PROTECTION.includes(kind)) ? "protection" : "benefices";

export type SaleAnswer = "ignoree" | "vendue";
export interface AnsweredCard {
  opened_on: string;
  published_on: string;
  answer: SaleAnswer | null;
  answered_kinds: string[];
  kinds: SaleKind[];
}

/** Whether the card still asks for something: a signal nobody ignored or sold on. */
export const isActiveSale = (card: Pick<AnsweredCard, "kinds" | "answered_kinds">) =>
  card.kinds.some((kind) => !card.answered_kinds.includes(kind));

/**
 * What stays of an earlier card at a new check. A signal already ignored or sold on brings the
 * card back only after it went away, or together with a new one.
 */
export function carryOver(
  previous: AnsweredCard | null,
  position: { openedOn: string; kinds: SaleKind[] },
  day: string,
): Pick<AnsweredCard, "answer" | "answered_kinds" | "published_on"> {
  // A position opened again later has nothing to do with the card of the first one.
  const kept = previous?.opened_on === position.openedOn ? previous : null;
  const answered_kinds = position.kinds.filter((kind) => kept?.answered_kinds.includes(kind));
  const isNew =
    !kept || (isActiveSale({ kinds: position.kinds, answered_kinds }) && !isActiveSale(kept));
  return {
    answer: answered_kinds.length > 0 ? (kept?.answer ?? null) : null,
    answered_kinds,
    published_on: isNew ? day : kept.published_on,
  };
}

/** The saved cards that still ask for something, as the alerts need them. */
export const activeSales = (
  cards: {
    id: string;
    name: string;
    published_on: string;
    signals: unknown;
    answered_kinds: string[];
  }[],
) =>
  cards.flatMap(({ id, name, published_on, signals, answered_kinds }) => {
    const kinds = (saleSignalsSchema.safeParse(signals).data ?? []).map((s) => s.kind);
    return isActiveSale({ kinds, answered_kinds })
      ? [{ id, name, published_on, kinds, category: saleCategory(kinds) }]
      : [];
  });
