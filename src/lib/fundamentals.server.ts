import { streamResponse } from "@lovable.dev/ai-gateway";
import { z } from "zod";

import { finnhub } from "@/lib/finnhub.server";
import {
  commentsSchema,
  CRITERIA,
  FIGURE,
  type Comments,
  type Criterion,
  type Figures,
  type ReportSource,
  type Scores,
} from "@/lib/fundamentals";

const profileSchema = z.object({
  name: z.string().optional(),
  finnhubIndustry: z.string().optional(),
  shareOutstanding: z.number().nullish(),
});
const metricSchema = z.object({
  metric: z.record(z.string(), z.unknown()).nullish(),
  series: z
    .object({
      annual: z
        .record(z.string(), z.array(z.object({ period: z.string(), v: z.number().nullish() })))
        .nullish(),
    })
    .nullish(),
});

const round = (value: number | null) => (value === null ? null : Math.round(value * 100) / 100);

/** Sign of the first known value, or null when none is known. */
const isNegative = (value: number | null) => (value === null ? null : value < 0);

/** The figures of a company, or null when Finnhub does not know it. */
export async function readFigures(symbol: string): Promise<{
  name: string;
  sector: string | null;
  /** In millions, in the currency of the stock. */
  marketCap: number | null;
  figures: Figures;
} | null> {
  const [profile, { metric, series }] = await Promise.all([
    finnhub("/stock/profile2", { symbol }, profileSchema),
    finnhub("/stock/metric", { symbol, metric: "all" }, metricSchema),
  ]);
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = metric?.[key];
      if (typeof value === "number" && Number.isFinite(value)) return value;
    }
    return null;
  };
  /** Values of one yearly series by financial year end, latest first. */
  const yearly = (key: string) =>
    [...(series?.annual?.[key] ?? [])].sort((a, b) => b.period.localeCompare(a.period));

  const per = pick("peTTM", "peBasicExclExtraTTM", "peExclExtraTTM");
  const loss = isNegative(
    pick("epsTTM", "epsBasicExclExtraItemsTTM", "epsExclExtraItemsTTM", "netProfitMarginTTM"),
  );

  // Finnhub gives no net debt: it is what the enterprise value adds to the market value.
  const enterprise = pick("enterpriseValue");
  const market = pick("marketCapitalization");
  const perShare = pick("ebitdPerShareTTM", "ebitdPerShareAnnual");
  const multiple = pick("evEbitdaTTM");
  const ebitda =
    perShare !== null && profile.shareOutstanding
      ? perShare * profile.shareOutstanding
      : enterprise !== null && multiple
        ? enterprise / multiple
        : null;

  // The dividend per share of a year is the share of its earnings that was paid out.
  const earnings = new Map(yearly("eps").map((e) => [e.period, e.v]));
  const [latest, previous] = yearly("payoutRatio").map(({ period, v }) => {
    const eps = earnings.get(period);
    return typeof v === "number" && typeof eps === "number" ? v * eps : null;
  });
  const dividend = pick("dividendPerShareTTM", "dividendPerShareAnnual");
  const payout = pick("payoutRatioTTM", "payoutRatioAnnual");

  const figures: Figures = {
    per: per !== null && per > 0 && !loss ? round(per) : null,
    revenueGrowth: round(pick("revenueGrowth3Y")),
    roe: round(pick("roeTTM", "roeRfy")),
    netDebtEbitda:
      enterprise !== null && market !== null && ebitda !== null && ebitda > 0
        ? round((enterprise - market) / ebitda)
        : null,
    payout: payout !== null && payout >= 0 && !loss ? round(payout) : null,
    dividendChange:
      typeof latest === "number" && typeof previous === "number" && previous > 0
        ? round((latest / previous - 1) * 100)
        : null,
    loss: loss ?? (per === null ? null : per < 0),
    negativeEbitda: isNegative(ebitda ?? perShare),
    negativeEquity: isNegative(pick("bookValuePerShareQuarterly", "bookValuePerShareAnnual")),
    paysDividend: dividend !== null ? dividend > 0 : payout === null ? null : payout > 0,
  };
  if (CRITERIA.every((c) => figures[FIGURE[c]] === null)) return null;
  return {
    name: profile.name || symbol,
    sector: profile.finnhubIndustry || null,
    marketCap: market,
    figures,
  };
}

