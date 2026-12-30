import { z } from "zod";

import { isSameCompany, namePattern } from "@/lib/company-name";
import { createFactReader, type Fact } from "@/lib/esef/facts";
import { readAccounts, WANTED_CONCEPTS, type Accounts } from "@/lib/esef/report";

// Documentation: https://filings.xbrl.org/docs/api
const SITE = "https://filings.xbrl.org";
const REPORTS = 4;
/** The site often leaves a connection without an answer, then takes the next one. */
const ATTEMPTS = 3;
const ANSWER_MS = 10_000;
const DOWNLOAD_MS = 45_000;

/** The site did not answer. Says nothing about whether the company has reports. */
export class EsefUnavailable extends Error {}

async function open<T>(url: string, read: (response: Response) => Promise<T>): Promise<T> {
  const contact = process.env["ESEF_CONTACT_EMAIL"];
  const headers = { "User-Agent": contact ? `NeoTrade/1.0 (${contact})` : "NeoTrade/1.0" };
  let failure: unknown;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const abort = new AbortController();
    let timer = setTimeout(() => abort.abort(), ANSWER_MS);
    try {
      const response = await fetch(url, { headers, signal: abort.signal });
      clearTimeout(timer);
      timer = setTimeout(() => abort.abort(), DOWNLOAD_MS);
      if (response.ok) return await read(response);
      failure = new Error(`${response.status}`);
      await response.body?.cancel();
      if (response.status < 500) break; // Asking again would not change the answer.
    } catch (error) {
      failure = error;
    } finally {
      clearTimeout(timer);
    }
  }
  console.error("filings.xbrl.org did not answer", url, failure);
  throw new EsefUnavailable();
}

const filingsSchema = z.object({
  data: z.array(
    z.object({
      attributes: z.object({
        period_end: z.string(),
        country: z.string().nullable(),
        fxo_id: z.string(),
        json_url: z.string().nullable(),
        viewer_url: z.string().nullable(),
        report_url: z.string().nullable(),
        error_count: z.number().nullable(),
      }),
      relationships: z.object({ entity: z.object({ links: z.object({ related: z.string() }) }) }),
    }),
  ),
  included: z
    .array(z.object({ attributes: z.object({ identifier: z.string(), name: z.string() }) }))
    .nullish(),
});
type Filing = z.infer<typeof filingsSchema>["data"][number]["attributes"];

interface Filter {
  name: string;
  op: string;
  val: string;
}
const filings = (filter: Filter[], size: number) =>
  open(
    `${SITE}/api/filings?${new URLSearchParams({
      include: "entity",
      sort: "-period_end",
      "page[size]": String(size),
      filter: JSON.stringify(filter),
    })}`,
    async (response) => filingsSchema.parse(await response.json()),
  );

const LEI = /^[A-Z0-9]{18}[0-9]{2}$/;

/**
 * Identifier of a company, from its exact name. Reports filed in the country of its stock market
 * come first, then any country, since Airbus trades in Paris and files in the Netherlands.
 * Null when no company or several ones match: a close name is never good enough.
 */
export async function findLei(names: string[], country: string | null): Promise<string | null> {
  for (const name of new Set(names)) {
    const pattern = namePattern(name);
    if (!pattern) continue;
    const { data, included } = await filings(
      [{ name: "entity.name", op: "ilike", val: pattern }],
      200,
    );
    const matches = (included ?? [])
      .map((e) => e.attributes)
      .filter((e) => LEI.test(e.identifier) && isSameCompany(e.name, name))
      .map((e) => e.identifier);
    const atHome = matches.filter((lei) =>
      data.some(
        (f) =>
          f.attributes.country === country && f.relationships.entity.links.related.endsWith(lei),
      ),
    );
    const found = [...new Set(atHome.length > 0 ? atHome : matches)];
    if (found.length === 1) return found[0] ?? null;
    if (found.length > 1) return null;
  }
  return null;
}

/** One report for each financial year, the cleanest edition when it exists in several languages. */
export function latestReports(list: Filing[]): Filing[] {
  const byYear = new Map<string, Filing>();
  const sorted = [...list].sort(
    (a, b) =>
      (a.error_count ?? Infinity) - (b.error_count ?? Infinity) || a.fxo_id.localeCompare(b.fxo_id),
  );
  for (const filing of sorted)
    if (filing.json_url && !byYear.has(filing.period_end)) byYear.set(filing.period_end, filing);
  return [...byYear.values()]
    .sort((a, b) => b.period_end.localeCompare(a.period_end))
    .slice(0, REPORTS);
}

const readFacts = (path: string) =>
  open(new URL(path, SITE).href, async (response): Promise<Fact[]> => {
    const reader = createFactReader(WANTED_CONCEPTS);
    const decoder = new TextDecoder();
    if (!response.body) throw new Error("Empty report");
    const stream = response.body.getReader();
    for (;;) {
      const { done, value } = await stream.read();
      if (done) break;
      reader.push(decoder.decode(value, { stream: true }));
    }
    const facts = reader.finish();
    if (!facts) throw new Error("Report cut short");
    return facts;
  });

export interface EsefAccounts extends Accounts {
  /** Page where people can read the latest report. */
  url: string | null;
  /** False when an older report could not be downloaded, which can leave the growth unknown. */
  complete: boolean;
}

/** Accounts from the last four annual reports, or null when the site has none for this company. */
export async function readEsefAccounts(lei: string): Promise<EsefAccounts | null> {
  const { data } = await filings([{ name: "entity.identifier", op: "eq", val: lei }], 50);
  const reports = latestReports(data.map((f) => f.attributes));
  const [latest] = reports;
  if (!latest) return null;
  const read = await Promise.allSettled(reports.map((r) => readFacts(r.json_url ?? "")));
  // Without the latest report, the figures would silently be a year old.
  if (read[0]?.status !== "fulfilled") throw new EsefUnavailable();
  const facts = read.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const accounts = readAccounts(facts);
  if (!accounts) return null;
  const page = latest.viewer_url ?? latest.report_url;
  return {
    ...accounts,
    url: page && new URL(page, SITE).href,
    complete: facts.length === reports.length,
  };
}
