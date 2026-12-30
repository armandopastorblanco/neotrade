import { useSuspenseQueries } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { OrderCard } from "@/components/orders/order-card";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { isAdminQuery, ordersQuery, portfolioQuery } from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { matchOrders } from "@/lib/order-match";
import { isOpen, isWaiting } from "@/lib/orders";
import { pageMeta } from "@/lib/page-meta";

export const Route = createFileRoute("/_authenticated/ordres")({
  head: () => pageMeta("orders"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(ordersQuery),
      queryClient.ensureQueryData(portfolioQuery),
      queryClient.ensureQueryData(isAdminQuery),
    ]),
  component: OrdersPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function OrdersPage() {
  const { m } = useI18n();
  const t = m.orders;
  const [{ data: orders }, { data: portfolio }, { data: canSync }] = useSuspenseQueries({
    queries: [ordersQuery, portfolioQuery, isAdminQuery],
  });
  const used = new Set(orders.executions.map((e) => e.movement_id));
  const matches = matchOrders(orders.tickets.filter(isWaiting), portfolio.movements, used);
  const sections = [
    { id: "en-cours", title: t.open, empty: t.noOpen, list: orders.tickets.filter(isOpen) },
    {
      id: "historique",
      title: t.history,
      empty: t.noHistory,
      list: orders.tickets.filter((o) => !isOpen(o)),
    },
  ];

  return (
    <>
      <PageHeader title={m.nav.orders} description={t.manual} />
      <div className="space-y-10">
        {sections.map(({ id, title, empty, list }) => (
          <section key={id} aria-labelledby={id}>
            <h2 id={id} className="mb-3 text-lg font-semibold">
              {title}
              {list.length > 0 && ` (${list.length})`}
            </h2>
            {list.length > 0 ? (
              <ul className="grid gap-4 lg:grid-cols-2">
                {list.map((o) => (
                  <li key={o.id}>
                    <OrderCard
                      order={o}
                      match={matches.get(o.id)}
                      movements={portfolio.movements}
                      used={used}
                      syncedAt={portfolio.sync?.synced_at ?? null}
                      canSync={canSync}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="max-w-prose text-sm text-muted-foreground">{empty}</p>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
