import { streamResponse } from "@lovable.dev/ai-gateway";
import { z } from "zod";

import type { Lang } from "@/lib/i18n";
import type { TechnicalComment, TechnicalFigures, Verdict } from "@/lib/technical-analysis";

export const technicalCommentSchema = z.object({
  situation: z.string(),
  levels: z.string(),
  performance: z.string(),
  strength: z.string(),
  watch: z.string(),
});

const LANGUAGE: Record<Lang, string> = {
  fr: "français",
  en: "English",
  es: "español",
};

/** Wording only: every number and the verdict have already been fixed by the pure functions. */
export async function writeTechnicalComment(
  figures: TechnicalFigures,
  verdict: Verdict,
  language: Lang,
): Promise<TechnicalComment | null> {
  const instructions = `Tu rédiges une lecture technique d'un titre détenu, en ${LANGUAGE[language]}.
Tu ne fais aucune recherche et tu n'utilises aucun outil. Tu n'ajoutes aucun chiffre, fait, actualité ou prévision qui ne figure pas dans les données fournies. Tu ne recalcules rien et tu ne changes jamais le verdict.
Le verdict fourni est déjà décidé par les règles de l'application : tu l'expliques, tu ne le remplaces pas.
Réponds uniquement avec un objet JSON à cinq propriétés de texte :
- situation : 2 à 5 phrases sur la tendance, la position par rapport à la MM200, la performance et le marché.
- levels : 2 à 5 phrases sur les supports, résistances, le stop et l'objectif.
- performance : 2 à 5 phrases sur la performance relative, sans comparaison ajoutée.
- strength : 2 à 5 phrases sur la qualité de la tendance (pente, alignement, RSI, extension, volume). Si les données manquent, indique-le clairement.
- watch : exactement trois points concrets à surveiller, chacun sur une ligne commençant par « • ».
Utilise les noms des champs fournis pour comprendre les chiffres, mais rédige pour le propriétaire. Ne donne pas de conseil différent du verdict.`;
  try {
    // Keep the stored precision for calculations, but never ask the model to read a long float.
    const figuresForPrompt = JSON.stringify(figures, (_key, value) =>
      typeof value === "number" ? Math.round(value * 100) / 100 : value,
    );
    const stream = await streamResponse({
      model: "openai/gpt-6-astra",
      instructions,
      input: JSON.stringify({
        consigne: "Réponds uniquement avec le JSON demandé, dans la langue indiquée.",
        langue: language,
        verdict: verdict.value,
        regle_du_verdict: verdict.rule,
        chiffres: JSON.parse(figuresForPrompt),
      }),
      text: {
        format: {
          type: "json_schema",
          name: "analyse_technique",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["situation", "levels", "performance", "strength", "watch"],
            properties: {
              situation: { type: "string" },
              levels: { type: "string" },
              performance: { type: "string" },
              strength: { type: "string" },
              watch: { type: "string" },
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
    const parsed = technicalCommentSchema.safeParse(JSON.parse(output));
    return parsed.success ? parsed.data : null;
  } catch (error) {
    // A failed wording never discards the figures or changes the verdict.
    console.error("The technical analysis comments could not be written", error);
    return null;
  }
}
