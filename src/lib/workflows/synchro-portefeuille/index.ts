import { createWorkflow } from "@lovable.dev/workflows-sdk";

import { synchroPortefeuilleV1 } from "./v1";

export const synchroPortefeuille = createWorkflow({
  id: "synchro-portefeuille",
  version: "v2",
  description:
    "Lit les nouveaux mouvements du portefeuille dans le Google Sheet, enregistre sa valeur de la semaine et confirme les ordres passés.",
})
  .previousVersions([synchroPortefeuilleV1])
  .handler(async (ctx) => {
    const owners = await ctx.step(
      "find-owner",
      async () => (await import("@/lib/portfolio/sync.server")).sheetOwners(),
      {
        retry: { maxAttempts: 3, backoff: "fixed", baseMs: 5000 },
        meta: {
          title: "Trouver le propriétaire",
          description:
            "Cherche le compte administrateur : le Google Sheet contient son portefeuille, et seulement le sien.",
        },
      },
    );

    for (const userId of owners) {
      await ctx.step(
        `sync-portfolio-${userId}`,
        async () => {
          const { syncPortfolio } = await import("@/lib/portfolio/sync.server");
          const result = await syncPortfolio(userId);
          // Google may answer a minute later. A sheet no longer shared will not.
          if (result.error === "unavailable") throw new Error("The sheet did not answer.");
          return result;
        },
        {
          timeout: 300000,
          retry: { maxAttempts: 3, backoff: "fixed", baseMs: 60000 },
          meta: {
            title: "Synchroniser le portefeuille",
            description: `Lit l'onglet des mouvements du Google Sheet, sans jamais le modifier, et met le portefeuille à jour.
- Ajoute seulement les lignes nouvelles, et écarte les doublons.
- Garde les dernières données quand le Sheet n'est plus lisible ou qu'une colonne manque, et le dit sur la page Portefeuille.
- Lit les derniers cours chez Yahoo, ou chez Finnhub pour une action américaine que Yahoo ne donne pas.
- Recalcule positions, plus-values, espèces et valeur en euros, au taux du jour.
- Cherche l'exécution des ordres notés comme passés chez Revolut : même ticker, même sens, date et quantité. Ne choisit jamais entre plusieurs mouvements possibles.
- Reporte le stop et l'objectif d'un ordre exécuté sur la position, et suit son opportunité.
- Vérifie ensuite les signaux de vente des titres détenus.
- Enregistre le point de la semaine, et reprend la valeur comme capital des Réglages quand toutes les positions ont un cours.`,
            group: { id: "portfolios", label: "Portefeuilles" },
          },
        },
      );
    }
  });
