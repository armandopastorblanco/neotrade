import { useSuspenseQueries } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { AnalysisSearch } from "@/components/analysis-search";
import { OpportunityCard } from "@/components/opportunity-card";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { SaleCards } from "@/components/sale-cards";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { holdingsQuery, opportunitiesQuery, portfolioQuery, salesQuery } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { isHeld } from "@/lib/portfolio/held";

export const Route = createFileRoute("/_authenticated/opportunites")({
  validateSearch: z.object({ marche: z.string().default("bourse").catch("bourse") }),
  head: () => pageMeta("opportunities"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(opportunitiesQuery),
      queryClient.ensureQueryData(holdingsQuery),
      queryClient.ensureQueryData(salesQuery),
      queryClient.ensureQueryData(portfolioQuery),
    ]),
  component: OpportunitiesPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const MARKETS = [
  { value: "bourse", label: "stocks" },
  { value: "crypto", label: "crypto" },
] as const;

function OpportunitiesPage() {
  const { m } = useI18n();
  const [{ data }, { data: holdings }, { data: sales }] = useSuspenseQueries({
    queries: [opportunitiesQuery, holdingsQuery, salesQuery],
  });
  const { marche } = Route.useSearch();
  const navigate = Route.useNavigate();
  const toSell = sales.filter((card) => card.active).length;

  return (
    <>
      <PageHeader title={m.nav.opportunities} />
      <Tabs
        value={marche === "crypto" || marche === "ventes" ? marche : "bourse"}
        onValueChange={(value) => void navigate({ to: ".", search: { marche: value } })}
      >
        <TabsList className="grid h-12 w-full grid-cols-3 md:inline-grid md:h-11 md:w-auto">
          {MARKETS.map((market) => (
            <TabsTrigger
              key={market.value}
              value={market.value}
              className="h-full min-w-0 px-2 md:px-5"
            >
              {m.opportunities[market.label]}
            </TabsTrigger>
          ))}
          <TabsTrigger value="ventes" className="h-full min-w-0 px-2 md:px-5">
            {m.opportunities.sales}
            {toSell > 0 && ` (${toSell})`}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="ventes" className="mt-5">
          <SaleCards />
        </TabsContent>
        {MARKETS.map((market) => {
          const list = data.filter(
            (o) => (o.asset_type === "crypto") === (market.value === "crypto"),
          );
          return (
            <TabsContent key={market.value} value={market.value} className="mt-5">
              {list.some((o) => o.is_demo) && (
                <p className="mb-5 rounded-md border border-dashed border-input px-3 py-2.5 text-sm text-muted-foreground">
                  {m.opportunities.demo}
                </p>
              )}
              {list.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {list.map((o) => (
                    <OpportunityCard
                      key={o.id}
                      opportunity={o}
                      held={
                        o.direction === "achat" &&
                        o.asset_type !== "crypto" &&
                        isHeld(o, holdings.stocks)
                      }
                    />
                  ))}
                </div>
              ) : (
                <p className="py-8 text-muted-foreground">{m.opportunities.none}</p>
              )}
            </TabsContent>
          );
        })}
      </Tabs>
      <AnalysisSearch />
    </>
  );
}
