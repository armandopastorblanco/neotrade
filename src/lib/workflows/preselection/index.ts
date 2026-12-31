import { createWorkflow } from "@lovable.dev/workflows-sdk";
export const preselection = createWorkflow({
  id: "preselection",
  version: "v1",
  description:
    "Constitue l’historique US avec reprise puis choisit les candidats US et européens avant le scan du matin.",
}).handler(async (ctx) => {
  const plan = await ctx.step(
    "prepare",
    async () => {
      const { parisNow } = await import("@/lib/format");
      const now = new Date();
      const day = parisNow().day;
      const hour = Number(
        now.toLocaleTimeString("en-GB", {
          timeZone: "Europe/Paris",
          hour: "2-digit",
          hour12: false,
        }),
      );
      const trading = [2, 3, 4, 5, 6].includes(new Date(day).getUTCDay());
      return {
        daily: hour === 3 && trading,
        parts: [{ id: "0" }, { id: "1" }, { id: "2" }, { id: "3" }],
      };
    },
    {
      meta: {
        title: "Préparer la présélection",
        description:
          "Prépare la reprise de l’historique US. La sélection des dernières séances se fait du mardi au samedi à 3h, avant le scan de 7h.",
      },
    },
  );
  await ctx.step(
    "us-reference",
    async () => {
      const h = await import("@/lib/preselection/history.server");
      try {
        await h.refreshReferences();
        return true;
      } catch {
        await h.recordFailure("us", "reference");
        return false;
      }
    },
    {
      timeout: 600000,
      meta: {
        title: "Vérifier les références US",
        description:
          "Actualise une fois par semaine les actions ordinaires du Nasdaq et du NYSE auprès de Massive. Un échec n’interrompt pas le marché européen.",
      },
    },
  );
  for (const part of plan.parts)
    await ctx.step(
      `history-${part.id}`,
      async () => {
        const h = await import("@/lib/preselection/history.server");
        try {
          return await h.fillHistory();
        } catch {
          await h.recordFailure("us", "history");
          return { complete: false, sessions: 0 };
        }
      },
      {
        timeout: 300000,
        meta: {
          title: "Compléter l’historique US",
          description:
            "Ajoute les séances US en reprenant la dernière date enregistrée, sans dépasser cinq requêtes par minute. Aucun candidat US avant 300 séances complètes.",
          group: { id: "history", label: "Reprise de l’historique" },
        },
      },
    );
  const requests = await ctx.step(
    "europe-requests",
    async () => (await import("@/lib/preselection/europe.server")).referenceRequests(),
    {
      meta: {
        title: "Préparer les références européennes",
        description:
          "Prend les entreprises publiées encore en attente. Aucun symbole n’est admis avant vérification du nom, de la devise et des cours.",
      },
    },
  );
  for (const group of requests)
    await ctx.step(
      `verify-${group.id}`,
      async () => {
        const e = await import("@/lib/preselection/europe.server");
        try {
          await e.verifyRequests(group);
          return true;
        } catch {
          await (
            await import("@/lib/preselection/history.server")
          ).recordFailure("europe", "reference");
          return false;
        }
      },
      {
        timeout: 300000,
        meta: {
          title: "Vérifier les entreprises",
          description:
            "Recherche les titres sur les six places européennes et admet seulement ceux dont les cours, le nom et la devise correspondent. Les refus restent consultables par l’administrateur.",
          group: { id: "verification", label: "Référence européenne" },
        },
      },
    );
  if (plan.daily) {
    await ctx.step(
      "us-latest",
      async () => {
        const h = await import("@/lib/preselection/history.server");
        try {
          await h.latestUS();
          return true;
        } catch {
          await h.recordFailure("us", "history");
          return false;
        }
      },
      {
        timeout: 600000,
        meta: {
          title: "Lire la dernière séance",
          description:
            "Ajoute les dernières séances américaines manquantes. Le scan fixe reste disponible en cas d’échec.",
          branches: [{ id: "daily", description: "Présélection du matin" }],
        },
      },
    );
    const splits = await ctx.step(
      "us-splits",
      async () => {
        const h = await import("@/lib/preselection/history.server");
        try {
          return await h.splitsToRefresh();
        } catch {
          await h.recordFailure("us", "splits");
          return [];
        }
      },
      {
        timeout: 300000,
        meta: {
          title: "Détecter les divisions",
          description:
            "Consulte les opérations sur titres de Massive et repère les historiques à recharger.",
          branches: [{ id: "daily", description: "Présélection du matin" }],
        },
      },
    );
    for (const split of splits)
      await ctx.step(
        `split-${split.id}`,
        async () => {
          const h = await import("@/lib/preselection/history.server");
          try {
            await h.refreshSplit(split);
            return true;
          } catch {
            await h.recordFailure("us", "splits");
            return false;
          }
        },
        {
          timeout: 120000,
          meta: {
            title: "Recharger un titre divisé",
            description:
              "Recharge l’historique ajusté du titre concerné avant de le présélectionner.",
            branches: [{ id: "daily", description: "Présélection du matin" }],
            group: { id: "splits", label: "Divisions d’actions" },
          },
        },
      );
    const groups = await ctx.step(
      "europe-groups",
      async () => {
        const e = await import("@/lib/preselection/europe.server");
        const groups = await e.europeanGroups();
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const saved = await supabaseAdmin
          .from("market_ingestion")
          .update({ state: "loading", reason: null })
          .eq("market", "europe");
        if (saved.error) throw saved.error;
        return groups;
      },
      {
        meta: {
          title: "Préparer les cours européens",
          description: "Prend jusqu’à 400 titres européens vérifiés et activés.",
          branches: [{ id: "daily", description: "Présélection du matin" }],
        },
      },
    );
    for (const group of groups)
      await ctx.step(
        `europe-${group.id}`,
        async () => {
          const e = await import("@/lib/preselection/europe.server");
          try {
            return await e.refreshEuropean(group);
          } catch {
            await (
              await import("@/lib/preselection/history.server")
            ).recordFailure("europe", "unavailable");
            return { updated: 0, failed: group.rows.map((r) => r.symbol) };
          }
        },
        {
          timeout: 300000,
          meta: {
            title: "Lire les cours européens",
            description:
              "Lit les cours avec la source européenne du scan. Attend deux secondes entre titres, refait une seule lecture en cas d’échec et ajoute uniquement les séances manquantes.",
            branches: [{ id: "daily", description: "Présélection du matin" }],
            group: { id: "europe", label: "Cours européens" },
          },
        },
      );
    await ctx.step(
      "europe-summary",
      async () => (await import("@/lib/preselection/europe.server")).finishEuropean(),
      {
        meta: {
          title: "Résumer les lectures européennes",
          description:
            "Enregistre les titres lus et les échecs sans empêcher le scan de tourner sur l’univers fixe.",
          branches: [{ id: "daily", description: "Présélection du matin" }],
        },
      },
    );
    const selections = await ctx.step(
      "selection-plan",
      async () => (await import("@/lib/preselection/select.server")).selectionGroups(),
      {
        meta: {
          title: "Préparer les candidats",
          description:
            "Prépare les titres dont l’historique est disponible, sans charger tout l’historique de marché à la fois.",
          branches: [{ id: "daily", description: "Présélection du matin" }],
        },
      },
    );
    for (const group of selections)
      await ctx.step(
        `select-${group.id}`,
        async () => {
          const s = await import("@/lib/preselection/select.server");
          try {
            return await s.selectGroup(group);
          } catch {
            await (
              await import("@/lib/preselection/history.server")
            ).recordFailure(group.market, "unavailable");
            return { market: group.market, failed: group.stocks.length };
          }
        },
        {
          timeout: 300000,
          meta: {
            title: "Choisir les candidats",
            description:
              "Applique la liquidité, la tendance du scan et la proximité de la moyenne mobile ou du plus haut aux réglages de chaque personne. Ne modifie aucun signal.",
            branches: [{ id: "daily", description: "Présélection du matin" }],
            group: { id: "candidates", label: "Candidats par marché" },
          },
        },
      );
    await ctx.step(
      "finish",
      async () => (await import("@/lib/preselection/select.server")).finishSelection(),
      {
        meta: {
          title: "Appliquer les plafonds",
          description:
            "Classe les candidats par liquidité et applique les plafonds personnels, 150 aux US et 100 en Europe par défaut. Enregistre le bilan et l’état de chaque marché.",
          branches: [{ id: "daily", description: "Présélection du matin" }],
        },
      },
    );
  }
});
