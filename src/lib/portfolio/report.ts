import { z } from "zod";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Why a file or a sheet could not be read. The page has a text for each. */
export type SheetFailure =
  | "secret"
  | "access"
  | "columns"
  | "empty"
  | "unavailable"
  /** The pasted address is not that of a Google Sheet. */
  | "link"
  | "large"
  /** Not CSV text. */
  | "text"
  /** The columns changed and nobody linked the new ones. */
  | "mapping";

export type Source = "csv" | "sheet" | "manuel";

/** What the last import did with every line of the file. */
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
  source: z.enum(["csv", "sheet"]).default("sheet"),
  /** Lines left out because they could not be understood. */
  errors: z.number().default(0),
  /** Movements typed by hand that an imported line replaced. */
  replaced: z.number().default(0),
  /** Lines that wait for the owner to say which typed movement they repeat. */
  held: z.number().default(0),
});
export type SyncReport = z.infer<typeof syncReportSchema>;

/** French comments of the AI on the computed figures. */
export const analysisSchema = z.object({
  concentration: z.string(),
  diversification: z.string(),
  losses: z.string(),
});
export type PortfolioAnalysis = z.infer<typeof analysisSchema>;
