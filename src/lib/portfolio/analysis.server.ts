import { streamResponse } from "@lovable.dev/ai-gateway";

import type { Breakdowns } from "@/lib/portfolio/breakdown";
import type { Valuation } from "@/lib/portfolio/compute";
import { analysisSchema, type PortfolioAnalysis } from "@/lib/portfolio/report";
import type { Sector } from "@/lib/sectors";

/** A position that lost this much of its cost, in percent, is a strong loss. */
export const STRONG_LOSS = 20;

const INSTRUCTIONS = `Tu commentes la composition d'un portefeuille boursier pour son propriétaire, en français simple.
Règles :
- Utilise uniquement les chiffres fournis. N'ajoute aucun autre chiffre, fait, actualité, prévision ou comparaison avec un indice, même si tu les connais. Ne calcule pas de nouveau chiffre.
- "concentration" : 2 à 4 phrases sur le poids des plus grandes lignes et la part des 5 premières.
- "diversification" : 2 à 4 phrases sur la répartition par secteur, par marché et par devise, et la part des espèces.
- "losses" : 1 à 4 phrases sur les lignes marquées en forte perte, avec leur perte et leur poids. S'il n'y en a aucune, dis-le.
- Ne recommande jamais d'acheter, de vendre, de renforcer, d'alléger ou de conserver un titre, même indirectement. Décris, ne conseille pas.
- Nomme les titres par leur nom. N'écris jamais une clé technique.`;

const round = (value: number | null) => (value === null ? null : Math.round(value * 10) / 10);

/** Comments on figures already computed. The model receives no movement and no account detail. */
export async function writeAnalysis(
  valuation: Valuation,
  parts: Breakdowns,
  nameOf: (ticker: string, currency: string) => string,
  sectorNames: Record<Sector, string>,
): Promise<PortfolioAnalysis | null> {
  const text = { type: "string" as const };
  const sectorName = (key: Sector | "unknown" | "cash") =>
    key === "cash" ? "Espèces" : key === "unknown" ? "Secteur inconnu" : sectorNames[key];
  try {
    const stream = await streamResponse({
      model: "openai/gpt-6-astra",
      instructions: INSTRUCTIONS,
      input: JSON.stringify({
        nombre_de_lignes: valuation.positions.length,
        poids_des_5_premieres_lignes_en_pourcent: round(parts.topFive),
        seuil_de_forte_perte_en_pourcent: -STRONG_LOSS,
        lignes: valuation.positions.map((p) => ({
          titre: nameOf(p.ticker, p.currency),
          poids_en_pourcent: round(p.weight),
          plus_ou_moins_value_en_pourcent: round(p.gainPercent),
          en_forte_perte: (p.gainPercent ?? 0) <= -STRONG_LOSS,
        })),
        secteurs_en_pourcent: Object.fromEntries(
          parts.sector.map((s) => [sectorName(s.key), round(s.share)]),
        ),
        marches_en_pourcent: Object.fromEntries(
          parts.market.map((s) => [
            { us: "États-Unis", europe: "Europe", cash: "Espèces" }[s.key],
            round(s.share),
          ]),
        ),
        devises_en_pourcent: Object.fromEntries(parts.currency.map((s) => [s.key, round(s.share)])),
      }),
      text: {
        format: {
          type: "json_schema",
          name: "analyse_du_portefeuille",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["concentration", "diversification", "losses"],
            properties: { concentration: text, diversification: text, losses: text },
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
    const parsed = analysisSchema.safeParse(JSON.parse(output));
    return parsed.success ? parsed.data : null;
  } catch (error) {
    console.error("The portfolio comments could not be written", error);
    return null;
  }
}
