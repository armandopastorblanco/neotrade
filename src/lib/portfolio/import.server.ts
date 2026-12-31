import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { readDailyRates } from "@/lib/exchange-rate";
import { parisNow } from "@/lib/format";
import { confirmOrders, refreshExecutions, ticketsOf } from "@/lib/orders.server";
import {
  computeBook,
  countable,
  titleKey,
  type Movement,
  type Title,
} from "@/lib/portfolio/compute";
import {
  applyPlan,
  isSameMovement,
  matchManual,
  planImport,
  type Choices,
  type ImportPlan,
} from "@/lib/portfolio/match";
import {
  columnMappingSchema,
  headerKey,
  isIsin,
  readFile,
  withDayRates,
  type ColumnMapping,
  type FileReading,
  type ImportLine,
  type LineError,
  type MappingRequest,
} from "@/lib/portfolio/model";
import { MissingColumns, readTable } from "@/lib/portfolio/parse";
import {
  MAX_FILE_BYTES,
  type SheetFailure,
  type Source,
  type SyncReport,
} from "@/lib/portfolio/report";
import {
  downloadSheet,
  readSheetLink,
  SheetError,
  type SheetAddress,
} from "@/lib/portfolio/sheet.server";
import {
  loadMappings,
  loadMovements,
  refreshPrices,
  refreshHeldQuotes,
  revalue,
} from "@/lib/portfolio/sync.server";

const PAGE = 1000;
const CHUNK = 500;
/** Lines the preview spells out. The counts always cover all of them. */
const SHOWN = 200;

type Line = ImportLine & { fingerprint: string };

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The text of a CSV file. Anything else, a workbook or a web page, is refused. */
export function decodeCsv(bytes: Uint8Array): string {
  if (bytes.length > MAX_FILE_BYTES) throw new SheetError("large");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Excel still saves CSV files in the old Windows alphabet.
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000e-\u001f]/.test(text) || /^\s*(<|\{|\[|%PDF)/.test(text))
    throw new SheetError("text");
  if (!text.trim()) throw new SheetError("empty");
  if (readTable(text).header.length < 2) throw new SheetError("text");
  return text;
}

async function savedMapping(userId: string, header: string[]): Promise<ColumnMapping | null> {
  const { data, error } = await supabaseAdmin
    .from("import_mappings")
    .select("mapping")
    .eq("user_id", userId)
    .eq("headers", headerKey(header))
    .maybeSingle();
  if (error) throw error;
  return columnMappingSchema.safeParse(data?.mapping).data ?? null;
}

/** Fingerprint of every movement kept, with where it came from. */
async function knownFingerprints(userId: string): Promise<Map<string, string>> {
  const known = new Map<string, string>();
  for (;;) {
    const { data, error } = await supabaseAdmin
      .from("portfolio_movements")
      .select("fingerprint, source")
      .eq("user_id", userId)
      .order("fingerprint")
      .range(known.size, known.size + PAGE - 1);
    if (error) throw error;
    if (data.length === 0) return known;
    data.forEach((row) => known.set(row.fingerprint, row.source));
  }
}

interface Prepared {
  reading: FileReading;
  lines: Line[];
  plan: ImportPlan<Line>;
  known: Map<string, string>;
  movements: Awaited<ReturnType<typeof loadMovements>>;
  /** Set when the owner linked the columns: kept once they confirm. */
  mapping: { headers: string; value: ColumnMapping } | null;
  wasSaved: boolean;
  symbolOf: (title: Title) => string | null;
}

