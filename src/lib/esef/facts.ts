/** One tagged number of an xBRL-JSON report. */
export interface Fact {
  /** Name in the IFRS taxonomy, such as "ifrs-full:Revenue". */
  concept: string;
  value: number;
  /** Digits the company vouches for: -6 for an amount rounded to the million. Null when exact. */
  decimals: number | null;
  unit: string;
  /** First day of a duration, null for a balance at one date. */
  start: string | null;
  /** Last day of the duration, or date of the balance. */
  end: string;
}

/** Dimensions every fact may carry. Any other one marks a detail, such as one business segment. */
const PLAIN = new Set(["concept", "entity", "period", "unit", "language", "noteId"]);
/** Whole notes are tagged as one fact of several megabytes, and none of them is a number. */
const LONGEST_FACT = 4000;
const DAY = 86_400_000;

/** xBRL-JSON writes the end of a day as midnight of the next one. */
function lastDay(moment: string): string {
  if (!/T00:00:00(\.0+)?Z?$/.test(moment)) return moment.slice(0, 10);
  const day = Date.parse(`${moment.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(day) ? "" : new Date(day - DAY).toISOString().slice(0, 10);
}

function parseFact(text: string, wanted: ReadonlySet<string>): Fact | null {
  let raw: { value?: unknown; decimals?: unknown; dimensions?: Record<string, unknown> };
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const { dimensions } = raw;
  if (!dimensions || Object.keys(dimensions).some((d) => !PLAIN.has(d))) return null;
  const { concept, period, unit } = dimensions;
  if (typeof concept !== "string" || !wanted.has(concept)) return null;
  if (typeof period !== "string" || typeof unit !== "string") return null;
  const value = typeof raw.value === "string" && raw.value.trim() ? Number(raw.value) : NaN;
  if (!Number.isFinite(value)) return null;
  const [from = "", to] = period.split("/");
  return {
    concept,
    value,
    decimals: typeof raw.decimals === "number" ? raw.decimals : null,
    unit,
    start: to === undefined ? null : from.slice(0, 10),
    end: lastDay(to ?? from),
  };
}

/**
 * Picks a few facts out of a report as it downloads. A report can weigh 30 MB, too much to hold
 * whole on the server, so only one fact at a time is kept in memory.
 */
export function createFactReader(wanted: ReadonlySet<string>) {
  const facts: Fact[] = [];
  let depth = 0;
  let inText = false;
  let escaped = false;
  let current: string | null = null;

  function push(chunk: string) {
    let from = 0; // Where the part of the current fact inside this chunk starts.
    const keep = (to: number) => {
      if (current === null) return;
      if (current.length <= LONGEST_FACT) current += chunk.slice(from, to);
    };
    for (let i = 0; i < chunk.length; i += 1) {
      const code = chunk.charCodeAt(i);
      if (inText) {
        if (escaped) escaped = false;
        else if (code === 92) escaped = true;
        else if (code === 34) inText = false;
        continue;
      }
      if (code === 34) inText = true;
      else if (code === 123) {
        depth += 1;
        // The document holds "facts", which holds one object for each fact.
        if (depth === 3) {
          current = "";
          from = i;
        }
      } else if (code === 125) {
        if (depth === 3 && current !== null) {
          keep(i + 1);
          const fact = current.length <= LONGEST_FACT ? parseFact(current, wanted) : null;
          if (fact) facts.push(fact);
          current = null;
        }
        depth -= 1;
      }
    }
    keep(chunk.length);
  }

  return {
    push,
    /** The facts found, or null when the document stopped before its end. */
    finish: () => (depth === 0 && !inText ? facts : null),
  };
}
