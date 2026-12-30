import { z } from "zod";

/** Why the sheet could not be read. The page has a text for each. */
export type SheetFailure = "secret" | "access" | "columns" | "empty" | "unavailable";

/** What the last import did with every line of the sheet. */
export const syncReportSchema = z.object({
  lines: z.number(),
  blank: z.number(),
  duplicates: z.number(),
  transfers: z.number(),
  imported: z.number(),
  /** Already in the database from an earlier sync. */
  known: z.number(),
  /** In the database but no longer in the sheet. */
  gone: z.number(),
});
export type SyncReport = z.infer<typeof syncReportSchema>;

/** French comments of the AI on the computed figures. */
export const analysisSchema = z.object({
  concentration: z.string(),
  diversification: z.string(),
  losses: z.string(),
});
export type PortfolioAnalysis = z.infer<typeof analysisSchema>;
