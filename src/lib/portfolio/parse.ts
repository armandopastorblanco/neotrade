/** What a movement does to the portfolio. "inconnu" waits in the "to check" list. */
export type Kind =
  | "achat"
  | "vente"
  | "dividende"
  | "impot"
  | "depot"
  | "retrait"
  | "frais"
  | "remboursement"
  | "capital"
  | "division"
  | "inconnu";

/**
 * Why a movement needs a look. "type" and "valeur" keep it out of every calculation; "taux" and
 * "quantite" only say that one of its numbers is not the one in the file, and "ecart" that
 * quantity x price is far from the amount.
 */
export type Issue = "type" | "valeur" | "taux" | "quantite" | "ecart";

export interface ParsedMovement {
  /** Null when the date cannot be read. */
  occurred_at: string | null;
  ticker: string | null;
  type: string;
  kind: Kind;
  quantity: number | null;
  price: number | null;
  /** With the sign of the file. */
  amount: number | null;
  currency: string | null;
  /** Dollars for one euro. */
  fx_rate: number | null;
  issues: Issue[];
  /** The line as it came, for the "to check" list. */
  raw: string;
}

export interface ParseReport {
  lines: number;
  blank: number;
  duplicates: number;
  transfers: number;
}

export const COLUMNS = [
  "Date",
  "Ticker",
  "Type",
  "Quantity",
  "Price per share",
  "Total Amount",
  "Currency",
  "FX Rate",
] as const;
type Column = (typeof COLUMNS)[number];

export class MissingColumns extends Error {
  constructor(readonly columns: string[]) {
    super(`Missing columns: ${columns.join(", ")}`);
  }
}

const KINDS: Record<string, Kind> = {
  "BUY - MARKET": "achat",
  "BUY - LIMIT": "achat",
  "SELL - MARKET": "vente",
  "SELL - LIMIT": "vente",
  "SELL - STOP": "vente",
  DIVIDEND: "dividende",
  "DIVIDEND TAX (CORRECTION)": "impot",
  "CASH TOP-UP": "depot",
  "CASH WITHDRAWAL": "retrait",
  "CUSTODY FEE": "frais",
  "CUSTODY FEE REVERSAL": "remboursement",
  "RETURN OF CAPITAL": "capital",
  "STOCK SPLIT": "division",
};
const INTERNAL_TRANSFER = "TRANSFER FROM REVOLUT TRADING LTD TO REVOLUT SECURITIES EUROPE UAB";
export const NEEDS_TICKER: ReadonlySet<Kind> = new Set<Kind>([
  "achat",
  "vente",
  "dividende",
  "impot",
  "capital",
  "division",
]);
export const CURRENCIES = new Set(["EUR", "USD"]);
/** Largest gap between quantity x price and the amount before the quantity is worked out again. */
export const MAX_GAP = 0.05;

