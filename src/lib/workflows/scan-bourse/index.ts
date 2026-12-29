import { createWorkflow } from "@lovable.dev/workflows-sdk";

export const scanBourse = createWorkflow({
  id: "scan-bourse",
  version: "v1",
  description:
    "Lit les cours quotidiens des actions de l'univers et publie les signaux de repli et de cassure.",
}).handler(async (ctx) => {
  const plan = await ctx.step(
    "load-universe",
    async () => (await import("./scan.server")).loadPlan(),
    {
      retry: { maxAttempts: 3, backoff: "fixed", baseMs: 5000 },
      meta: {
        title: "Charger l'univers",
        description: `Lit la liste des actions à analyser et les seuils choisis dans les Réglages.
- Prend au plus 790 actions, pour rester sous la limite quotidienne de la formule gratuite de Twelve Data.
- Clôture les signaux actifs des actions retirées de la liste.`,
      },
    },
  );

  const trends = await ctx.step(
    "read-indices",
    async () => (await import("./scan.server")).readTrends(plan),
    {
      retry: { maxAttempts: 3, backoff: "fixed", baseMs: 61000 },
      meta: {
        title: "Vérifier la tendance des indices",
        description: `Compare la dernière clôture de chaque indice de référence à sa moyenne de 200 jours.
- Utilise un fonds coté qui réplique l'indice, par exemple SPY pour le S&P 500.
- Sous sa moyenne, aucun nouveau signal n'est créé pour les actions de cet indice.
- Si l'indice n'a pas pu être lu, aucun nouveau signal n'est créé non plus.`,
      },
    },
  );

  for (const batch of plan.batches) {
    await ctx.step(
      `scan-batch-${batch.id}`,
      async () =>
        (await import("./scan.server")).scanBatch(batch, {
          day: plan.day,
          rules: plan.rules,
          trends,
        }),
      {
        timeout: 240000,
        retry: { maxAttempts: 3, backoff: "fixed", baseMs: 5000 },
        meta: {
          title: "Analyser 8 actions",
          description: `Lit au moins 250 jours de cours chez Twelve Data pour 8 actions au plus, puis applique les règles de repli et de cassure.
- Attend une minute avant chaque groupe pour respecter la limite de 8 lectures par minute.
- N'utilise que des journées terminées, avec leur volume complet.
- Clôture un signal actif quand son stop ou son objectif est atteint ; si les deux le sont le même jour, le stop compte.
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
});
