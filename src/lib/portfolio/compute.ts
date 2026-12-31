import { readInstant, type Kind } from "@/lib/portfolio/parse";

export interface Movement {
  id?: string;
  occurred_at: string | null;
  ticker: string | null;
  kind: Kind;
  quantity: number | null;
  /** Per share, before fees. Only read where the amount is not enough. */
  price?: number | null;
  amount: number | null;
  currency: string | null;
  fx_rate: number | null;
  issues: string[];
  source?: string;
}

/** A stock as Revolut names it. The same ticker in another currency is another stock. */
export interface Title {
  ticker: string;
  currency: string;
}
export const titleKey = (t: Title) => `${t.currency}:${t.ticker}`;

export interface OpenPosition extends Title {
  quantity: number;
  cost: number;
  averageCost: number;
  /** Day of the first purchase since the position was last empty. */
  openedOn: string;
  /** Net of tax corrections: only the part of the shares still held, see `DividendShare`. */
  dividends: number;
  dividendsEur: number;
}

/**
 * A dividend belongs to the shares held the day it is paid, and each sale leaves with the part of
 * the shares it sold, exactly like the average cost: the parts always add up to what was received.
 */
type DividendShare = Pick<OpenPosition, "dividends" | "dividendsEur">;

export interface ClosedPosition extends Title {
  openedOn: string;
  closedOn: string;
  days: number;
  result: number;
  resultEur: number;
  /** Result over everything that was paid for the position. */
  percent: number;
}

export interface Sale extends Title, DividendShare {
  id: string;
  occurredAt: string;
  openedOn: string;
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  date: string;
  result: number;
  resultEur: number;
}

export interface TitleCount extends Title {
  bought: number;
  sold: number;
  split: number;
  remaining: number;
}

export interface Book {
  /** Estimated: only what the movements add up to. */
  cash: Record<string, number>;
  netDepositsEur: number;
  realizedEur: number;
  dividendsEur: number;
  /** Negative when fees were paid. */
  feesEur: number;
  open: OpenPosition[];
  closed: ClosedPosition[];
  sales: Sale[];
  dividends: (Title & { year: string; amount: number; amountEur: number })[];
  titles: TitleCount[];
}

const DAY = 86_400_000;
/** Revolut keeps eight decimals: anything smaller is binary rounding. */
const EMPTY = 5e-8;
const clean = (quantity: number) => (Math.abs(quantity) < EMPTY ? 0 : quantity);

