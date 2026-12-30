import type { AnnualYear } from "@/lib/annual-figures";
import type { Fact } from "@/lib/esef/facts";

const DAY = 86_400_000;
const daysBetween = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / DAY + 1;

/**
 * One way to read an item: the IFRS names to add up. A company uses one way or another, and none
 * is tried when `unless` shows that the name would cover only a part of the item.
 */
interface Reading {
  sum: string[];
  unless?: string[];
}
const only = (...sum: string[]): Reading => ({ sum });

const PROFIT_OF_OWNERS = "ProfitLossAttributableToOwnersOfParent";
const EQUITY_OF_OWNERS = "EquityAttributableToOwnersOfParent";
const DIVIDENDS = "DividendsPaidClassifiedAsFinancingActivities";
const EPS = "BasicEarningsLossPerShare";
const SHARES = "WeightedAverageShares";

const NONCURRENT_DEBT = [
  only("LongtermBorrowings"),
  only("NoncurrentPortionOfNoncurrentBorrowings"),
  only("NoncurrentPortionOfNoncurrentBondsIssued", "NoncurrentPortionOfOtherNoncurrentBorrowings"),
];
const CURRENT_DEBT = [
  only("CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings"),
  only("ShorttermBorrowings", "CurrentPortionOfLongtermBorrowings"),
  {
    sum: ["ShorttermBorrowings"],
    unless: ["CurrentBondsIssuedAndCurrentPortionOfNoncurrentBondsIssued"],
  },
];

/**
 * The items the grid needs, by order of preference. A line that mixes an item with another one,
 * such as depreciation with provisions, is left out: the item then counts as not stated.
 * Lease liabilities are not financial debt here.
 */
const ITEMS = {
  revenue: [
    only("Revenue"),
    only("RevenueFromContractsWithCustomers"),
    { sum: ["RevenueFromSaleOfGoods"], unless: ["RevenueFromRenderingOfServices"] },
  ],
  // The owners' share when the report splits it, or else the whole, which is then all theirs.
  netIncome: [only(PROFIT_OF_OWNERS), only("ProfitLoss")],
  equity: [only(EQUITY_OF_OWNERS), only("Equity")],
  debt: [
    only("Borrowings"),
    ...NONCURRENT_DEBT.flatMap((long) =>
      CURRENT_DEBT.map((short): Reading => ({ ...short, sum: [...long.sum, ...short.sum] })),
    ),
  ],
  cash: [only("CashAndCashEquivalents")],
  operatingIncome: [only("ProfitLossFromOperatingActivities")],
  depreciation: [
    only("AdjustmentsForDepreciationAndAmortisationExpense"),
    only("DepreciationAndAmortisationExpense"),
  ],
  // Paid according to the cash flow statement: other statements use the word more loosely.
  dividends: [
    only("DividendsPaidToEquityHoldersOfParentClassifiedAsFinancingActivities"),
    only(DIVIDENDS),
  ],
} satisfies Record<string, Reading[]>;
type Item = keyof typeof ITEMS;

export const WANTED_CONCEPTS: ReadonlySet<string> = new Set(
  [
    ...Object.values(ITEMS).flatMap((readings: Reading[]) =>
      readings.flatMap((r) => [...r.sum, ...(r.unless ?? [])]),
    ),
    EPS,
    SHARES,
  ].map((name) => `ifrs-full:${name}`),
);

/**
 * The value of facts tagged several times for the same date. They agree when they only differ by
 * rounding; the most precise one is kept. Otherwise the item is ambiguous, so it has no value.
 */
function agreedValue(facts: Fact[]): number | null {
  const precision = (f: Fact) => f.decimals ?? Infinity;
  const [best, ...others] = [...facts].sort((a, b) => precision(b) - precision(a));
  if (!best) return null;
  const agrees = (f: Fact) =>
    f.value === best.value ||
    (f.decimals !== null && Math.abs(f.value - best.value) <= 10 ** -f.decimals);
  return others.every(agrees) ? best.value : null;
}

/** Values of one report by IFRS name, then by last day of the year. */
type Statement = Map<string, Map<string, number | null>>;

