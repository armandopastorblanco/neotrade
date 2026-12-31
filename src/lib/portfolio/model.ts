import { z } from "zod";

import {
  COLUMNS,
  CURRENCIES,
  MAX_GAP,
  NEEDS_TICKER,
  parseMovements,
  readTable,
  type Issue,
  type Kind,
  type ParsedMovement,
  type ParseReport,
  type Table,
} from "@/lib/portfolio/parse";

/** Movements a person can type or describe in the NeoTrade template. */
export const MODEL_KINDS = [
  "achat",
  "vente",
  "dividende",
  "depot",
  "retrait",
  "frais",
  "division",
  "capital",
] as const satisfies readonly Kind[];
export type ModelKind = (typeof MODEL_KINDS)[number];

/** How each type is written in the template, whatever the language of the app. */
const TYPE_NAMES: Record<ModelKind, string> = {
  achat: "achat",
  vente: "vente",
  dividende: "dividende",
  depot: "dépôt",
  retrait: "retrait",
  frais: "frais",
  division: "division",
  capital: "remboursement de capital",
};

export const FIELDS = [
  "date",
  "type",
  "symbole",
  "nom",
  "isin",
  "quantite",
  "prix",
  "montant",
  "devise",
  "frais",
  "taux",
] as const;
export type Field = (typeof FIELDS)[number];

export const MODEL_HEADERS: Record<Field, string> = {
  date: "Date",
  type: "Type",
  symbole: "Symbole",
  nom: "Nom",
  isin: "ISIN",
  quantite: "Quantité",
  prix: "Prix unitaire",
  montant: "Montant",
  devise: "Devise",
  frais: "Frais",
  taux: "Taux de change vers EUR",
};
const OPTIONAL = new Set<Field>(["isin", "frais", "taux"]);

/** Other names of the columns and types, only to prefill the screen where the owner links them. */
const COLUMN_HINTS: Record<Field, string[]> = {
  date: ["date", "trade date", "date operation", "fecha", "jour"],
  type: ["type", "operation", "action", "sens", "tipo", "transaction type", "side"],
  symbole: ["symbole", "symbol", "ticker", "code", "simbolo"],
  nom: ["nom", "name", "libelle", "titre", "produit", "product", "valeur", "nombre", "security"],
  isin: ["isin", "code isin"],
  quantite: ["quantite", "quantity", "qty", "nombre de titres", "shares", "cantidad", "titulos"],
  prix: ["prix unitaire", "prix", "cours", "price", "price per share", "precio"],
  montant: ["montant", "montant net", "total", "amount", "total amount", "net amount", "importe"],
  devise: ["devise", "currency", "divisa", "moneda", "ccy"],
  frais: ["frais", "commission", "commissions", "fee", "fees", "comision", "comisiones"],
  taux: ["taux de change vers eur", "taux de change", "taux", "exchange rate", "fx rate"],
};
const TYPE_HINTS: Record<ModelKind, string[]> = {
  achat: ["achat", "buy", "purchase", "compra", "bought"],
  vente: ["vente", "sell", "sale", "venta", "sold"],
  dividende: ["dividende", "dividend", "dividendo", "coupon"],
  depot: ["depot", "deposit", "versement", "deposito", "ingreso", "cash top-up"],
  retrait: ["retrait", "withdrawal", "retirada", "retiro"],
  frais: ["frais", "fee", "fees", "comision", "commission", "custody fee"],
  division: ["division", "split", "stock split"],
  capital: ["remboursement de capital", "return of capital", "devolucion de capital"],
};

/** Lower case, without accents, extra spaces or a note in brackets. */
export const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\(.*?\)/g, "")
    .replace(/[\s_]+/g, " ")
    .trim()
    .toLowerCase();

/** How a person linked the columns and the types of their own file to the template. */
export const columnMappingSchema = z.object({
  columns: z.partialRecord(z.enum(FIELDS), z.string().max(200)),
  /** For a file without a currency column: every line is in this one. */
  currency: z.enum(["EUR", "USD"]).nullable(),
  /** By label, without accents or capitals. */
  types: z.record(z.string().max(200), z.enum([...MODEL_KINDS, "ignorer"])),
});
export type ColumnMapping = z.infer<typeof columnMappingSchema>;