/** Rows of a CSV file. Quotes protect separators, line breaks and doubled quotes. */
export function readCsv(text: string, separator = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const char = input[i] ?? "";
    if (quoted) {
      if (char !== '"') cell += char;
      else if (input[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  if (cell || row.length > 0) rows.push([...row, cell]);
  return rows;
}

export interface Table {
  separator: string;
  header: string[];
  rows: string[][];
}

/** Reads a file whose separator is the comma, the semicolon or the tab its first line uses most. */
export function readTable(text: string): Table {
  const firstLine = text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  const bare = firstLine.replace(/"[^"]*"/g, "");
  const count = (separator: string) => bare.split(separator).length;
  const [separator = ","] = [",", ";", "\t"].sort((a, b) => count(b) - count(a));
  const [header = [], ...rows] = readCsv(text, separator);
  return { separator, header: header.map((name) => name.trim()), rows };
}

/** "1,200.00000000" is 1200: the comma only separates thousands in this file. */
export function readNumber(text: string): number | null {
  const plain = text.trim().replaceAll(",", "");
  return /^-?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : null;
}

/** "USD -1200.5" gives the currency and the number. */
export function readAmount(text: string): { currency: string; value: number } | null {
  const match = /^(-?)\s*([A-Z]{3})\s*(\S+)$/.exec(text.trim());
  const value = readNumber(match?.[3] ?? "");
  if (!match?.[2] || value === null) return null;
  return { currency: match[2], value: match[1] ? -value : value };
}

/** Dollars for one euro. "9941" lost its decimal point and means 0.9941. Null when unreadable. */
export function readRate(text: string, currency: string | null): number | null {
  if (currency === "EUR") return 1;
  const value = readNumber(text);
  if (value === null || value <= 0) return null;
  return value > 100 ? value / 10_000 : value;
}

/** ISO date in UTC, always with six decimals, so that text order is time order. */
export function readInstant(text: string): string | null {
  const match =
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?\d*(?:Z|\+00(?::?00)?)$/.exec(
      text.trim(),
    );
  if (!match?.[1] || Number.isNaN(Date.parse(`${match[1]}Z`))) return null;
  return `${match[1]}.${(match[2] ?? "").padEnd(6, "0")}Z`;
}

const digits = (text: string) => text.replace(/\D/g, "").replace(/^0+|0+$/g, "").length;

/**
 * The same movement can come twice, and one of the copies may have lost its decimal point
 * ("438772896" for "4.38772896") or its rate. Each number comes from the more precise copy.
 */
function bestCells(copies: Record<Column, string>[]): Record<Column, string> {
  const [first, ...others] = copies;
  const best = { ...first } as Record<Column, string>;
  for (const copy of others) {
    if (copy.Quantity.includes(".") && !best.Quantity.includes(".")) best.Quantity = copy.Quantity;
    if (!best["Price per share"].trim()) best["Price per share"] = copy["Price per share"];
    const known = readNumber(best["FX Rate"]) !== null;
    const offered = readNumber(copy["FX Rate"]) !== null;
    if (offered && (!known || digits(copy["FX Rate"]) > digits(best["FX Rate"])))
      best["FX Rate"] = copy["FX Rate"];
  }
  return best;
}

function readMovement(cells: Record<Column, string>): ParsedMovement {
  const type = cells.Type.trim();
  const kind = KINDS[type.toUpperCase()] ?? "inconnu";
  const ticker = cells.Ticker.trim().toUpperCase() || null;
  const total = readAmount(cells["Total Amount"]);
  const currency = cells.Currency.trim().toUpperCase() || total?.currency || null;
  const unit = cells["Price per share"].trim() ? readAmount(cells["Price per share"]) : null;
  const price = unit && unit.currency === currency && unit.value > 0 ? unit.value : null;
  const amount = total?.value ?? null;
  let quantity = readNumber(cells.Quantity);
  const issues: Issue[] = [];

  const occurred_at = readInstant(cells.Date);
  const isTrade = kind === "achat" || kind === "vente";
  if (kind === "inconnu") issues.push("type");
  else {
    if (isTrade && amount !== null && price !== null) {
      const gap = Math.abs((quantity ?? 0) * price - Math.abs(amount));
      if (gap > Math.abs(amount) * MAX_GAP) {
        quantity = Math.abs(amount) / price;
        issues.push("quantite");
      }
    }
    const readable =
      occurred_at !== null &&
      total !== null &&
      total.currency === currency &&
      CURRENCIES.has(total.currency) &&
      (!NEEDS_TICKER.has(kind) || ticker !== null) &&
      (!(isTrade || kind === "division") || (quantity !== null && quantity > 0));
    if (!readable) issues.push("valeur");
  }
  const fx_rate = readRate(cells["FX Rate"], currency);
  if (fx_rate === null) issues.push("taux");

  return {
    occurred_at,
    ticker,
    type,
    kind,
    quantity,
    price,
    amount,
    currency,
    fx_rate,
    issues,
    raw: COLUMNS.map((c) => cells[c].trim()).join(" | "),
  };
}

/** What makes two lines the same movement: date, type, ticker and amount, however written. */
function identity(cells: Record<Column, string>): string {
  const amount = readAmount(cells["Total Amount"]);
  return [
    readInstant(cells.Date) ?? cells.Date.trim(),
    cells.Type.trim().toUpperCase(),
    cells.Ticker.trim().toUpperCase(),
    amount ? `${amount.currency} ${amount.value}` : cells["Total Amount"].trim(),
  ].join("|");
}

/** Reads a whole Revolut export. Every line is either a movement or counted in the report. */
export function parseMovements(source: string | Table): {
  movements: (ParsedMovement & { identity: string; line: number })[];
  report: ParseReport;
} {
  const { header, rows } = typeof source === "string" ? readTable(source) : source;
  const index = new Map(header.map((name, i) => [name.trim().toLowerCase(), i]));
  const missing = COLUMNS.filter((c) => !index.has(c.toLowerCase()));
  if (missing.length > 0) throw new MissingColumns([...missing]);

  const report: ParseReport = { lines: rows.length, blank: 0, duplicates: 0, transfers: 0 };
  const groups = new Map<string, { line: number; copies: Record<Column, string>[] }>();
  for (const [i, row] of rows.entries()) {
    const cells = Object.fromEntries(
      COLUMNS.map((c) => [c, row[index.get(c.toLowerCase()) ?? -1] ?? ""]),
    ) as Record<Column, string>;
    if (COLUMNS.every((c) => !cells[c].trim())) {
      report.blank += 1;
      continue;
    }
    const key = identity(cells);
    const group = groups.get(key);
    if (group) {
      group.copies.push(cells);
      report.duplicates += 1;
    } else groups.set(key, { line: i + 2, copies: [cells] });
  }

  const movements = [...groups].flatMap(([key, { line, copies }]) => {
    const cells = bestCells(copies);
    if (cells.Type.trim().toUpperCase() === INTERNAL_TRANSFER) {
      report.transfers += 1;
      return [];
    }
    return [{ ...readMovement(cells), identity: key, line }];
  });
  movements.sort((a, b) => (a.occurred_at ?? "").localeCompare(b.occurred_at ?? ""));
  return { movements, report };
}