function readStatement(facts: Fact[], currency: string): Statement {
  const units = new Set([
    `iso4217:${currency}`,
    `iso4217:${currency}/xbrli:shares`,
    "xbrli:shares",
  ]);
  const groups = new Map<string, Fact[]>();
  for (const fact of facts) {
    if (!units.has(fact.unit)) continue;
    // A year lasts 52 or 53 weeks for some companies. Half-years and quarters are left out.
    if (fact.start !== null) {
      const length = daysBetween(fact.start, fact.end);
      if (length < 350 || length > 380) continue;
    }
    const key = `${fact.concept.replace("ifrs-full:", "")} ${fact.end}`;
    const group = groups.get(key);
    if (group) group.push(fact);
    else groups.set(key, [fact]);
  }
  const statement: Statement = new Map();
  for (const [key, group] of groups) {
    const [name = "", end = ""] = key.split(" ");
    const values = statement.get(name) ?? new Map<string, number | null>();
    values.set(end, agreedValue(group));
    statement.set(name, values);
  }
  return statement;
}

/** Currency of the accounts, or null when a report states its profit in several ones. */
function currencyOf(facts: Fact[]): string | null {
  const units = new Set(
    facts
      .filter((f) => /:ProfitLoss(AttributableToOwnersOfParent)?$/.test(f.concept))
      .map((f) => f.unit),
  );
  const [unit] = units;
  return units.size === 1 && unit ? (/^iso4217:([A-Z]{3})$/.exec(unit)?.[1] ?? null) : null;
}

export interface Accounts {
  currency: string;
  years: AnnualYear[];
}

/**
 * The accounts of a company from its annual reports, latest first. A year that several reports
 * show takes its values from the latest one, where the company restated them to be comparable.
 */
export function readAccounts(reports: Fact[][]): Accounts | null {
  const currency = currencyOf(reports[0] ?? []);
  if (!currency) return null;
  const statements = reports
    .filter((facts) => currencyOf(facts) === currency)
    .map((facts) => readStatement(facts, currency));

  const valueAt = (name: string, end: string): number | null | undefined => {
    for (const statement of statements) {
      const value = statement.get(name)?.get(end);
      if (value !== undefined) return value;
    }
    return undefined;
  };
  const ends = [
    ...new Set(
      statements.flatMap((s) =>
        [PROFIT_OF_OWNERS, "ProfitLoss"].flatMap((name) => [...(s.get(name)?.keys() ?? [])]),
      ),
    ),
  ].sort((a, b) => b.localeCompare(a));
  const latest = ends[0];
  if (!latest) return null;

  // The latest year decides how each item is read, so that all years measure the same thing.
  const readingOf = (item: Item): Reading | undefined => {
    const readings: Reading[] = ITEMS[item];
    return readings.find(
      ({ sum, unless }) =>
        sum.every((name) => valueAt(name, latest) !== undefined) &&
        !unless?.some((name) => valueAt(name, latest) !== undefined),
    );
  };
  const readings = Object.fromEntries(
    (Object.keys(ITEMS) as Item[]).map((item) => [item, readingOf(item)]),
  ) as Record<Item, Reading | undefined>;
  // A return on equity compares the same people's profit and equity.
  const split = [readings.netIncome, readings.equity].filter(
    (r) => r?.sum[0] === PROFIT_OF_OWNERS || r?.sum[0] === EQUITY_OF_OWNERS,
  );
  if (split.length === 1) readings.equity = undefined;

  const read = (item: Item, end: string): number | null => {
    const reading = readings[item];
    if (!reading) return null;
    let total = 0;
    for (const name of reading.sum) {
      const value = valueAt(name, end);
      if (value === undefined || value === null) return null;
      total += value;
    }
    return total;
  };

  const years = ends.map((end): AnnualYear => {
    const netIncome = read("netIncome", end);
    const dividends = read("dividends", end);
    const perShare = valueAt(EPS, end);
    const shares = valueAt(SHARES, end) ?? (netIncome && perShare ? netIncome / perShare : null);
    return {
      end,
      revenue: read("revenue", end),
      netIncome,
      equity: read("equity", end),
      debt: read("debt", end),
      cash: read("cash", end),
      operatingIncome: read("operatingIncome", end),
      depreciation: read("depreciation", end),
      // A payment is a positive amount: a negative one is a tagging error.
      dividends: dividends !== null && dividends >= 0 ? dividends : null,
      shares: shares !== null && shares > 0 ? shares : null,
    };
  });
  return { currency, years };
}
