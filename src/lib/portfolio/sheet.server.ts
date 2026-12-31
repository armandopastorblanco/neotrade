import type { SheetFailure } from "@/lib/portfolio/report";
import { MAX_FILE_BYTES } from "@/lib/portfolio/report";

export class SheetError extends Error {
  constructor(
    readonly reason: SheetFailure,
    /** Names of the missing columns. */
    readonly detail: string | null = null,
  ) {
    super(`Sheet: ${reason}`);
  }
}

export interface SheetAddress {
  sheet_id: string;
  /** Null for the first tab. */
  tab_id: string | null;
}

/** Id and tab of a sheet from the link its owner pasted. Null for any other address. */
export function readSheetLink(link: string): SheetAddress | null {
  const match =
    /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,100})(?:[/?#]|$)/.exec(
      link.trim(),
    );
  if (!match?.[1]) return null;
  return { sheet_id: match[1], tab_id: /[?#&]gid=(\d{1,12})(?:&|#|$)/.exec(link)?.[1] ?? null };
}

/**
 * Downloads the tab as CSV. Read only: the plain export needs no account and cannot write. The
 * "gviz" address is not used because it alters some values. The address never leaves the server,
 * not even in an error or a log.
 */
export async function downloadSheet({ sheet_id, tab_id }: SheetAddress): Promise<Uint8Array> {
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheet_id)}/export?format=csv${
    tab_id ? `&gid=${encodeURIComponent(tab_id)}` : ""
  }`;
  let response: Response;
  let bytes: Uint8Array;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    console.error("The portfolio sheet did not answer");
    throw new SheetError("unavailable");
  }
  // A sheet that is no longer shared answers with a sign-in page, sometimes with status 200.
  const isCsv = (response.headers.get("content-type") ?? "").includes("text/csv");
  if ([400, 401, 403, 404, 410].includes(response.status) || (response.ok && !isCsv))
    throw new SheetError("access");
  if (!response.ok) {
    console.error("The portfolio sheet answered", response.status);
    throw new SheetError("unavailable");
  }
  if (bytes.length > MAX_FILE_BYTES) throw new SheetError("large");
  return bytes;
}