/** What is wrong with a line that is not imported. */
export type LineReason =
  "date" | "futur" | "type" | "titre" | "quantite" | "montant" | "devise" | "valeur";
export interface LineError {
  line: number;
  reasons: LineReason[];
  raw: string;
}

export interface ImportLine extends ParsedMovement {
  /** What makes two lines the same movement. */
  identity: string;
  line: number;
  fees: number | null;
  name: string | null;
  isin: string | null;
}

export interface FileReading {
  format: "revolut" | "neotrade" | "autre";
  lines: ImportLine[];
  /** Of the template and the linked files only: Revolut's lines are kept in the "to check" list. */
  errors: LineError[];
  report: ParseReport;
}

/** What the screen needs to link the columns of an unknown file. */
export interface MappingRequest {
  headers: string[];
  samples: string[][];
  /** The labels of each column that holds few enough of them to be the type. */
  values: Record<string, string[]>;
  suggestion: ColumnMapping;
}

const MAX_LABELS = 40;
const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;
export const isIsin = (text: string) => ISIN.test(text);

export const headerKey = (header: string[]) => header.map(plain).join("|").slice(0, 4000);

export function formatOf(header: string[]): "revolut" | "neotrade" | "autre" {
  const names = new Set(header.map(plain));
  const revolut = COLUMNS.filter((c) => names.has(plain(c))).length;
  // One or two columns short, it is still that export, and the message names what is missing.
  if (revolut >= COLUMNS.length - 2) return "revolut";
  const isModel = FIELDS.every((f) => OPTIONAL.has(f) || names.has(plain(MODEL_HEADERS[f])));
  return isModel ? "neotrade" : "autre";
}

function valuesOf({ header, rows }: Table): Record<string, string[]> {
  return Object.fromEntries(
    header.flatMap((name, i): [string, string[]][] => {
      const found = new Set(rows.map((row) => row[i]?.trim() ?? "").filter(Boolean));
      return name && found.size > 0 && found.size <= MAX_LABELS ? [[name, [...found]]] : [];
    }),
  );
}

function suggest(header: string[], values: Record<string, string[]>): ColumnMapping {
  const columns: ColumnMapping["columns"] = {};
  for (const field of FIELDS) {
    const taken = new Set(Object.values(columns));
    const name = COLUMN_HINTS[field]
      .map((hint) => header.find((h) => plain(h) === hint && !taken.has(h)))
      .find(Boolean);
    if (name) columns[field] = name;
  }
  return { columns, currency: null, types: suggestTypes(values[columns.type ?? ""] ?? []) };
}

export function suggestTypes(labels: string[]): ColumnMapping["types"] {
  return Object.fromEntries(
    labels.flatMap((label) => {
      const kind = MODEL_KINDS.find((k) => TYPE_HINTS[k].includes(plain(label)));
      return kind ? [[plain(label), kind]] : [];
    }),
  );
}

/** Whether a mapping says enough to read the file it was made for. */
export function isMappingComplete(mapping: ColumnMapping, header: string[]): boolean {
  const { columns, currency } = mapping;
  const has = (field: Field) => columns[field] !== undefined && header.includes(columns[field]);
  return (
    has("date") &&
    has("type") &&
    (has("montant") || (has("quantite") && has("prix"))) &&
    (has("devise") || currency !== null)
  );
}

/** ISO or dd/mm/yyyy, with a time or not. */
export function readDay(text: string): { day: string; time: string | null } | null {
  const match =
    /^(?:(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}))(?:[T\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?.*)?$/.exec(
      text.trim(),
    );
  if (!match) return null;
  const [year, month, date] = match[1]
    ? [match[1], match[2], match[3]]
    : [match[6], match[5], match[4]];
  const day = `${year}-${month?.padStart(2, "0")}-${date?.padStart(2, "0")}`;
  const time = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day) return null;
  if (!match[7]) return { day, time: null };
  const clock = `${match[7].padStart(2, "0")}:${match[8]}:${match[9] ?? "00"}`;
  return { day, time: Number.isNaN(Date.parse(`${day}T${clock}Z`)) ? null : clock };
}

