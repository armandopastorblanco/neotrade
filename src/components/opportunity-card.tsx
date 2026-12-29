import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Calculator, Check, EyeOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { DirectionTag } from "@/components/direction-tag";
import { PriceLadder } from "@/components/price-ladder";
import { Button } from "@/components/ui/button";
import { opportunitiesQuery, setOpportunityStatus, type Opportunity } from "@/lib/data";
import { formatDate, formatNumber } from "@/lib/format";
import { ASSET_TYPES, labelOf, riskReward, type OpportunityStatus } from "@/lib/trading";
import { cn } from "@/lib/utils";

const STATUS: Record<OpportunityStatus, { label: string; className: string }> = {
  nouvelle: { label: "Nouvelle", className: "bg-primary text-primary-foreground" },
  suivie: { label: "Suivie", className: "border border-gain text-gain" },
  ignoree: { label: "Ignorée", className: "border border-input text-muted-foreground" },
};

export function StatusTag({ status }: { status: OpportunityStatus }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-md px-2 py-1 text-xs font-semibold",
        STATUS[status].className,
      )}
    >
      {STATUS[status].label}
    </span>
  );
}

export function OpportunityCard({ opportunity: o }: { opportunity: Opportunity }) {
  const queryClient = useQueryClient();
  const { mutate, isPending } = useMutation({
    mutationFn: (status: OpportunityStatus) => setOpportunityStatus({ id: o.id, status }),
    onSuccess: (_, status) => {
      queryClient.setQueryData(opportunitiesQuery.queryKey, (list) =>
        list?.map((item) => (item.id === o.id ? { ...item, status } : item)),
      );
    },
    onError: () => toast.error("Le statut n'a pas été enregistré. Réessayez."),
  });
  const ignored = o.status === "ignoree";

  return (
    <article
      aria-label={`${o.symbol}, ${o.name}`}
      className="flex flex-col rounded-xl border bg-card p-4 md:p-5"
    >
      <div className={cn("flex flex-1 flex-col transition-opacity", ignored && "opacity-55")}>
        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-lg leading-tight font-bold">{o.symbol}</h2>
            <p className="truncate text-sm text-muted-foreground">
              {o.name}, {labelOf(ASSET_TYPES, o.asset_type)}
            </p>
          </div>
          <div className="flex gap-1.5">
            <DirectionTag direction={o.direction} />
            <StatusTag status={o.status} />
          </div>
        </header>

        <p className="mt-3 mb-5 text-sm leading-relaxed text-pretty">{o.thesis}</p>

        <div className="mt-auto">
          <PriceLadder levels={o} />
          <dl className="mt-4 grid grid-cols-3 gap-2 border-t pt-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Gain/risque</dt>
              <dd className="font-mono font-semibold tabular-nums">
                {formatNumber(riskReward(o), 1)}
              </dd>
            </div>
            <div className="text-center">
              <dt className="text-xs text-muted-foreground">Horizon</dt>
              <dd className="font-medium">{o.horizon}</dd>
            </div>
            <div className="text-right">
              <dt className="text-xs text-muted-foreground">Publiée</dt>
              <dd className="font-medium">{formatDate(o.published_on)}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="mt-4 flex gap-2">
        {o.status === "nouvelle" ? (
          <>
            <Button className="flex-1" disabled={isPending} onClick={() => mutate("suivie")}>
              <Check /> Suivre
            </Button>
            <Button
              variant="outline"
              className="flex-1"
              disabled={isPending}
              onClick={() => mutate("ignoree")}
            >
              <EyeOff /> Ignorer
            </Button>
          </>
        ) : (
          <Button
            variant="outline"
            className="flex-1"
            disabled={isPending}
            onClick={() => mutate("nouvelle")}
          >
            <RotateCcw /> {ignored ? "Ne plus ignorer" : "Ne plus suivre"}
          </Button>
        )}
        <Button asChild variant="outline" size="icon">
          <Link
            to="/calculateur"
            search={{
              actif: o.symbol,
              type: o.asset_type,
              entree: o.entry_price,
              stop: o.stop_price,
            }}
            aria-label={`Calculer la taille de position pour ${o.symbol}`}
            title="Calculer la taille de position"
          >
            <Calculator />
          </Link>
        </Button>
      </div>
    </article>
  );
}
