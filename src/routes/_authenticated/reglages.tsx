import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { ControlCenter } from "@/components/settings/control-center";
import { TemplateSetting } from "@/components/settings/template-setting";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  appSettingsQuery,
  holdingsQuery,
  isAdminQuery,
  settingsQuery,
  universeQuery,
} from "@/lib/data";
import { useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";

export const Route = createFileRoute("/_authenticated/reglages")({
  head: () => pageMeta("settings"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(settingsQuery),
      queryClient.ensureQueryData(isAdminQuery),
      queryClient.ensureQueryData(universeQuery),
      queryClient.ensureQueryData(holdingsQuery),
      queryClient.ensureQueryData(appSettingsQuery),
    ]),
  component: SettingsPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function SettingsPage() {
  const { m } = useI18n();
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const { data: isAdmin } = useSuspenseQuery(isAdminQuery);
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="max-w-2xl">
      <PageHeader
        title={m.nav.settings}
        description={m.control.intro}
        action={
          <span className="rounded-md bg-secondary px-2 py-1 text-xs font-medium text-muted-foreground">
            {m.control.version(settings.version)}
          </span>
        }
      />
      <ControlCenter />
      {isAdmin && <TemplateSetting />}
      <section className="mt-10">
        <h2 className="text-lg font-semibold">{m.settings.account}</h2>
        <p className="mt-1 text-sm break-all text-muted-foreground">{user.email}</p>
        <Button variant="outline" className="mt-4" onClick={() => void signOut()}>
          <LogOut /> {m.settings.signOut}
        </Button>
      </section>
    </div>
  );
}