/** What the model reads about one criterion: the measure, its value, and what replaces it. */
function describe(
  c: Criterion,
  f: Figures,
  yearly: boolean,
): Record<string, string | number | null> {
  switch (c) {
    case "valuation":
      return {
        mesure: yearly
          ? "PER, capitalisation / résultat net du dernier exercice publié (nombre de fois)"
          : "PER, cours / bénéfice par action des 12 derniers mois (nombre de fois)",
        valeur: f.loss ? "bénéfice négatif" : f.per,
      };
    case "growth":
      return {
        mesure: "Croissance annuelle moyenne du chiffre d'affaires sur 3 ans (en %)",
        valeur: f.revenueGrowth,
      };
    case "profitability":
      return { mesure: "ROE, résultat net / capitaux propres (en %)", valeur: f.roe };
    case "debt":
      return {
        mesure: "Dette nette / EBITDA (nombre de fois, négatif = trésorerie nette)",
        valeur: f.negativeEbitda ? "EBITDA négatif" : f.netDebtEbitda,
      };
    case "dividend":
      return {
        mesure: "Taux de distribution, dividendes / résultat net (en %)",
        valeur: f.loss ? "dividende versé malgré un résultat négatif" : f.payout,
        ...(f.dividendChange !== null && {
          evolution_du_dividende_par_action_sur_un_exercice_en_pourcent: f.dividendChange,
        }),
      };
  }
}

const INSTRUCTIONS = `Tu commentes des chiffres d'entreprise pour un investisseur particulier, en français simple.
Règles :
- Utilise uniquement les chiffres fournis. N'ajoute aucun autre chiffre, fait, événement, comparaison sectorielle chiffrée ou prévision, même si tu les connais.
- Pour chaque critère fourni : exactement 2 phrases, la première cite la valeur fournie, la seconde dit ce qu'elle signifie. Appelle chaque critère par sa mesure, jamais par sa clé technique.
- Synthèse : exactement 3 phrases, sur les forces, les faiblesses et le point à surveiller.
- Si un critère est absent des données, n'en déduis rien.
- Ne donne ni note, ni étoiles, ni conseil d'achat ou de vente.`;

/** French comments on the figures. The model never sees the stars, so it cannot argue with them. */
export async function writeComments(
  company: { name: string; sector: string | null; figures: Figures; source: ReportSource },
  scores: Scores,
): Promise<Comments | null> {
  const rated = CRITERIA.filter((c) => scores[c].stars !== null);
  if (rated.length === 0) return null;
  const { yearEnd } = company.source;
  const text = { type: "string" as const };
  try {
    const stream = await streamResponse({
      model: "openai/gpt-6-astra",
      instructions: INSTRUCTIONS,
      input: JSON.stringify({
        societe: company.name,
        secteur: company.sector,
        ...(yearEnd && { exercice_clos_le: yearEnd }),
        chiffres: Object.fromEntries(
          rated.map((c) => [c, describe(c, company.figures, yearEnd !== null)]),
        ),
      }),
      text: {
        format: {
          type: "json_schema",
          name: "commentaires",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["criteria", "summary"],
            properties: {
              criteria: {
                type: "object",
                additionalProperties: false,
                required: rated,
                properties: Object.fromEntries(rated.map((c) => [c, text])),
              },
              summary: text,
            },
          },
        },
      },
    });
    let output = "";
    let completed = false;
    for await (const event of stream) {
      if (event.type === "response.output_text.delta") output += event.delta;
      if (event.type === "response.completed") completed = true;
    }
    if (!completed) return null;
    const parsed = commentsSchema.safeParse(JSON.parse(output));
    return parsed.success ? parsed.data : null;
  } catch (error) {
    // Scores stand without texts; a failed or ambiguous call is not automatically repeated.
    console.error("The comments could not be written", error);
    return null;
  }
}
