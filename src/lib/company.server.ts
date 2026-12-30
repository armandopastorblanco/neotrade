import { annualFigures, withSplits, type AnnualYear } from "@/lib/annual-figures";
import { loadAccounts } from "@/lib/esef/accounts.server";
import { EsefUnavailable, findLei } from "@/lib/esef/esef.server";
import { readExchangeRate } from "@/lib/exchange-rate";
import { europeanCountry } from "@/lib/finnhub-symbol";
import {
  CRITERIA,
  FIGURE,
  FINNHUB_SOURCE,
  type Figures,
  type ReportSource,
} from "@/lib/fundamentals";
import { readFigures } from "@/lib/fundamentals.server";
import { readProfile, readQuote, readYahooAccounts, type Quote } from "@/lib/yahoo.server";

export interface Company {
  name: string;
  sector: string | null;
  /** In millions, in the currency of the stock. */
  marketCap: number | null;
  figures: Figures;
  source: ReportSource;
  /** True when a service failed to answer, so the figures deserve another try soon. */
  temporary: boolean;
}

/** Countries whose reports filings.xbrl.org does not collect: https://filings.xbrl.org/source */
const UNCOLLECTED = new Set(["DE", "IE"]);

/** Net debt says nothing about a bank, so it stays unrated while the sector is unknown. */
const withoutDebt = (figures: Figures): Figures => ({
  ...figures,
  netDebtEbitda: null,
  negativeEbitda: null,
});

const isEmpty = (figures: Figures) =>
  !figures.loss && CRITERIA.every((c) => figures[FIGURE[c]] === null);

/** Figures from yearly accounts and today's price, which can be in another currency. */
async function rate(
  { currency, years }: { currency: string; years: AnnualYear[] },
  quote: Quote | null,
  restated: boolean,
) {
  const exchange = quote && (await readExchangeRate(quote.currency, currency));
  const price = quote && exchange ? quote.price * exchange : null;
  const result = annualFigures(withSplits(years, quote?.splits ?? [], restated), price);
  if (!result || isEmpty(result.figures)) return null;
  const cap = result.marketCap;
  return {
    figures: result.figures,
    marketCap: cap !== null && exchange ? Math.round(cap / exchange / 1e6) : null,
    yearEnd: years.reduce((last, y) => (y.end > last ? y.end : last), ""),
  };
}

/** Annual reports first, then Yahoo when the site has none for this company. */
async function readEuropean(
  symbol: string,
  country: string | null,
  known: { name: string; lei: string | null } | null,
): Promise<{ company: Company; lei: string | null } | null> {
  // The price is missing from the reports, and the sector too: both come from Yahoo.
  const [profile, quote] = await Promise.all([
    readProfile(symbol).catch(() => null),
    readQuote(symbol).catch(() => null),
  ]);
  const shared = {
    name: known?.name ?? profile?.name ?? symbol,
    sector: profile?.sector ?? null,
  };

  let fallback = false;
  let lei = known?.lei ?? null;
  if (country) {
    try {
      const names = [known?.name, profile?.name].filter((n) => n !== undefined);
      lei ??= await findLei(names, country);
      const accounts = lei ? await loadAccounts(lei) : null;
      const rated = accounts && (await rate(accounts, quote, true));
      if (accounts && rated) {
        const { marketCap, yearEnd } = rated;
        const figures = profile ? rated.figures : withoutDebt(rated.figures);
        const source: ReportSource = {
          provider: "esef",
          yearEnd,
          url: accounts.url,
          fallback: false,
        };
        const temporary = !accounts.complete || !quote || !profile;
        return { lei, company: { ...shared, figures, marketCap, source, temporary } };
      }
    } catch (error) {
      if (!(error instanceof EsefUnavailable)) throw error;
      // For a German company, no answer and no report most likely come to the same.
      fallback = lei !== null || !UNCOLLECTED.has(country);
    }
  }

  const accounts = await readYahooAccounts(symbol);
  const rated = accounts && (await rate(accounts, quote, false));
  if (!rated) return null;
  const { marketCap, yearEnd } = rated;
  const figures = profile ? rated.figures : withoutDebt(rated.figures);
  const source: ReportSource = {
    provider: "yahoo",
    yearEnd,
    url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/financials/`,
    fallback,
  };
  return {
    lei,
    company: {
      ...shared,
      figures,
      marketCap,
      source,
      temporary: fallback || !quote || !profile,
    },
  };
}

/**
 * The company behind a symbol such as "MC.PA", from the right source for its market, or null when
 * no source has figures. Also returns its LEI when it was found on the way.
 */
export async function readCompany(
  symbol: string,
  known: { name: string; lei: string | null } | null,
): Promise<{ company: Company; lei: string | null } | null> {
  const country = europeanCountry(symbol);
  if (country !== undefined) return readEuropean(symbol, country, known);
  const company = await readFigures(symbol);
  return (
    company && {
      lei: null,
      company: { ...company, source: FINNHUB_SOURCE, temporary: false },
    }
  );
}
