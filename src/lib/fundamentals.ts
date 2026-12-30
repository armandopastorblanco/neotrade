import { z } from "zod";

export const CRITERIA = ["valuation", "growth", "profitability", "debt", "dividend"] as const;
export type Criterion = (typeof CRITERIA)[number];

/** Whether a small figure or a large one earns the stars. */
export const BETTER: Record<Criterion, "low" | "high"> = {
  valuation: "low",
  growth: "high",
  profitability: "high",
  debt: "low",
  dividend: "low",
};
export const UNITS: Record<Criterion, "%" | "x"> = {
  valuation: "x",
  growth: "%",
  profitability: "%",
  debt: "x",
  dividend: "%",
};

const ruleSchema = z.object({
  /** Limits to pass for 5, 4, 3 and 2 stars, in that order. Otherwise: 1 star. */
  limits: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  weight: z.number().min(0).max(10),
});
export const gridSchema = z.object({
  valuation: ruleSchema,
  growth: ruleSchema,
  profitability: ruleSchema,
  debt: ruleSchema,
  dividend: ruleSchema,
});
export type Grid = z.infer<typeof gridSchema>;

/** The owner's grid. The settings page changes it for one person. */
export const DEFAULT_GRID: Grid = {
  valuation: { limits: [10, 15, 22, 35], weight: 1 },
  growth: { limits: [20, 10, 5, 0], weight: 1 },
  profitability: { limits: [25, 15, 10, 5], weight: 1 },
  debt: { limits: [0.5, 1.5, 2.5, 4], weight: 1 },
  dividend: { limits: [40, 50, 70, 100], weight: 1 },
};
/** Fewer rated criteria than this say too little for a global score. */
export const MIN_RATED = 3;

export const readGrid = (stored: unknown): Grid => {
  const parsed = gridSchema.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_GRID;
};

/** Limits must go from the strictest to the loosest, or a star could never be reached. */
export function limitsInOrder(criterion: Criterion, limits: number[]): boolean {
  const sign = BETTER[criterion] === "low" ? 1 : -1;
  return limits.every((v, i) => i === 0 || (v - (limits[i - 1] ?? v)) * sign > 0);
}

export const figuresSchema = z.object({
  /** Price over the earnings of the past 12 months, null without a profit. */
  per: z.number().nullable(),
  revenueGrowth: z.number().nullable(),
  roe: z.number().nullable(),
  /** Negative when the company holds more cash than debt, null when EBITDA is not positive. */
  netDebtEbitda: z.number().nullable(),
  payout: z.number().nullable(),
  /** Change of the dividend per share between the last two financial years, in percent. */
  dividendChange: z.number().nullable(),
  // The flags are null when unknown.
  loss: z.boolean().nullable(),
  negativeEbitda: z.boolean().nullable(),
  negativeEquity: z.boolean().nullable(),
  paysDividend: z.boolean().nullable(),
});
export type Figures = z.infer<typeof figuresSchema>;

/** The figure each criterion is measured by. */
export const FIGURE = {
  valuation: "per",
  growth: "revenueGrowth",
  profitability: "roe",
  debt: "netDebtEbitda",
  dividend: "payout",
} as const satisfies Record<Criterion, keyof Figures>;

const reasonSchema = z.enum(["missing", "sector", "noDividend", "negativeEquity"]);
export type NotRated = z.infer<typeof reasonSchema>;
const scoreSchema = z.union([
  z.object({ stars: z.number() }),
  z.object({ stars: z.null(), reason: reasonSchema }),
]);
export type Score = z.infer<typeof scoreSchema>;
export const scoresSchema = z.object({
  valuation: scoreSchema,
  growth: scoreSchema,
  profitability: scoreSchema,
  debt: scoreSchema,
  dividend: scoreSchema,
}) satisfies z.ZodType<Record<Criterion, Score>>;
export type Scores = z.infer<typeof scoresSchema>;

const isFinancial = (sector: string | null) => /bank|insurance|financ/i.test(sector ?? "");
const notRated = (reason: NotRated): Score => ({ stars: null, reason });

function scoreOf(c: Criterion, figures: Figures, sector: string | null, grid: Grid): Score {
  if (c === "debt" && isFinancial(sector)) return notRated("sector");
  if (c === "profitability" && figures.negativeEquity) return notRated("negativeEquity");
  if (c === "dividend" && figures.paysDividend === false) return notRated("noDividend");
  if (c === "valuation" && figures.loss) return { stars: 1 };
  if (c === "debt" && figures.negativeEbitda) return { stars: 1 };
  if (c === "dividend" && figures.loss && figures.paysDividend) return { stars: 1 };

  const value = figures[FIGURE[c]];
  if (value === null) return notRated("missing");
  // On a limit, the lower of the two scores applies: the comparison is strict.
  const passed = grid[c].limits.findIndex((l) => (BETTER[c] === "low" ? value < l : value > l));
  const stars = passed === -1 ? 1 : 5 - passed;
  if (c === "dividend" && stars === 5 && !((figures.dividendChange ?? 0) > 0)) return { stars: 4 };
  return { stars };
}

/** Stars of each criterion, and their weighted average to the half star. */
export function scoreFigures(
  figures: Figures,
  sector: string | null,
  grid: Grid,
): { scores: Scores; global: number | null } {
  const scores = Object.fromEntries(
    CRITERIA.map((c) => [c, scoreOf(c, figures, sector, grid)]),
  ) as Scores;
  let sum = 0;
  let weights = 0;
  let rated = 0;
  for (const c of CRITERIA) {
    const { stars } = scores[c];
    if (stars === null) continue;
    rated += 1;
    sum += stars * grid[c].weight;
    weights += grid[c].weight;
  }
  const enough = rated >= MIN_RATED && weights > 0;
  return { scores, global: enough ? Math.round((sum / weights) * 2) / 2 : null };
}

export const commentsSchema = z.object({
  criteria: z.partialRecord(z.enum(CRITERIA), z.string()),
  summary: z.string(),
});
export type Comments = z.infer<typeof commentsSchema>;

/** Where the figures of a report come from. */
export const sourceSchema = z.object({
  provider: z.enum(["finnhub", "esef", "yahoo"]),
  /** Last day of the financial year, null for figures of the past 12 months. */
  yearEnd: z.string().nullable(),
  /** Page of the annual report. */
  url: z.string().nullable(),
  /** Set when the annual reports could not be read, so the report is only kept for a day. */
  fallback: z.boolean(),
});
export type ReportSource = z.infer<typeof sourceSchema>;
export const FINNHUB_SOURCE: ReportSource = {
  provider: "finnhub",
  yearEnd: null,
  url: null,
  fallback: false,
};

export interface FundamentalReport {
  id: string;
  symbol: string;
  name: string;
  sector: string | null;
  /** When the analysis was made. */
  date: string;
  /** When its figures were read, and until when a new analysis reuses them. */
  figuresAt: string;
  keptUntil: string;
  source: ReportSource;
  figures: Figures;
  scores: Scores;
  global: number | null;
  comments: Comments | null;
}
export type ReportFailure = "key" | "plan" | "limit" | "unavailable" | "europe" | "unknown";

export const SYMBOL_PATTERN = /^[A-Z0-9.:-]{1,20}$/;