/** Reads a file and works out what importing it would do. Writes nothing. */
async function prepare(
  userId: string,
  text: string,
  {
    mapping = null,
    choices = {},
    canAsk = true,
    remap = false,
  }: {
    mapping?: ColumnMapping | null;
    choices?: Choices;
    canAsk?: boolean;
    remap?: boolean;
  },
): Promise<Prepared | MappingRequest> {
  const { header } = readTable(text);
  const saved = mapping ? null : await savedMapping(userId, header);
  let reading: ReturnType<typeof readFile>;
  try {
    reading = readFile(text, mapping ?? saved, parisNow().day, { canAsk, mustAsk: remap });
  } catch (error) {
    if (error instanceof MissingColumns) throw new SheetError("columns", error.columns.join(", "));
    throw error;
  }
  if (reading.format === "a-relier") return reading.request;
  if (reading.lines.length === 0 && reading.errors.length === 0) throw new SheetError("empty");

  const usd = reading.lines.filter((l) => l.currency === "USD" && l.occurred_at);
  // Revolut writes its own rate on each line, and keeps its rule for the unreadable ones.
  if (reading.format !== "revolut" && usd.length > 0) {
    const days = usd.map((l) => l.occurred_at?.slice(0, 10) ?? "").sort();
    const rateOn = await readDailyRates("EUR", "USD", days[0] ?? "", days.at(-1));
    if (rateOn) reading = { ...reading, lines: withDayRates(reading.lines, rateOn) };
  }
  const [lines, known, movements, mappings] = await Promise.all([
    Promise.all(reading.lines.map(async (l) => ({ ...l, fingerprint: await sha256(l.identity) }))),
    knownFingerprints(userId),
    loadMovements(userId),
    loadMappings(userId),
  ]);
  const symbols = new Map(mappings.map((row) => [titleKey(row), row.symbol]));
  const symbolOf = (title: Title) => symbols.get(titleKey(title)) ?? null;
  const manual = movements.filter((m) => m.source === "manuel");
  const used = mapping ?? saved;
  return {
    reading,
    lines,
    known,
    movements,
    symbolOf,
    plan: planImport(lines, new Set(known.keys()), manual, symbolOf, choices),
    mapping:
      reading.format === "autre" && used ? { headers: headerKey(header), value: used } : null,
    wasSaved: reading.format === "autre" && saved !== null,
  };
}

/** Adds the new lines and puts those that repeat a typed movement in its place. */
async function write(
  userId: string,
  { plan, lines, known, reading }: Prepared,
  source: "csv" | "sheet",
): Promise<{ report: SyncReport; since: string | undefined; replacedIds: string[] }> {
  const rowOf = ({ identity: _i, line: _l, name: _n, isin: _s, ...row }: Line) => ({
    ...row,
    user_id: userId,
    source,
  });
  const add = [...plan.add];
  const replacedIds: string[] = [];
  for (const { line, id } of plan.replace) {
    // In place: the note and the link with an order stay on the row.
    const { data, error } = await supabaseAdmin
      .from("portfolio_movements")
      .update(rowOf(line))
      .eq("id", id)
      .eq("user_id", userId)
      .eq("source", "manuel")
      .select("id");
    if (error) throw error;
    if (data.length > 0) replacedIds.push(id);
    else add.push(line); // Deleted in the meantime.
  }
  for (let i = 0; i < add.length; i += CHUNK) {
    const { error } = await supabaseAdmin
      .from("portfolio_movements")
      .upsert(add.slice(i, i + CHUNK).map(rowOf), {
        onConflict: "user_id,fingerprint",
        ignoreDuplicates: true,
      });
    if (error) throw error;
  }

  const titles = new Map<string, Line>();
  for (const line of lines)
    if (line.ticker && (line.currency === "USD" || line.currency === "EUR")) {
      const key = titleKey({ ticker: line.ticker, currency: line.currency });
      if (!titles.get(key)?.name) titles.set(key, line);
    }
  if (titles.size > 0) {
    const { error } = await supabaseAdmin.from("ticker_mapping").upsert(
      [...titles.values()].map(({ ticker, currency, name, isin }) => ({
        ticker: ticker ?? "",
        currency: currency ?? "",
        user_id: userId,
        imported_name: name?.slice(0, 200) ?? null,
        isin,
        // A dollar ticker is the American symbol itself. The owner chooses all the others.
        symbol: currency === "USD" && ticker && !isIsin(ticker) ? ticker : null,
      })),
      { onConflict: "user_id,ticker,currency", ignoreDuplicates: true },
    );
    if (error) throw error;
  }

  const inFile = new Set(lines.map((l) => l.fingerprint));
  const changed = [...plan.add, ...plan.replace.map((r) => r.line)]
    .flatMap((l) => l.occurred_at?.slice(0, 10) ?? [])
    .sort();
  return {
    replacedIds,
    since: changed[0],
    report: {
      ...reading.report,
      source,
      imported: add.length + replacedIds.length,
      known: plan.known,
      gone:
        source === "sheet"
          ? [...known].filter(([f, from]) => from === "sheet" && !inFile.has(f)).length
          : 0,
      errors: reading.errors.length,
      replaced: replacedIds.length,
      held: plan.questions.length,
    },
  };
}

