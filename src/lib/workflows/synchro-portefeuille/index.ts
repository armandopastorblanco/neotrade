import { createWorkflow } from "@lovable.dev/workflows-sdk";

import { synchroPortefeuilleV2 } from "./v2";

export const synchroPortefeuille = createWorkflow({
  id: "synchro-portefeuille",
  version: "v3",
  description:
    "Lit les nouveaux mouvements dans le Google Sheet de chaque utilisateur qui en a connecté un, enregistre la valeur de la semaine et confirme les ordres passés.",
})
  .previousVersions([synchroPortefeuilleV2])
  .handler(async (ctx) => {
    const owners = await ctx.step(
      "find-owner",
      async () => (await import("@/lib/portfolio/import.server")).sheetOwners(),
      {
        retry: { maxAttempts: 3, backoff: "fixed", baseMs: 5000 },
        meta: {
          title: "Trouver les utilisateurs",
          description: `Cherche les personnes qui ont connecté un Google Sheet.
- Laisse de côté celles qui déposent un fichier CSV ou saisissent leurs mouvements à la main.
- S'arrête à 1 000 personnes.`,
        },
      },
    );

    for (const userId of owners) {
      await ctx.step(
        `sync-portfolio-${userId}`,
        async () => (await import("@/lib/portfolio/import.server")).syncForWorkflow(userId),
        {
          timeout: 300000,
          retry: { maxAttempts: 2, backoff: "fixed", baseMs: 60000 },
          meta: {
            title: "Synchroniser le portefeuille",
            description: `Lit le Google Sheet de la personne, sans jamais le modifier, et met son portefeuille à jour.
- Ajoute seulement les lignes nouvelles, et écarte les doublons.
- Remplace un mouvement saisi à la main par la ligne importée qui lui correspond, en gardant sa note et son ordre. Entre plusieurs possibles, laisse la ligne en attente et pose la question sur la page Portefeuille.
- Garde les dernières données quand le Sheet n'est plus lisible ou qu'une colonne manque, et le dit sur la page Portefeuille.
- Lit les derniers cours chez Yahoo, ou chez Finnhub pour une action américaine que Yahoo ne donne pas.
- Recalcule positions, plus-values, espèces et valeur en euros, au taux du jour.
- Cherche l'exécution des ordres notés comme passés chez Revolut : même ticker, même sens, date et quantité. Ne choisit jamais entre plusieurs mouvements possibles.
- Reporte le stop et l'objectif d'un ordre exécuté sur la position, et suit son opportunité.
- Vérifie ensuite les signaux de vente des titres détenus.
- Enregistre le point de la semaine, et reprend la valeur comme capital des Réglages quand toutes les positions ont un cours.
- Quand Google ne répond pas, passe à la personne suivante et réessaie plus tard.`,
            group: { id: "portfolios", label: "Portefeuilles" },
          },
        },
      );
    }

    // Google may answer a few minutes later. A sheet no longer shared will not.
    const late = await ctx.step(
      "find-late-sheets",
      async () => (await import("@/lib/portfolio/import.server")).unansweredSheets(),
      {
        retry: { maxAttempts: 3, backoff: "fixed", baseMs: 5000 },
        meta: {
          title: "Trouver les Sheets sans réponse",
          description: "Cherche les personnes dont le Google Sheet n'a pas répondu à l'instant.",
        },
      },
    );
    if (late.length > 0) {
      await ctx.sleep(300000, {
        id: "wait-for-google",
        meta: {
          description: "Attend cinq minutes avant de relire les Google Sheets restés sans réponse.",
          branches: [{ id: "late-sheets", description: "Des Google Sheets n'ont pas répondu" }],
        },
      });
      for (const userId of late) {
        await ctx.step(
          `retry-portfolio-${userId}`,
          async () => (await import("@/lib/portfolio/import.server")).syncForWorkflow(userId),
          {
            timeout: 300000,
            meta: {
              title: "Relire le Google Sheet",
              description:
                "Refait la même synchronisation pour une personne dont le Google Sheet n'avait pas répondu. En cas de nouvel échec, garde ses dernières données et le dit sur la page Portefeuille.",
              branches: [{ id: "late-sheets", description: "Des Google Sheets n'ont pas répondu" }],
              group: { id: "late-portfolios", label: "Portefeuilles à relire" },
            },
          },
        );
      }
    }
  });
