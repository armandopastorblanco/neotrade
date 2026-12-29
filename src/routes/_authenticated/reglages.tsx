import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { NumberField } from "@/components/fields";
import { GridForm } from "@/components/grid-form";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
import { RulesForm } from "@/components/rules-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import {
  gridQuery,
  isAdminQuery,
  saveSettings,
  scanSettingsQuery,
  settingsQuery,
} from "@/lib/data";
import { useNumberText } from "@/hooks/use-number-text";
import { getMessages, useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { CURRENCIES, parseDecimal } from "@/lib/trading";

export const Route = createFileRoute("/_authenticated/reglages")({
  head: () => pageMeta("settings"),
  loader: ({ context: { queryClient } }) =>
    Promise.all([
      queryClient.ensureQueryData(settingsQuery),
      queryClient.ensureQueryData(isAdminQuery),
      queryClient.ensureQueryData(scanSettingsQuery),
      queryClient.ensureQueryData(gridQuery),
    ]),
  component: SettingsPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

function SettingsPage() {
  const { m, lang } = useI18n();
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const { data: isAdmin } = useSuspenseQuery(isAdminQuery);
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [capital, setCapital] = useNumberText(settings.capital || null);
  const [risk, setRisk] = useNumberText(settings.risk_percent);
  const [currency, setCurrency] = useState(settings.currency);
  const [errors, setErrors] = useState({ capital: false, risk: false });

  const save = useMutation({
    mutationFn: saveSettings,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: settingsQuery.queryKey });
      toast.success(getMessages().settings.saved);
    },
    onError: () => toast.error(getMessages().settings.failed),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const capitalValue = parseDecimal(capital, lang);
    const riskValue = parseDecimal(risk, lang);
    const riskOk = riskValue !== null && riskValue > 0 && riskValue <= 100;
    setErrors({ capital: !capitalValue, risk: !riskOk });
    if (capitalValue && riskOk)
      save.mutate({ capital: capitalValue, risk_percent: riskValue, currency });
  }

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="max-w-xl">
      <PageHeader title={m.nav.settings} />
      <form onSubmit={submit} noValidate className="space-y-5">
        <NumberField
          label={m.settings.capital}
          suffix={currency}
          value={capital}
          onChange={setCapital}
          error={errors.capital ? m.settings.capitalError : undefined}
          hint={m.settings.capitalHint}
        />
        <div className="space-y-2">
          <Label htmlFor="devise">{m.settings.currency}</Label>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger id="devise">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {m.settings.currencies[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <NumberField
          label={m.settings.risk}
          suffix="%"
          value={risk}
          onChange={setRisk}
          error={errors.risk ? m.settings.riskError : undefined}
          hint={m.settings.riskHint}
        />
        <Button type="submit" className="w-full md:w-auto" disabled={save.isPending}>
          {save.isPending ? m.common.saving : m.common.save}
        </Button>
      </form>

      {isAdmin && (
        <section className="mt-10 border-t pt-6">
          <h2 className="text-lg font-semibold">{m.rules.title}</h2>
          <p className="mt-1 mb-5 text-sm text-muted-foreground">{m.rules.intro}</p>
          <RulesForm />
        </section>
      )}

      <section className="mt-10 border-t pt-6">
        <h2 className="text-lg font-semibold">{m.fundamentals.grid.title}</h2>
        <p className="mt-1 mb-5 text-sm text-muted-foreground">{m.fundamentals.grid.intro}</p>
        <GridForm />
      </section>

      <section className="mt-10 border-t pt-6">
        <h2 className="text-lg font-semibold">{m.settings.account}</h2>
        <p className="mt-1 text-sm break-all text-muted-foreground">{user.email}</p>
        <Button variant="outline" className="mt-4" onClick={() => void signOut()}>
          <LogOut /> {m.settings.signOut}
        </Button>
      </section>
    </div>
  );
}