/** Brings prices, positions, orders and sell cards in line with the movements. */
async function bringUpToDate(
  userId: string,
  {
    since,
    replacedIds,
    quotesRead = false,
  }: { since?: string | undefined; replacedIds: string[]; quotesRead?: boolean },
) {
  const movements = await loadMovements(userId);
  await refreshPrices(userId, movements);
  if (!quotesRead) await refreshHeldQuotes(userId, { value: false });
  await revalue(userId, since);
  await refreshExecutions(userId, await ticketsOf(userId, replacedIds), movements);
  await confirmOrders(userId, movements);
  // Loaded here: the sell signals use the scan, which reads the portfolio.
  const { checkSales } = await import("@/lib/sales.server");
  await checkSales(userId).catch((failure: unknown) => {
    // The portfolio itself is up to date, and the next morning checks again.
    console.error("The sell signals could not be checked", failure);
  });
}

const saveSync = async (userId: string, row: Record<string, unknown>) => {
  const { error } = await supabaseAdmin
    .from("portfolio_sync")
    .upsert({ ...row, user_id: userId }, { onConflict: "user_id" });
  if (error) throw error;
};

export async function sheetOf(userId: string): Promise<SheetAddress | null> {
  const { data, error } = await supabaseAdmin
    .from("portfolio_sheets")
    .select("sheet_id, tab_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** Everyone who connected a sheet. */
export async function sheetOwners(): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from("portfolio_sheets")
    .select("user_id")
    .order("user_id")
    .limit(PAGE);
  if (error) throw error;
  return data.map((row) => row.user_id);
}

/**
 * Reads the person's sheet, then prices and values. When the sheet cannot be read, everything
 * already imported stays as it was and the page says why.
 */
export async function syncPortfolio(userId: string): Promise<{ error: SheetFailure | null }> {
  const attempted_at = new Date().toISOString();
  // Quote failures do not prevent the sheet import; each held title keeps its last quote.
  await refreshHeldQuotes(userId).catch((failure: unknown) =>
    console.error("Quote refresh failed", failure),
  );
  let done: Awaited<ReturnType<typeof write>>;
  try {
    const sheet = await sheetOf(userId);
    if (!sheet) return { error: "secret" };
    const text = decodeCsv(await downloadSheet(sheet));
    const prepared = await prepare(userId, text, { canAsk: false });
    if (!("plan" in prepared)) throw new SheetError("mapping");
    done = await write(userId, prepared, "sheet");
  } catch (failure) {
    if (!(failure instanceof SheetError)) throw failure;
    await saveSync(userId, {
      attempted_at,
      error: failure.reason,
      error_detail: failure.detail,
    });
    return { error: failure.reason };
  }
  await saveSync(userId, {
    attempted_at,
    error: null,
    error_detail: null,
    report: { ...done.report },
  });
  // A week already measured keeps its value, unless a typed movement was replaced.
  await bringUpToDate(userId, {
    ...done,
    since: done.report.replaced > 0 ? done.since : undefined,
  });
  const now = new Date().toISOString();
  await saveSync(userId, { synced_at: now, sheet_synced_at: now });
  return { error: null };
}

/** People with a sheet that Google did not give at the last reading. */
export async function unansweredSheets(): Promise<string[]> {
  const [owners, { data, error }] = await Promise.all([
    sheetOwners(),
    supabaseAdmin
      .from("portfolio_sync")
      .select("user_id")
      .eq("error", "unavailable")
      .order("user_id")
      .limit(PAGE),
  ]);
  if (error) throw error;
  return data.map((row) => row.user_id).filter((id) => owners.includes(id));
}

/** One person's trouble must not keep the others from being synced, so nothing is thrown. */
export async function syncForWorkflow(
  userId: string,
): Promise<{ userId: string; error: SheetFailure | null }> {
  try {
    return { userId, ...(await syncPortfolio(userId)) };
  } catch (failure) {
    console.error("A portfolio could not be synced", failure);
    return { userId, error: "unavailable" };
  }
}

export interface MovementSummary {
  day: string;
  kind: string;
  ticker: string | null;
  currency: string | null;
  quantity: number | null;
  amount: number | null;
}
export interface ImportPreview {
  format: FileReading["format"];
  report: FileReading["report"];
  errors: LineError[];
  errorCount: number;
  /** Revolut's unreadable lines are kept in the "to check" list; the others are left out. */
  keepsErrors: boolean;
  /** Lines counted with a number that is not quite the file's. */
  warnings: number;
  fresh: number;
  known: number;
  /** Movements typed by hand that give way to their imported line. */
  replaced: number;
  questions: {
    key: string;
    line: MovementSummary;
    candidates: (MovementSummary & { id: string })[];
  }[];
  /** New lines that look like a movement already imported from elsewhere. */
  twins: number;
  positions: (Title & {
    name: string | null;
    quantity: number;
    averageCost: number;
    before: number;
  })[];
  /** Stocks with more shares sold than bought. */
  negative: string[];
  /** Estimated cash falls below zero: deposits are missing. */
  lacksDeposits: boolean;
  usesSavedMapping: boolean;
}

const summary = (m: Movement): MovementSummary => ({
  day: m.occurred_at?.slice(0, 10) ?? "",
  kind: m.kind,
  ticker: m.ticker,
  currency: m.currency,
  quantity: m.quantity,
  amount: m.amount,
});

async function describe(userId: string, prepared: Prepared): Promise<ImportPreview> {
  const { reading, plan, lines, movements, symbolOf } = prepared;
  const mappings = new Map((await loadMappings(userId)).map((row) => [titleKey(row), row]));
  const names = new Map(
    lines.flatMap((l) =>
      l.ticker && l.name
        ? [[titleKey({ ticker: l.ticker, currency: l.currency ?? "" }), l.name] as const]
        : [],
    ),
  );
  const before = computeBook(movements);
  const after = computeBook(applyPlan(movements, plan));
  const fresh = [...plan.add, ...plan.replace.map((r) => r.line)];
  const blocked = (l: Line) => l.issues.includes("type") || l.issues.includes("valeur");
  const errors: LineError[] = [
    ...reading.errors,
    ...fresh.filter(blocked).map((l) => ({
      line: l.line,
      raw: l.raw,
      reasons: [l.issues.includes("type") ? ("type" as const) : ("valeur" as const)],
    })),
  ].sort((a, b) => a.line - b.line);
  const byId = new Map(movements.map((m) => [m.id, m]));
  const imported = movements.filter((m) => m.source !== "manuel");
  const byDay = new Map<string, Movement[]>();
  for (const m of countable(imported)) {
    const day = m.at.slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), m]);
  }
  const rate = fresh.filter((l) => l.currency === "USD" && l.fx_rate).at(-1)?.fx_rate ?? 1.1;
  const cash = Object.entries(after.cash).reduce(
    (sum, [currency, value]) => sum + (currency === "USD" ? value / rate : value),
    0,
  );
  return {
    format: reading.format,
    report: reading.report,
    errors: errors.slice(0, SHOWN),
    errorCount: errors.length,
    keepsErrors: reading.format === "revolut",
    warnings: fresh.filter((l) => !blocked(l) && l.issues.length > 0).length,
    fresh: plan.add.length,
    known: plan.known,
    replaced: plan.replace.length,
    questions: plan.questions.map(({ line, ids }) => ({
      key: line.fingerprint,
      line: summary(line),
      candidates: ids.flatMap((id) => {
        const m = byId.get(id);
        return m ? [{ ...summary(m), id }] : [];
      }),
    })),
    twins: plan.add.filter((l) =>
      byDay.get(l.occurred_at?.slice(0, 10) ?? "")?.some((m) => isSameMovement(l, m, symbolOf, 0)),
    ).length,
    positions: after.open
      .map((p) => ({
        ticker: p.ticker,
        currency: p.currency,
        name: mappings.get(titleKey(p))?.name ?? names.get(titleKey(p)) ?? null,
        quantity: p.quantity,
        averageCost: p.averageCost,
        before: before.open.find((b) => titleKey(b) === titleKey(p))?.quantity ?? 0,
      }))
      .sort((a, b) => b.quantity * b.averageCost - a.quantity * a.averageCost),
    negative: after.titles.filter((t) => t.remaining < 0).map((t) => t.ticker),
    lacksDeposits: cash < -1,
    usesSavedMapping: prepared.wasSaved,
  };
}

