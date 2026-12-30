import type { SheetFailure } from "@/lib/portfolio/report";

export class SheetError extends Error {
  constructor(
    readonly reason: SheetFailure,
    /** Names of the missing columns. */
    readonly detail: string | null = null,
  ) {
    super(`Sheet: ${reason}`);
  }
}

/** Tab "moves" of the sheet. */
const TAB = "1630023820";

/**
 * Downloads the tab as CSV. Read only: the plain export needs no account and cannot write. The
 * "gviz" address is not used because it alters some values. The address never leaves the server,
 * not even in an error or a log.
 */
export async function downloadSheet(): Promise<string> {
  const id = process.env["GOOGLE_SHEET_ID"];
  if (!id) throw new SheetError("secret");
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=csv&gid=${TAB}`;
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    text = await response.text();
  } catch {
    console.error("The portfolio sheet did not answer");
    throw new SheetError("unavailable");
  }
  // A sheet that is no longer shared answers with a sign-in page, sometimes with status 200.
  const isCsv = (response.headers.get("content-type") ?? "").includes("text/csv");
  if ([401, 403, 404].includes(response.status) || (response.ok && !isCsv))
    throw new SheetError("access");
  if (!response.ok) {
    console.error("The portfolio sheet answered", response.status);
    throw new SheetError("unavailable");
  }
  return text;
}