/** Movements that count, oldest first, whatever their order in the file. */
export function countable(movements: Movement[]): (Movement & { at: string })[] {
  return movements
    .flatMap((m) => {
      const at = readInstant(m.occurred_at ?? "");
      const excluded = m.issues.includes("type") || m.issues.includes("valeur");
      return at && !excluded ? [{ ...m, at }] : [];
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

interface Holding extends TitleCount, DividendShare {
  cost: number;
  openedOn: string;
  /** Of the current position only. */
  paid: number;
  result: number;
  resultEur: number;
}

/** Everything the movements say, up to a day (excluded) or to the end. */
export function computeBook(movements: Movement[], before = "9999"): Book {
  const book: Book = {
    cash: {},
    netDepositsEur: 0,
    realizedEur: 0,
    dividendsEur: 0,
    feesEur: 0,
    open: [],
    closed: [],
    sales: [],
    dividends: [],
    titles: [],
  };
  const held = new Map<string, Holding>();
  const ordered = countable(movements);
  // A line marked "rate to check" borrows the last known rate.
  let rate = ordered.find((m) => m.currency === "USD" && m.fx_rate !== null)?.fx_rate ?? 1;

  for (const { at, kind, ticker, quantity, ...m } of ordered) {
    if (at >= before) break;
    const currency = m.currency ?? "EUR";
    const amount = m.amount ?? 0;
    const day = at.slice(0, 10);
    if (currency === "USD" && m.fx_rate !== null) rate = m.fx_rate;
    const inEur = (value: number) => (currency === "USD" ? value / rate : value);
    const addCash = (value: number) => {
      book.cash[currency] = (book.cash[currency] ?? 0) + value;
    };

    if (kind === "depot" || kind === "retrait") {
      addCash(amount);
      book.netDepositsEur += inEur(amount);
      continue;
    }
    if (kind === "frais" || kind === "remboursement") {
      addCash(amount);
      book.feesEur += inEur(amount);
      continue;
    }
    if (!ticker) continue;

    const key = titleKey({ ticker, currency });
    const title: Holding = held.get(key) ?? {
      ticker,
      currency,
      bought: 0,
      sold: 0,
      split: 0,
      remaining: 0,
      cost: 0,
      openedOn: day,
      dividends: 0,
      dividendsEur: 0,
      paid: 0,
      result: 0,
      resultEur: 0,
    };
    held.set(key, title);
    const units = quantity ?? 0;
    const realize = (result: number) => {
      title.result += result;
      title.resultEur += inEur(result);
      book.realizedEur += inEur(result);
    };

    switch (kind) {
      case "achat": {
        const cost = Math.abs(amount);
        addCash(-cost);
        if (title.remaining === 0)
          Object.assign(title, { openedOn: day, paid: 0, result: 0, resultEur: 0 });
        title.bought += units;
        title.remaining = clean(title.remaining + units);
        title.cost += cost;
        title.paid += cost;
        break;
      }
      case "vente": {
        const proceeds = Math.abs(amount);
        addCash(proceeds);
        const before = Math.max(0, title.remaining);
        // What was never bought here has no known cost, so it gives no result either.
        const known = Math.min(units, before);
        const cost = before > 0 ? (title.cost * known) / before : 0;
        const result = units > 0 ? (proceeds * known) / units - cost : 0;
        const part = before > 0 ? known / before : 0;
        const dividends = title.dividends * part;
        const dividendsEur = title.dividendsEur * part;
        title.sold += units;
        title.remaining = clean(title.remaining - units);
        title.cost = title.remaining <= 0 ? 0 : title.cost - cost;
        title.dividends = title.remaining <= 0 ? 0 : title.dividends - dividends;
        title.dividendsEur = title.remaining <= 0 ? 0 : title.dividendsEur - dividendsEur;
        if (known > 0) {
          realize(result);
          book.sales.push({
            id: m.id ?? `${key}:${at}:${book.sales.length}`,
            occurredAt: at,
            openedOn: title.openedOn,
            quantity: known,
            entryPrice: cost / known,
            exitPrice: proceeds / units,
            ticker,
            currency,
            date: day,
            result,
            resultEur: inEur(result),
            dividends,
            dividendsEur,
          });
        }
        if (title.remaining === 0 && known > 0) {
          const days = (Date.parse(day) - Date.parse(title.openedOn)) / DAY;
          book.closed.push({
            ticker,
            currency,
            openedOn: title.openedOn,
            closedOn: day,
            days,
            result: title.result,
            resultEur: title.resultEur,
            percent: title.paid > 0 ? (title.result / title.paid) * 100 : 0,
          });
        }
        break;
      }
      case "division":
        title.split += units;
        title.remaining = clean(title.remaining + units);
        break;
      case "capital": {
        addCash(amount);
        // Beyond the cost, or once the position is closed, the money received is a gain.
        const lowered = Math.min(title.cost, amount);
        title.cost -= lowered;
        if (amount > lowered) realize(amount - lowered);
        break;
      }
      case "dividende":
      case "impot":
        addCash(amount);
        if (title.remaining > 0) {
          title.dividends += amount;
          title.dividendsEur += inEur(amount);
        } else {
          // Paid after the last share was sold: it belongs to the shares sold that last day.
          const sales = book.sales.filter((s) => titleKey(s) === key);
          const last = sales.filter((s) => s.date === sales.at(-1)?.date);
          const sold = last.reduce((sum, s) => sum + s.quantity, 0);
          for (const s of last) {
            s.dividends += (amount * s.quantity) / sold;
            s.dividendsEur += (inEur(amount) * s.quantity) / sold;
          }
        }
        book.dividendsEur += inEur(amount);
        book.dividends.push({
          ticker,
          currency,
          year: day.slice(0, 4),
          amount,
          amountEur: inEur(amount),
        });
        break;
      case "inconnu":
    }
  }

  for (const t of held.values()) {
    const { ticker, currency, cost, openedOn, dividends, dividendsEur, remaining } = t;
    const { bought, sold, split } = t;
    book.titles.push({ ticker, currency, bought, sold, split, remaining });
    if (remaining > 0)
      book.open.push({
        ticker,
        currency,
        quantity: remaining,
        cost,
        averageCost: cost / remaining,
        openedOn,
        dividends,
        dividendsEur,
      });
  }
  return book;
}

/**
 * Whether a position opened on `day` is the one held now, even if an older purchase or a corrected
 * date moved its first day: nothing closed it in between.
 */
export const isSameHolding = (book: Book, title: Title, day: string): boolean =>
  !book.closed.some((c) => titleKey(c) === titleKey(title) && c.closedOn >= day);

export interface ValuedPosition extends OpenPosition {
  /** The last four are null while the stock has no price. */
  price: number | null;
  value: number | null;
  valueEur: number | null;
  gain: number | null;
  gainEur: number | null;
  gainPercent: number | null;
  /** Share of the whole portfolio, cash included. Null while the total is not known. */
  weight: number | null;
}

export interface Valuation {
  positions: ValuedPosition[];
  cashEur: number;
  /** What could be valued. It is the total only when nothing is missing. */
  knownEur: number;
  totalEur: number | null;
  /** Open positions without a price. */
  missing: Title[];
  gain: {
    total: number;
    percent: number | null;
    latent: number;
    realized: number;
    dividends: number;
    fees: number;
    /** What the euro-dollar rate moved since each amount was converted. */
    exchange: number;
  } | null;
}

/** Today's value in euros. `usdRate` is the dollars for one euro today. */
export function valueBook(
  book: Book,
  priceOf: (title: Title) => number | null,
  usdRate: number,
): Valuation {
  const inEur = (value: number, currency: string) => (currency === "USD" ? value / usdRate : value);
  const valued = book.open.map((p) => {
    const price = priceOf(p);
    if (price === null)
      return { ...p, price, value: null, valueEur: null, gain: null, gainEur: null };
    const value = price * p.quantity;
    const gain = value - p.cost;
    return {
      ...p,
      price,
      value,
      valueEur: inEur(value, p.currency),
      gain,
      gainEur: inEur(gain, p.currency),
    };
  });
  const cashEur = Object.entries(book.cash).reduce((sum, [c, v]) => sum + inEur(v, c), 0);
  const knownEur = valued.reduce((sum, p) => sum + (p.valueEur ?? 0), cashEur);
  const missing = valued
    .filter((p) => p.price === null)
    .map(({ ticker, currency }) => ({ ticker, currency }));
  const totalEur = missing.length === 0 ? knownEur : null;

  const positions = valued.map((p) => ({
    ...p,
    gainPercent: p.gain !== null && p.cost > 0 ? (p.gain / p.cost) * 100 : null,
    weight:
      totalEur !== null && totalEur > 0 && p.valueEur !== null
        ? (p.valueEur / totalEur) * 100
        : null,
  }));
  positions.sort((a, b) => (b.valueEur ?? -1) - (a.valueEur ?? -1));

  let gain: Valuation["gain"] = null;
  if (totalEur !== null) {
    const total = totalEur - book.netDepositsEur;
    const latent = valued.reduce((sum, p) => sum + (p.gainEur ?? 0), 0);
    gain = {
      total,
      percent: book.netDepositsEur > 0 ? (total / book.netDepositsEur) * 100 : null,
      latent,
      realized: book.realizedEur,
      dividends: book.dividendsEur,
      fees: book.feesEur,
      exchange: total - latent - book.realizedEur - book.dividendsEur - book.feesEur,
    };
  }
  return { positions, cashEur, knownEur, totalEur, missing, gain };
}

/** Gain or loss plus the net dividends received by the same shares. */
export function totalWithDividends(gain: number | null, dividends: number): number | null {
  return gain === null ? null : gain + dividends;
}

export interface SaleStats {
  wins: number;
  losses: number;
  averageGain: number | null;
  averageLoss: number | null;
}

export function saleStats(sales: Pick<Sale, "resultEur">[]): SaleStats {
  const average = (list: number[]) =>
    list.length > 0 ? list.reduce((sum, v) => sum + v, 0) / list.length : null;
  const results = sales.map((s) => s.resultEur);
  const wins = results.filter((r) => r > 0);
  const losses = results.filter((r) => r < 0);
  return {
    wins: wins.length,
    losses: losses.length,
    averageGain: average(wins),
    averageLoss: average(losses),
  };
}

/** Weekly closes of a stock, oldest first: [day the week starts, last price of that week]. */
export type Closes = [string, number][];

/** Monday of the week of a day. */
export function mondayOf(day: string): string {
  const time = Date.parse(day);
  return new Date(time - ((new Date(time).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
}

/** Last close of the days before `monday`, unless it is more than two weeks old. */
function closeBefore(closes: Closes, monday: string): number | null {
  const oldest = new Date(Date.parse(monday) - 14 * DAY).toISOString().slice(0, 10);
  const bar = [...closes].reverse().find(([day]) => day < monday);
  return bar && bar[0] >= oldest ? bar[1] : null;
}

/** How far the close of the week may be from the price of a trade, as a ratio. */
const SAME_WEEK = 1.5;
/** The same with today's price only, when the stock has no close at the time of the trades. */
const TODAY = 2;

/**
 * Whether a security was worth what the owner paid for it. A bond or a certificate often carries
 * the very name of the company, and only its price tells it apart from the share.
 */
export function pricesFit(
  movements: Movement[],
  title: Title,
  history: { price: number; closes: Closes },
): boolean {
  const trades = countable(movements).flatMap((m) =>
    (m.kind === "achat" || m.kind === "vente") &&
    m.ticker === title.ticker &&
    m.currency === title.currency &&
    m.quantity &&
    m.amount
      ? [{ day: m.at.slice(0, 10), price: Math.abs(m.amount) / m.quantity }]
      : [],
  );
  const last = trades.at(-1);
  if (!last) return true;
  const gap = (a: number, b: number) => Math.max(a / b, b / a);
  const gaps = trades
    .flatMap(({ day, price }) => {
      const oldest = new Date(Date.parse(day) - 7 * DAY).toISOString().slice(0, 10);
      const bar = [...history.closes].reverse().find(([start]) => start <= day);
      return bar && bar[0] >= oldest ? [gap(price, bar[1])] : [];
    })
    .sort((a, b) => a - b);
  // The middle one: a single odd trade must not turn a good stock down.
  const middle = gaps[Math.floor((gaps.length - 1) / 2)];
  return middle === undefined ? gap(last.price, history.price) <= TODAY : middle <= SAME_WEEK;
}

export interface WeekPoint {
  week_on: string;
  /** Null when a stock held that week has no known price. */
  value_eur: number | null;
  net_deposits_eur: number;
}

/** The portfolio on every past Monday morning, from the movements and the closes of the time. */
export function pastWeeks(
  movements: Movement[],
  closesOf: (title: Title) => Closes,
  usdCloses: Closes,
  thisMonday: string,
): WeekPoint[] {
  const [first] = countable(movements);
  if (!first) return [];
  const points: WeekPoint[] = [];
  const start = Date.parse(mondayOf(first.at.slice(0, 10))) + 7 * DAY;
  for (let time = start; time < Date.parse(thisMonday); time += 7 * DAY) {
    const week_on = new Date(time).toISOString().slice(0, 10);
    const book = computeBook(movements, week_on);
    const usdRate = closeBefore(usdCloses, week_on);
    const value = usdRate
      ? valueBook(book, (t) => closeBefore(closesOf(t), week_on), usdRate).totalEur
      : null;
    points.push({ week_on, value_eur: value, net_deposits_eur: book.netDepositsEur });
  }
  return points;
}