/** A file dropped on the page, a pasted link, or the sheet already connected. */
export type ImportInput = { bytes: Uint8Array } | { link: string } | { connected: true };

export interface ImportOptions {
  mapping: ColumnMapping | null;
  choices: Choices;
  /** The owner wants to change how their columns are linked. */
  remap?: boolean;
}

export type PreviewResult =
  | { state: "preview"; preview: ImportPreview }
  | { state: "mapping"; request: MappingRequest }
  | { state: "error"; reason: SheetFailure; detail: string | null };

async function readInput(userId: string, input: ImportInput) {
  if ("bytes" in input) return { text: decodeCsv(input.bytes), sheet: null };
  const sheet = "link" in input ? readLink(input.link) : await sheetOf(userId);
  if (!sheet) throw new SheetError("secret");
  return { text: decodeCsv(await downloadSheet(sheet)), sheet };
}

function readLink(link: string): SheetAddress {
  const sheet = readSheetLink(link);
  if (!sheet) throw new SheetError("link");
  return sheet;
}

const failureOf = (error: unknown): PreviewResult => {
  if (!(error instanceof SheetError)) throw error;
  return { state: "error", reason: error.reason, detail: error.detail };
};

export async function previewImport(
  userId: string,
  input: ImportInput,
  { mapping, choices, remap = false }: ImportOptions,
): Promise<PreviewResult> {
  try {
    const { text } = await readInput(userId, input);
    const prepared = await prepare(userId, text, { mapping, choices, remap });
    if (!("plan" in prepared)) return { state: "mapping", request: prepared };
    return { state: "preview", preview: await describe(userId, prepared) };
  } catch (error) {
    return failureOf(error);
  }
}