type Decimal = "." | ",";

const bareNumber = (text: string) =>
  text
    .replace(/[\s\u00a0\u202f'’€$]|EUR|USD/gi, "")
    .replace(/[\u2212\u2013]/g, "-")
    .replace(/^\+/, "");

/** The sign that a number alone proves to be its decimal mark, null when it could be either. */
function decimalOf(number: string): Decimal | "none" | null {
  const comma = number.lastIndexOf(",");
  const dot = number.lastIndexOf(".");
  if (comma < 0 && dot < 0) return "none";
  if (comma >= 0 && dot >= 0) return comma > dot ? "," : ".";
  const mark: Decimal = comma >= 0 ? "," : ".";
  const parts = number.replace("-", "").split(mark);
  const other: Decimal = mark === "," ? "." : ",";
  if (parts.length > 2) return other;
  // "0,125" cannot be thousands, and neither can "12,5".
  if (parts[1]?.length !== 3 || /^0*$/.test(parts[0] ?? "") || (parts[0]?.length ?? 0) > 3)
    return mark;
  return null;
}

/** "1 234,56", "1.234,56", "1,234.56" or "1234.5". `usual` settles "1,234". */
export function readLooseNumber(text: string, usual: Decimal): number | null {
  const number = bareNumber(text);
  const mark = decimalOf(number) ?? usual;
  const normal =
    mark === "none" ? number : number.replaceAll(mark === "," ? "." : ",", "").replace(mark, ".");
  return /^-?(\d+\.?\d*|\.\d+)$/.test(normal) ? Number(normal) : null;
}

/** The decimal mark most numbers of the file prove, else the one that goes with its separator. */
function usualDecimal(cells: string[], separator: string): Decimal {
  let commas = 0;
  let dots = 0;
  for (const cell of cells) {
    const mark = decimalOf(bareNumber(cell));
    if (mark === ",") commas += 1;
    if (mark === ".") dots += 1;
  }
  if (commas === dots) return separator === "," ? "." : ",";
  return commas > dots ? "," : ".";
}

/** Within a day without hours, shares come in before they go out. */
const ORDER: ModelKind[] = [
  "depot",
  "achat",
  "division",
  "capital",
  "dividende",
  "vente",
  "retrait",
  "frais",
];
export const instantOf = (day: string, kind: ModelKind) =>
  `${day}T12:00:0${ORDER.indexOf(kind)}.000000Z`;

export const isTrade = (kind: Kind) => kind === "achat" || kind === "vente";
export const needsTitle = (kind: Kind) => NEEDS_TICKER.has(kind);

/** What the movement adds up to: fees raise a purchase and lower what is received. */
export function amountOf(
  kind: ModelKind,
  quantity: number | null,
  price: number | null,
  fees: number | null,
): number | null {
  if (quantity === null || price === null) return null;
  const gross = quantity * price;
  return kind === "achat" ? gross + (fees ?? 0) : gross - (fees ?? 0);
}

/** Same sign rules as a Revolut export: what leaves the account is negative. */
export function signedAmount(kind: ModelKind, amount: number): number {
  if (kind === "retrait" || kind === "frais") return -Math.abs(amount);
  return kind === "dividende" ? amount : Math.abs(amount);
}

/** Quantity x price is more than 5% away from the amount, fees counted or not. */
export function isAmountOff(
  kind: ModelKind,
  {
    quantity,
    price,
    amount,
    fees,
  }: Record<"quantity" | "price" | "amount" | "fees", number | null>,
): boolean {
  if (!isTrade(kind) || !quantity || !price || amount === null) return false;
  const total = Math.abs(amount);
  return [0, fees].every(
    (f) => Math.abs((amountOf(kind, quantity, price, f) ?? 0) - total) > total * MAX_GAP,
  );
}

const rounded = (value: number | null) => (value === null ? "" : String(+value.toFixed(8)));

/** Reads a file written on the template, or linked to it by its owner. */
export function parseModel(
  { separator, header, rows }: Table,
  mapping: ColumnMapping | null,
  today: string,
): Omit<FileReading, "format"> {
  const position = (field: Field) => {
    const name = mapping ? mapping.columns[field] : MODEL_HEADERS[field];
    if (name === undefined) return -1;
    return mapping ? header.indexOf(name) : header.findIndex((h) => plain(h) === plain(name));
  };
  const index = Object.fromEntries(FIELDS.map((f) => [f, position(f)])) as Record<Field, number>;
  const typeOf = (label: string): ModelKind | "ignorer" | undefined =>
    mapping
      ? mapping.types[plain(label)]
      : MODEL_KINDS.find((k) => plain(TYPE_NAMES[k]) === plain(label));
  const numeric = (["quantite", "prix", "montant", "frais", "taux"] as const).map((f) => index[f]);
  const decimal = usualDecimal(
    rows.flatMap((row) => numeric.map((i) => row[i] ?? "")),
    separator,
  );

  const report: ParseReport = { lines: rows.length, blank: 0, duplicates: 0, transfers: 0 };
  const lines: ImportLine[] = [];
  const errors: LineError[] = [];
  const seen = new Set<string>();

  for (const [i, row] of rows.entries()) {
    if (row.every((cell) => !cell.trim())) {
      report.blank += 1;
      continue;
    }
    const cell = (field: Field) => (row[index[field]] ?? "").trim();
    const kind = typeOf(cell("type"));
    if (kind === "ignorer") {
      report.transfers += 1;
      continue;
    }
    const reasons: LineReason[] = [];
    const number = (field: Field, reason: LineReason) => {
      const text = cell(field);
      if (!text) return null;
      const value = readLooseNumber(text, decimal);
      if (value === null && !reasons.includes(reason)) reasons.push(reason);
      return value;
    };
    const raw = row.map((c) => c.trim()).join(" | ");
    const line = i + 2;
    const date = readDay(cell("date"));
    if (!date) reasons.push("date");
    else if (date.day > today) reasons.push("futur");
    if (!kind) {
      errors.push({ line, reasons: [...reasons, "type"], raw });
      continue;
    }

    const isin = cell("isin").replace(/\s/g, "").toUpperCase();
    const ticker = needsTitle(kind)
      ? cell("symbole").replace(/\s+/g, " ").toUpperCase() || isin || null
      : null;
    if (needsTitle(kind) && (!ticker || ticker.length > 30)) reasons.push("titre");
    const quantity = needsTitle(kind) ? number("quantite", "quantite") : null;
    const units = quantity === null ? null : Math.abs(quantity);
    if ((isTrade(kind) || kind === "division") && !units && !reasons.includes("quantite"))
      reasons.push("quantite");
    const unit = number("prix", "montant");
    const price = isTrade(kind) && unit && unit > 0 ? unit : null;
    const paid = number("frais", "montant");
    const fees = paid === null ? null : Math.abs(paid);
    const typed = number("montant", "montant");
    const total = typed ?? (kind === "division" ? 0 : amountOf(kind, units, unit, fees));
    if (total === null && !reasons.includes("montant")) reasons.push("montant");
    const symbols: Record<string, string> = { "€": "EUR", $: "USD" };
    const written = mapping?.currency ?? cell("devise").toUpperCase();
    const currency = symbols[written] ?? written;
    if (!CURRENCIES.has(currency)) reasons.push("devise");
    if (reasons.length > 0 || !date || total === null) {
      errors.push({ line, reasons, raw });
      continue;
    }

    const occurred_at = date.time ? `${date.day}T${date.time}.000000Z` : instantOf(date.day, kind);
    const amount = signedAmount(kind, total);
    const identity = [
      "neotrade",
      occurred_at,
      kind,
      currency,
      ticker ?? "",
      rounded(amount),
      rounded(units),
    ].join("|");
    if (seen.has(identity)) {
      report.duplicates += 1;
      continue;
    }
    seen.add(identity);

    const issues: Issue[] = [];
    if (isAmountOff(kind, { quantity: units, price, amount, fees })) issues.push("ecart");
    // The template asks for the euros of one unit; movements keep the dollars of one euro.
    const toEur = cell("taux") ? readLooseNumber(cell("taux"), decimal) : null;
    const fx_rate = currency === "EUR" ? 1 : toEur && toEur > 0 ? 1 / toEur : null;
    if (fx_rate === null) issues.push("taux");
    lines.push({
      occurred_at,
      ticker,
      type: cell("type"),
      kind,
      quantity: units,
      price,
      amount,
      currency,
      fx_rate,
      issues,
      raw,
      identity,
      line,
      fees,
      name: cell("nom") || null,
      isin: isIsin(isin) ? isin : null,
    });
  }
  lines.sort((a, b) => (a.occurred_at ?? "").localeCompare(b.occurred_at ?? ""));
  return { lines, errors, report };
}

/**
 * Reads any accepted file. An unknown one comes back as a request to link its columns, unless
 * `mapping` already does. A label nobody linked asks again, except when nobody is there to answer.
 */
export function readFile(
  text: string,
  mapping: ColumnMapping | null,
  today: string,
  { canAsk = true, mustAsk = false } = {},
): FileReading | { format: "a-relier"; request: MappingRequest } {
  const table = readTable(text);
  const format = formatOf(table.header);
  if (format === "revolut") {
    const { movements, report } = parseMovements(table);
    const lines = movements.map((m) => ({ ...m, fees: null, name: null, isin: null }));
    return { format, lines, errors: [], report };
  }
  if (format === "neotrade") return { format, ...parseModel(table, null, today) };

  const values = valuesOf(table);
  const labels = values[mapping?.columns.type ?? ""] ?? [];
  const isKnown =
    !mustAsk &&
    mapping !== null &&
    isMappingComplete(mapping, table.header) &&
    (!canAsk || labels.every((label) => mapping.types[plain(label)] !== undefined));
  if (isKnown) return { format, ...parseModel(table, mapping, today) };
  return {
    format: "a-relier",
    request: {
      headers: table.header.filter(Boolean),
      samples: table.rows.slice(0, 3).map((row) => row.slice(0, table.header.length)),
      values,
      suggestion: mapping ?? suggest(table.header, values),
    },
  };
}

/** How far a typed rate may be from the central banks' before theirs is used instead. */
const RATE_GAP = 0.1;

/** Completes missing rates with those of the day, and replaces one typed upside down. */
export function withDayRates<
  T extends Pick<ImportLine, "occurred_at" | "currency" | "fx_rate" | "issues">,
>(lines: T[], rateOn: (day: string) => number | null): T[] {
  return lines.map((line) => {
    if (line.currency !== "USD" || !line.occurred_at) return line;
    const official = rateOn(line.occurred_at.slice(0, 10));
    if (official === null) return line;
    if (line.fx_rate === null)
      return { ...line, fx_rate: official, issues: line.issues.filter((i) => i !== "taux") };
    if (Math.abs(line.fx_rate / official - 1) <= RATE_GAP) return line;
    return { ...line, fx_rate: official, issues: [...line.issues, "taux"] };
  });
}

/** The template: its headers and one line of each common type. Excel splits it in each language. */
export function modelCsv(lang: "fr" | "en" | "es"): string {
  const separator = lang === "en" ? "," : ";";
  const number = (value: string) => (lang === "en" ? value : value.replace(".", ","));
  const rows: string[][] = [
    FIELDS.map((f) => MODEL_HEADERS[f]),
    ["2025-01-06", TYPE_NAMES.depot, "", "", "", "", "", "1000", "EUR", "", ""],
    [
      "2025-01-08",
      TYPE_NAMES.achat,
      "TTE",
      "TotalEnergies",
      "FR0000120271",
      "10",
      "53.2",
      "533",
      "EUR",
      "1",
      "",
    ],
    [
      "2025-04-01",
      TYPE_NAMES.dividende,
      "TTE",
      "TotalEnergies",
      "FR0000120271",
      "",
      "",
      "7.9",
      "EUR",
      "",
      "",
    ],
    [
      "2025-06-12",
      TYPE_NAMES.vente,
      "TTE",
      "TotalEnergies",
      "FR0000120271",
      "4",
      "55",
      "219",
      "EUR",
      "1",
      "",
    ],
  ];
  return `\uFEFF${rows.map((row) => row.map(number).join(separator)).join("\r\n")}\r\n`;
}
