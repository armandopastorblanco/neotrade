import type { Figures } from "@/lib/fundamentals";

/** What the accounts of one financial year say, in units of one currency. Null when not stated. */
export interface AnnualYear {
  /** Last day of the financial year, as YYYY-MM-DD. */
  end: string;
  revenue: number | null;
  /** Share of the parent company's owners, as is the equity. */
  netIncome: number | null;
  equity: number | null;
  debt: number | null;
  cash: number | null;
  operatingIncome: number | null;
  depreciation: number | null;
  /** Dividends paid during the year, as a positive amount. */
  dividends: number | null;
  shares: number | null;
}

const DAY = 86_400_000;
const GROWTH_YEARS = 3;
/** The number of shares is known to about 0.1 %, so a smaller move of the dividend proves nothing. */
const SMALLEST_CHANGE = 1;

const round = (value: number) => Math.round(value * 100) / 100;
const isBelow = (value: number | null) => (value === null ? null : value < 0);

/** The financial year that closed `count` years before another one, give or take three weeks. */
function yearsBefore(years: AnnualYear[], end: string, count: number): AnnualYear | undefined {
  const date = new Date(`${end}T00:00:00Z`);
  date.setUTCFullYear(date.getUTCFullYear() - count);
  return years.find((y) => Math.abs(Date.parse(y.end) - date.getTime()) <= 21 * DAY);
}

/**
 * The figures of the grid, from the accounts of the past years and today's price in the currency
 * of the accounts. An unknown item leaves its figure null, which the grid shows as not rated.
 */
export function annualFigures(
  years: AnnualYear[],
  price: number | null,
): { figures: Figures; marketCap: number | null } | null {
  const sorted = [...years].sort((a, b) => b.end.localeCompare(a.end));
  const latest = sorted[0];
  if (!latest) return null;
  const { revenue, netIncome, equity, debt, cash, operatingIncome, depreciation } = latest;
  const { dividends, shares } = latest;

  const marketCap = price !== null && shares !== null && shares > 0 ? price * shares : null;
  const loss = isBelow(netIncome);

  const base = yearsBefore(sorted, latest.end, GROWTH_YEARS)?.revenue ?? null;
  const growth =
    revenue !== null && revenue > 0 && base !== null && base > 0
      ? ((revenue / base) ** (1 / GROWTH_YEARS) - 1) * 100
      : null;

  const ebitda =
    operatingIncome !== null && depreciation !== null ? operatingIncome + depreciation : null;

  const perShare = (year: AnnualYear | undefined) =>
    year && year.dividends !== null && year.shares ? year.dividends / year.shares : null;
  const paid = perShare(latest);
  const paidBefore = perShare(yearsBefore(sorted, latest.end, 1));
  const change = paid !== null && paidBefore ? (paid / paidBefore - 1) * 100 : null;

  return {
    marketCap,
    figures: {
      per:
        marketCap !== null && netIncome !== null && netIncome > 0
          ? round(marketCap / netIncome)
          : null,
      revenueGrowth: growth === null ? null : round(growth),
      roe:
        netIncome !== null && equity !== null && equity > 0
          ? round((netIncome / equity) * 100)
          : null,
      netDebtEbitda:
        debt !== null && cash !== null && ebitda !== null && ebitda > 0
          ? round((debt - cash) / ebitda)
          : null,
      payout:
        dividends !== null && netIncome !== null && netIncome > 0
          ? round((dividends / netIncome) * 100)
          : null,
      dividendChange: change === null || Math.abs(change) < SMALLEST_CHANGE ? null : round(change),
      loss,
      negativeEbitda: isBelow(ebitda),
      negativeEquity: isBelow(equity),
      paysDividend: dividends === null ? null : dividends > 0,
    },
  };
}

/** Accounts are published within about four months, and count the splits that happened meanwhile. */
const PUBLICATION_DAYS = 120;

/**
 * Brings the number of shares to today's, so that it can multiply today's price. A report restates
 * its years for the splits it knows (`restated`); when nobody says whether a split was counted,
 * the number of shares becomes unknown.
 */
export function withSplits(
  years: AnnualYear[],
  splits: { date: string; ratio: number }[],
  restated: boolean,
): AnnualYear[] {
  if (!restated)
    return years.map((y) => (splits.some((s) => s.date > y.end) ? { ...y, shares: null } : y));
  const end = years.reduce((last, y) => (y.end > last ? y.end : last), "");
  const since = splits.filter((s) => s.date > end);
  const published = Date.parse(end) + PUBLICATION_DAYS * DAY;
  const doubtful = since.some((s) => Date.parse(s.date) <= published);
  const factor = since.reduce((product, s) => product * s.ratio, 1);
  return years.map((y) => ({
    ...y,
    shares: doubtful || y.shares === null ? null : y.shares * factor,
  }));
}

/** Whether a financial year closed more than 15 months ago. */
export function isOutdated(end: string, now = new Date()): boolean {
  const limit = new Date(`${end}T00:00:00Z`);
  limit.setUTCMonth(limit.getUTCMonth() + 15);
  return now > limit;
}