/**
 * Carries out what the owner confirmed. The file is read again rather than kept, so when the
 * result would differ from what they saw, they see the new preview instead.
 */
export async function confirmImport(
  userId: string,
  input: ImportInput,
  { mapping, choices, seen }: ImportOptions & { seen: { fresh: number; replaced: number } },
): Promise<PreviewResult | { state: "done"; report: SyncReport }> {
  let done: Awaited<ReturnType<typeof write>>;
  const attempted_at = new Date().toISOString();
  const source: Exclude<Source, "manuel"> = "bytes" in input ? "csv" : "sheet";
  try {
    const { text, sheet } = await readInput(userId, input);
    const prepared = await prepare(userId, text, { mapping, choices });
    if (!("plan" in prepared)) return { state: "mapping", request: prepared };
    const { plan } = prepared;
    // Every answer turned a question into one or the other.
    const answered = Object.values(choices);
    const isAsSeen =
      plan.questions.length === 0 &&
      plan.add.length === seen.fresh + answered.filter((id) => id === null).length &&
      plan.replace.length === seen.replaced + answered.filter((id) => id !== null).length;
    // Without the answers, so that the owner gives them again on what they now see.
    if (!isAsSeen) return await previewImport(userId, input, { mapping, choices: {} });

    if (prepared.mapping) {
      const { error } = await supabaseAdmin.from("import_mappings").upsert(
        {
          user_id: userId,
          headers: prepared.mapping.headers,
          mapping: { ...prepared.mapping.value },
          updated_at: attempted_at,
        },
        { onConflict: "user_id,headers" },
      );
      if (error) throw error;
    }
    if (sheet && "link" in input) {
      const { error } = await supabaseAdmin
        .from("portfolio_sheets")
        .upsert(
          { ...sheet, user_id: userId, connected_at: attempted_at },
          { onConflict: "user_id" },
        );
      if (error) throw error;
    }
    done = await write(userId, prepared, source);
  } catch (error) {
    return failureOf(error);
  }
  await saveSync(userId, {
    attempted_at,
    report: { ...done.report },
    ...(source === "sheet" && { error: null, error_detail: null }),
  });
  await bringUpToDate(userId, done);
  const now = new Date().toISOString();
  if ((await loadMovements(userId)).length > 0)
    await saveSync(userId, {
      synced_at: now,
      ...(source === "sheet" ? { sheet_synced_at: now } : { csv_imported_at: now }),
    });
  return { state: "done", report: done.report };
}

