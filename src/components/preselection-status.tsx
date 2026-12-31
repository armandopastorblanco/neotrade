import {
  useMutation,
  useQueryClient,
  useSuspenseQueries,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { StockSearch } from "@/components/analysis-search";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { isAdminQuery } from "@/lib/data";
import { splitSymbol } from "@/lib/finnhub-symbol";
import { formatDateTime } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import {
  preselectionQuery,
  referencesQuery,
  referenceRequestsQuery,
  toggleReference,
} from "@/lib/preselection-data";
import { addReference } from "@/lib/preselection.functions";
import { exchangeLabel } from "@/lib/scan/exchanges";
export function PreselectionStatus() {
  const { m } = useI18n();
  const t = m.preselection;
  const [{ data: rows }, { data: admin }] = useSuspenseQueries({
    queries: [preselectionQuery, isAdminQuery],
  });
  return (
    <section className="mb-8 space-y-4" aria-label={t.title}>
      <h2 className="text-lg font-semibold">{t.title}</h2>
      <p className="text-xs text-muted-foreground">{t.hint}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.market} className="rounded-xl border p-4">
            <h3 className="font-semibold">{r.market === "us" ? t.us : t.europe}</h3>
            <p className="mt-1 text-sm">
              {t.state[r.run?.state ?? r.history?.state ?? "pending"] ?? t.state["pending"]}
            </p>
            {r.market === "us" && (
              <p className="text-xs text-muted-foreground">
                {t.progress(r.history?.sessions ?? 0)}
              </p>
            )}
            {r.run ? (
              <>
                <p className="mt-2 text-xs text-muted-foreground">
                  {t.date(formatDateTime(r.run.finished_at))}
                </p>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  {[
                    [t.examined, r.run.examined],
                    [t.candidates, r.run.candidates],
                    [t.signals, r.signals],
                  ].map(([label, n]) => (
                    <div key={label}>
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="mt-1 text-base font-semibold">{n}</dd>
                    </div>
                  ))}
                </dl>
                {r.run.reduced > 0 && (
                  <p className="mt-2 text-xs text-primary">{t.reduced(r.run.reduced)}</p>
                )}
              </>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">{t.empty}</p>
            )}
            {(r.run?.reason ?? r.history?.reason) && (
              <p className="mt-2 text-xs text-loss">
                {t.reason[r.run?.reason ?? r.history?.reason ?? ""] ?? t.reason["unavailable"]}
              </p>
            )}
          </div>
        ))}
      </div>
      {admin && <ReferenceAdmin />}
    </section>
  );
}
function ReferenceAdmin() {
  const { m } = useI18n();
  const t = m.preselection;
  const [{ data: rows }, { data: requests }] = useSuspenseQueries({
    queries: [referencesQuery, referenceRequestsQuery],
  });
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<{
    symbol: string;
    exchange: string;
    name: string;
  } | null>(null);
  const client = useQueryClient();
  const run = useServerFn(addReference);
  const add = useMutation({
    mutationFn: () => (selected ? run({ data: selected }) : Promise.reject()),
    onSuccess: async (r) => {
      if (r.error) toast.error(getMessages().preselection.error);
      else {
        setName("");
        setSelected(null);
        await client.invalidateQueries({ queryKey: referencesQuery.queryKey });
      }
    },
    onError: () => toast.error(getMessages().preselection.error),
  });
  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => toggleReference(id, enabled),
    onSuccess: () => client.invalidateQueries({ queryKey: referencesQuery.queryKey }),
    onError: () => toast.error(getMessages().preselection.error),
  });
  const failed = requests.filter((r) => r.state === "rejected");
  return (
    <details className="rounded-xl border p-4">
      <summary className="cursor-pointer font-medium">
        {t.admin} · {rows.length}
      </summary>
      <p className="mt-3 text-xs text-muted-foreground">{t.referenceHint}</p>
      <p className="mt-2 text-xs">
        {t.referencePending} : {requests.filter((r) => r.state === "pending").length}
      </p>
      <div className="my-4 max-w-md space-y-3">
        <StockSearch
          value={name}
          onValueChange={setName}
          inputLabel={t.add}
          onSelect={(match) => {
            setName(match.name);
            const parsed = splitSymbol(match.symbol);
            setSelected(parsed ? { ...parsed, name: match.name } : null);
          }}
        />
        <Button disabled={!selected || add.isPending} onClick={() => add.mutate()}>
          {t.add}
        </Button>
      </div>
      <ul className="max-h-80 space-y-3 overflow-auto">
        {rows.map((r) => (
          <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
            <div>
              <p className="truncate text-sm">
                {r.name} · {r.symbol}
              </p>
              <p className="text-xs text-muted-foreground">{exchangeLabel(r.exchange)}</p>
            </div>
            <Switch
              checked={r.enabled}
              aria-label={r.name}
              disabled={toggle.isPending}
              onCheckedChange={(enabled) => toggle.mutate({ id: r.id, enabled })}
            />
          </li>
        ))}
      </ul>
      {failed.length > 0 && (
        <details className="mt-4">
          <summary>
            {t.rejected} · {failed.length}
          </summary>
          <ul className="mt-2 max-h-64 space-y-1 overflow-auto text-xs">
            {failed.map((r) => (
              <li key={r.id}>
                {r.name} — {t.reason[r.reason ?? ""] ?? t.error}
              </li>
            ))}
          </ul>
        </details>
      )}
    </details>
  );
}
