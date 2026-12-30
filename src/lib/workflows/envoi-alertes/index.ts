import { createWorkflow } from "@lovable.dev/workflows-sdk";

import { envoiAlertesV2 } from "./v2";

export const envoiAlertes = createWorkflow({
  id: "envoi-alertes",
  version: "v3",
  description: "Envoie les alertes du jour par e-mail et sur le téléphone, à l'heure choisie.",
})
  .previousVersions([envoiAlertesV2])
  .handler(async (ctx) => {
    const now = await ctx.now({
      id: "send-time",
      meta: { description: "Note l'heure de l'envoi." },
    });

    const due = await ctx.step(
      "find-people",
      async () => (await import("./alerts.server")).peopleToAlert(new Date(now).toISOString()),
      {
        retry: { maxAttempts: 3, backoff: "fixed", baseMs: 5000 },
        meta: {
          title: "Trouver qui prévenir",
          description: `Cherche les personnes dont l'heure d'envoi est l'heure actuelle à Paris.
- Prend seulement celles qui ont choisi l'e-mail ou la notification du téléphone.
- S'arrête à 500 personnes.`,
        },
      },
    );

    for (const userId of due.userIds) {
      await ctx.step(
        `send-alerts-${userId}`,
        async () => (await import("./alerts.server")).sendAlerts(userId, due.day, { sales: true }),
        {
          meta: {
            title: "Envoyer les alertes du jour",
            description: `Envoie en un seul message les alertes datées du jour, et le mardi celles de dimanche et lundi.
- Mesure le nombre de positions et l'exposition par secteur sur le portefeuille importé, ou sur le journal quand il n'y en a pas.
- Commence par les cartes de vente classées « Protection », puis les signaux que la personne a demandé à surveiller, puis les prises de bénéfices et les problèmes sur les positions ouvertes, les actifs de la watchlist, puis les autres signaux.
- Ne dépasse pas le nombre d'alertes par jour choisi dans les Réglages.
- N'envoie rien quand il n'y a aucune alerte.
- L'e-mail part de Lovable vers le propriétaire du projet, et seulement pour ses propres alertes.
- La notification part vers chaque appareil où la personne l'a activée.`,
            group: { id: "people", label: "Personnes à prévenir" },
          },
        },
      );
    }
  });
