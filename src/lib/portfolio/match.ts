import {
  countable,
  computeBook,
  titleKey,
  type Movement,
  type Title,
} from "@/lib/portfolio/compute";
import { isTrade } from "@/lib/portfolio/model";
import type { Kind } from "@/lib/portfolio/parse";

type Saved = Movement & { id: string };

const DAY = 86_400_000;
/** How far the quantity of the same movement may be, typed by hand and imported. */
const TOLERANCE = 0.02;
/** Without shares, the amount stands for the quantity. */
const BY_QUANTITY = new Set<Kind>(["achat", "vente", "division"]);

const near = (a: number | null, b: number | null) =>
  a !== null && b !== null && Math.abs(Math.abs(a) - Math.abs(b)) <= Math.abs(b) * TOLERANCE + 1e-9;

/** Same stock, same side, within `days` of each other, and the same quantity within 2%. */
export function isSameMovement(
  a: Movement,
  b: Movement,
  symbolOf: (title: Title) => string | null,
  days = 1,
): boolean {
  if (a.kind !== b.kind || a.kind === "inconnu" || a.currency !== b.currency) return false;
  if (!a.occurred_at || !b.occurred_at) return false;
  const gap = Date.parse(a.occurred_at.slice(0, 10)) - Date.parse(b.occurred_at.slice(0, 10));
  if (Math.abs(gap) > days * DAY) return false;
  if (a.ticker !== b.ticker) {
    if (!a.ticker || !b.ticker) return false;
    // The same stock under the broker's code and under the one typed by hand.
    const symbol = symbolOf({ ticker: a.ticker, currency: a.currency ?? "" });
    if (!symbol || symbol !== symbolOf({ ticker: b.ticker, currency: b.currency ?? "" }))
      return false;
  }
  return BY_QUANTITY.has(a.kind) ? near(a.quantity, b.quantity) : near(a.amount, b.amount);
}

export type ManualMatch = { state: "found"; id: string } | { state: "ask"; ids: string[] };

/**
 * Finds the movement typed by hand that each imported line repeats. As soon as a line or a typed
 * movement has more than one possible partner, nothing is chosen: the owner says which.
 */
export function matchManual<T extends Movement>(
  lines: T[],
  manual: Saved[],
  symbolOf: (title: Title) => string | null,
): Map<T, ManualMatch> {
  const claims = new Map<string, number>();
  const counted = new Set(countable(manual).map((m) => m.id));
  const candidates = lines.flatMap((line) => {
    if (countable([line]).length === 0) return [];
    const ids = manual
      .filter((m) => counted.has(m.id) && isSameMovement(line, m, symbolOf))
      .map((m) => m.id);
    for (const id of ids) claims.set(id, (claims.get(id) ?? 0) + 1);
    return ids.length > 0 ? [{ line, ids }] : [];
  });
  return new Map(
    candidates.map(({ line, ids }): [T, ManualMatch] => {
      const [only] = ids;
      return [
        line,
        ids.length === 1 && only !== undefined && claims.get(only) === 1
          ? { state: "found", id: only }
          : { state: "ask", ids },
      ];
    }),
  );
}

/** By fingerprint: the typed movement a line repeats, or null when it is another one. */
export type Choices = Record<string, string | null>;

export interface ImportPlan<T> {
  add: T[];
  replace: { line: T; id: string }[];
  /** Already imported by an earlier file or sync. */
  known: number;
  questions: { line: T; ids: string[] }[];
}

/** What an import would do, before anything is written. */
export function planImport<T extends Movement & { fingerprint: string }>(
  lines: T[],
  known: ReadonlySet<string>,
  manual: Saved[],
  symbolOf: (title: Title) => string | null,
  choices: Choices,
): ImportPlan<T> {
  const fresh = lines.filter((line) => !known.has(line.fingerprint));
  const matches = matchManual(fresh, manual, symbolOf);
  const plan: ImportPlan<T> = {
    add: [],
    replace: [],
    known: lines.length - fresh.length,
    questions: [],
  };
  const used = new Set<string>();
  for (const line of fresh) {
    const match = matches.get(line);
    if (!match) plan.add.push(line);
    else if (match.state === "found") plan.replace.push({ line, id: match.id });
    else {
      const choice = choices[line.fingerprint];
      if (choice === null) plan.add.push(line);
      else if (choice !== undefined && match.ids.includes(choice) && !used.has(choice)) {
        used.add(choice);
        plan.replace.push({ line, id: choice });
      } else plan.questions.push({ line, ids: match.ids });
    }
  }
  return plan;
}

/** The movements as they will be once the plan is carried out. */
export const applyPlan = <T extends Movement>(
  movements: Saved[],
  { add, replace }: Pick<ImportPlan<T>, "add" | "replace">,
): Movement[] => {
  const replaced = new Set(replace.map((r) => r.id));
  return [...movements.filter((m) => !replaced.has(m.id)), ...replace.map((r) => r.line), ...add];
};

export type MovementWarning =
  | { kind: "oversell"; held: number }
  | { kind: "gap"; expected: number }
  | { kind: "twin" }
  | { kind: "cash" };

/** What looks wrong in a movement typed by hand. It never blocks: the owner may be right. */
export function movementWarnings(
  movement: Movement & { fees: number | null },
  /** Without the movement being changed. */
  others: Saved[],
  expected: number | null,
  symbolOf: (title: Title) => string | null,
): MovementWarning[] {
  const warnings: MovementWarning[] = [];
  const { kind, ticker, currency, quantity, amount } = movement;
  if (kind === "vente" && ticker && currency && quantity && movement.occurred_at) {
    const next = new Date(Date.parse(movement.occurred_at.slice(0, 10)) + DAY)
      .toISOString()
      .slice(0, 10);
    const held =
      computeBook(others, next).titles.find((t) => titleKey(t) === titleKey({ ticker, currency }))
        ?.remaining ?? 0;
    if (quantity > held + 1e-8) warnings.push({ kind: "oversell", held: Math.max(0, held) });
  }
  if (isTrade(kind) && expected !== null && amount !== null) {
    if (Math.abs(expected - Math.abs(amount)) > Math.abs(amount) * 0.05)
      warnings.push({ kind: "gap", expected });
  }
  if (others.some((m) => isSameMovement(movement, m, symbolOf))) warnings.push({ kind: "twin" });
  if (kind === "achat" && currency) {
    const cash = computeBook([...others, movement]).cash;
    if (Object.values(cash).every((value) => value < -0.005)) warnings.push({ kind: "cash" });
  }
  return warnings;
}