/**
 * Once an imported code is associated with a stock, the movements typed under another code of the
 * same stock join it, and those an imported line repeats give way to it.
 */
export async function joinManual(userId: string, title: Title): Promise<{ held: number }> {
  const [movements, mappings] = await Promise.all([loadMovements(userId), loadMappings(userId)]);
  const own = mappings.find((row) => titleKey(row) === titleKey(title));
  const isOf = (m: Movement, t: Title) => m.ticker === t.ticker && m.currency === t.currency;
  const isImported = (t: Title) => movements.some((m) => m.source !== "manuel" && isOf(m, t));
  if (!own?.symbol) return { held: 0 };
  if (!isImported(title)) {
    // The other way round: the code typed by hand is the one just associated.
    const main = mappings.find(
      (row) => row.symbol === own.symbol && row.currency === own.currency && isImported(row),
    );
    return main ? joinManual(userId, main) : { held: 0 };
  }
  const imported = movements.filter((m) => m.source !== "manuel" && isOf(m, title));
  const twins = mappings.filter(
    (row) =>
      row.symbol === own.symbol &&
      row.currency === own.currency &&
      row.ticker !== own.ticker &&
      // Two codes of the broker for one stock stay apart.
      !isImported(row),
  );
  const typed = movements.filter((m) => m.source === "manuel" && twins.some((row) => isOf(m, row)));
  if (typed.length === 0) return { held: 0 };
  const matches = matchManual(imported, typed, () => own.symbol);
  const replaced = new Set<string>();
  let held = 0;
  for (const [line, match] of matches) {
    if (match.state === "ask") {
      held += 1;
      continue;
    }
    const manual = await supabaseAdmin
      .from("portfolio_movements")
      .select("note")
      .eq("id", match.id)
      .single();
    if (manual.error) throw manual.error;
    const linked = await supabaseAdmin
      .from("order_executions")
      .update({ movement_id: line.id })
      .eq("movement_id", match.id)
      .eq("user_id", userId);
    // 23505: the imported line already confirms an order of its own.
    if (linked.error && linked.error.code !== "23505") throw linked.error;
    if (manual.data.note) {
      const noted = await supabaseAdmin
        .from("portfolio_movements")
        .update({ note: manual.data.note })
        .eq("id", line.id);
      if (noted.error) throw noted.error;
    }
    const gone = await supabaseAdmin.from("portfolio_movements").delete().eq("id", match.id);
    if (gone.error) throw gone.error;
    replaced.add(line.id);
  }
  for (const row of twins) {
    const tables = [
      "portfolio_movements",
      "order_tickets",
      "position_stops",
      "position_targets",
    ] as const;
    for (const table of tables) {
      const moved = await supabaseAdmin
        .from(table)
        .update({ ticker: own.ticker })
        .eq("user_id", userId)
        .eq("ticker", row.ticker)
        .eq("currency", row.currency);
      // 23505: the broker's code already has its own stop or target, which stays.
      if (moved.error && moved.error.code !== "23505") throw moved.error;
    }
    const { error } = await supabaseAdmin
      .from("ticker_mapping")
      .delete()
      .eq("user_id", userId)
      .eq("ticker", row.ticker)
      .eq("currency", row.currency);
    if (error) throw error;
  }
  const since = typed.map((m) => m.occurred_at?.slice(0, 10) ?? "9999").sort()[0];
  await revalue(userId, since);
  await refreshExecutions(
    userId,
    await ticketsOf(userId, [...replaced]),
    await loadMovements(userId),
  );
  return { held };
}
