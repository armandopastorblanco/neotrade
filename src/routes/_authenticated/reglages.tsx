import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { NumberField } from "@/components/fields";
import { PageHeader } from "@/components/page-header";
import { RouteError, RouteNotFound, RoutePending } from "@/components/route-states";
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
import { saveSettings, settingsQuery } from "@/lib/data";
import { toInput } from "@/lib/format";
import { pageMeta } from "@/lib/page-meta";
import { parseDecimal } from "@/lib/trading";

export const Route = createFileRoute("/_authenticated/reglages")({
  head: () => pageMeta("Réglages", "Capital de départ, devise et risque par trade."),
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQuery),
  component: SettingsPage,
  pendingComponent: RoutePending,
  errorComponent: RouteError,
  notFoundComponent: RouteNotFound,
});

const CURRENCIES = [
  { value: "EUR", label: "Euro (€)" },
  { value: "USD", label: "Dollar américain ($)" },
  { value: "CHF", label: "Franc suisse (CHF)" },
  { value: "GBP", label: "Livre sterling (£)" },
];

function SettingsPage() {
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const { user } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [capital, setCapital] = useState(settings.capital > 0 ? toInput(settings.capital) : "");
  const [risk, setRisk] = useState(toInput(settings.risk_percent));
  const [currency, setCurrency] = useState(settings.currency);
  const [errors, setErrors] = useState<{ capital?: string; risk?: string }>({});

  const save = useMutation({
    mutationFn: saveSettings,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: settingsQuery.queryKey });
      toast.success("Réglages enregistrés");
    },
    onError: () => toast.error("Les réglages n'ont pas été enregistrés. Réessayez."),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const capitalValue = parseDecimal(capital);
    const riskValue = parseDecimal(risk);
    const riskOk = riskValue !== null && riskValue > 0 && riskValue <= 100;
    setErrors({
      ...(capitalValue ? {} : { capital: "Indiquez un montant supérieur à 0." }),
      ...(riskOk ? {} : { risk: "Indiquez un pourcentage entre 0 et 100." }),
    });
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
      <PageHeader title="Réglages" />
      <form onSubmit={submit} noValidate className="space-y-5">
        <NumberField
          label="Capital de départ"
          suffix={currency}
          value={capital}
          onChange={setCapital}
          error={errors.capital}
          hint="Le montant avant votre premier trade noté dans le journal."
        />
        <div className="space-y-2">
          <Label htmlFor="devise">Devise</Label>
          <Select value={currency} onValueChange={setCurrency}>
            <SelectTrigger id="devise">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <NumberField
          label="Risque maximal par trade"
          suffix="%"
          value={risk}
          onChange={setRisk}
          error={errors.risk}
          hint="Sert au calculateur et aux alertes de risque."
        />
        <Button type="submit" className="w-full md:w-auto" disabled={save.isPending}>
          {save.isPending ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </form>

      <section className="mt-10 border-t pt-6">
        <h2 className="font-semibold">Compte</h2>
        <p className="mt-1 text-sm break-all text-muted-foreground">{user.email}</p>
        <Button variant="outline" className="mt-4" onClick={() => void signOut()}>
          <LogOut /> Se déconnecter
        </Button>
      </section>
    </div>
  );
}
