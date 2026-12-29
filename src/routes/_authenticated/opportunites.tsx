import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { OpportunityCard } from "@/components/opportunity-card";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { opportunitiesQuery } from "@/lib/data";
import { pageMeta } from "@/lib/page-meta";

export const Route = createFileRoute("/_authenticated/opportunites")({
  validateSearch: z.object({ marche: z.string().default("bourse").catch("bourse") }),
  head: () =>
    pageMeta("Opportunités", "Idées de trades en bourse long terme et en crypto, avec leur ratio."),
  loader: ({ context }) => context.queryClient.ensureQueryData(opportunitiesQuery),
  component: OpportunitiesPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const MARKETS = [
  { value: "bourse", label: "Bourse long terme" },
  { value: "crypto", label: "Crypto" },
];

function OpportunitiesPage() {
  const { data } = useSuspenseQuery(opportunitiesQuery);
  const { marche } = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <>
      <PageHeader title="Opportunités" />
      {data.some((o) => o.is_demo) && (
        <p className="mb-5 rounded-md border border-dashed border-input px-3 py-2.5 text-sm text-muted-foreground">
          Exemples fictifs : ces prix et ces thèses ne sont pas des conseils d'investissement.
        </p>
      )}
      <Tabs
        value={marche === "crypto" ? "crypto" : "bourse"}
        onValueChange={(value) => void navigate({ to: ".", search: { marche: value } })}
      >
        <TabsList className="grid h-12 w-full grid-cols-2 md:inline-grid md:h-11 md:w-auto">
          {MARKETS.map((m) => (
            <TabsTrigger key={m.value} value={m.value} className="h-full px-5">
              {m.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {MARKETS.map((m) => {
          const list = data.filter((o) => (o.asset_type === "crypto") === (m.value === "crypto"));
          return (
            <TabsContent key={m.value} value={m.value} className="mt-5">
              {list.length > 0 ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {list.map((o) => (
                    <OpportunityCard key={o.id} opportunity={o} />
                  ))}
                </div>
              ) : (
                <p className="py-8 text-muted-foreground">Aucune opportunité pour le moment.</p>
              )}
            </TabsContent>
          );
        })}
      </Tabs>
    </>
  );
}
