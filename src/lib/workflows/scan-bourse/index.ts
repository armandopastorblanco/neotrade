import { createWorkflow } from "@lovable.dev/workflows-sdk";

import { scanBourseV1 } from "./v1";

export const scanBourse = createWorkflow({
  id: "scan-bourse",
  version: "v2",
  description:
    "Lit les cours quotidiens des actions de l'univers et publie les signaux de repli et de cassure.",
})
  .previousVersions([scanBourseV1])
  .handler(async (ctx) => {
    const plan = await ctx.step(
      "load-universe",
      async () => (await import("./scan.server")).loadPlan({ onDemand: true }),
      {
        retry: { maxAttempts: 3, backoff: "fixed", baseMs: 5000 },
        meta: {
          title: "Charger l'univers",
          description: `Lit la liste des titres à analyser et les Réglages de chaque personne, avec leur version.
- Ajoute les titres hors de la liste pour lesquels une personne attend un signal, et ceux dont un signal trouvé pendant une analyse est encore actif.
- Laisse de côté les places de cotation et les types d'actifs que personne n'a activés, sauf un titre dont un signal est encore actif.
- Prend au plus 790 actions, pour rester sous la limite quotidienne de la formule gratuite de Twelve Data.
- Clôture les signaux actifs des actions retirées de la liste.`,
        },
      },
    );

    const readable = await ctx.step(
      "read-indices",
      async () => (await import("./scan.server")).readIndices(plan),
      {
        retry: { maxAttempts: 3, backoff: "fixed", baseMs: 61000 },
        meta: {
          title: "Lire les indices",
          description: `Lit les cours de chaque indice de référence, pour comparer sa dernière clôture à sa moyenne longue.
- Utilise un fonds coté qui réplique l'indice, par exemple SPY pour le S&P 500.
- Quand le filtre de tendance est actif, un indice sous sa moyenne ou illisible bloque les nouveaux signaux de ses titres.`,
        },
      },
    );

    for (const batch of plan.batches) {
      await ctx.step(
        `scan-batch-${batch.id}`,
        async () =>
          (await import("./scan.server")).scanBatch(batch, {
            day: plan.day,
            days: plan.days,
            people: plan.people,
            readable,
          }),
        {
          timeout: 240000,
          retry: { maxAttempts: 3, backoff: "fixed", baseMs: 5000 },
          meta: {
            title: "Analyser 8 actions",
            description: `Lit au moins 250 jours de cours chez Twelve Data pour 8 actions au plus, puis applique les règles avec les Réglages de chaque personne.
- Attend une minute avant chaque groupe pour respecter la limite de 8 lectures par minute.
- N'utilise que des journées terminées, avec leur volume complet.
- Clôture un signal actif quand son stop ou son objectif est atteint ; si les deux le sont le même jour, le stop compte.
- Pour un titre hors de la liste, crée un signal seulement pour les personnes qui l'attendent.
- Écarte les secteurs exclus, les capitalisations trop petites et les notes fondamentales sous le minimum choisi.
- Garde un titre dont le secteur, la capitalisation ou la note est inconnu.
- Relit les chiffres d'une société américaine chez Finnhub tous les 7 jours.
- Note sur chaque opportunité la version des Réglages utilisée.
- Garde seulement la cassure quand une action remplit les deux règles le même jour.
- Ne crée pas un signal identique à un signal encore actif.
- Ajoute la date des prochains résultats quand Finnhub la connaît, sans bloquer le signal.
- Note sur la Watchlist pourquoi une action n'a pas pu être lue, puis passe à la suivante.
- S'arrête si Twelve Data refuse la clé ou si la limite de crédits est atteinte.`,
            group: { id: "stock-batches", label: "Groupes de 8 actions" },
          },
        },
      );
    }

    for (const company of plan.companies) {
      await ctx.step(
        `read-company-${company.id}`,
        async () => (await import("./scan.server")).refreshEuropean(company),
        {
          timeout: 240000,
          meta: {
            title: "Lire une société européenne",
            description: `Lit les chiffres d'une société européenne, pour lui donner une note.
- Prend ses 4 derniers rapports annuels sur filings.xbrl.org, ou les chiffres de Yahoo quand elle n'y a aucun rapport.
- Garde ces chiffres 90 jours, ou un seul jour si une source n'a pas répondu.
- Passe après l'analyse des cours : la note sert aux signaux du lendemain et aux fiches.
- Note un poste absent ou ambigu comme inconnu, sans jamais l'estimer.`,
            group: { id: "companies", label: "Sociétés européennes" },
          },
        },
      );
    }
  });
