import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, ShieldPlus, Target } from "lucide-react";
import { useState, type FormEvent, type ReactElement } from "react";
import { toast } from "sonner";

import { NumberSetting } from "@/components/number-setting";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { chartKey, positionLevelsQuery, savePositionLevel } from "@/lib/data";
import { formatPrice } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import type { ValuedPosition } from "@/lib/portfolio/compute";

/** The stop or the target the owner types on a held stock. */
export function PositionLevel({
  kind,
  position: p,
  name,
  value,
  fromOpportunity = false,
  suggested = null,
  trigger,
}: {
  kind: "stop" | "target";
  position: ValuedPosition;
  name: string;
  value: number | null;
  /** Taken from the followed opportunity until the owner types another one. */
  fromOpportunity?: boolean;
  /** A computed value offered by the technical analysis, never saved automatically. */
  suggested?: number | null;
  trigger?: ReactElement;
}) {
  const { m } = useI18n();
  const t = m.portfolio.levels[kind];
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState(Number.NaN);
  const [error, setError] = useState<string>();

  const save = useMutation({
    mutationFn: savePositionLevel,
    onSuccess: async (_, { price: saved }) => {
      queryClient.removeQueries({ queryKey: chartKey });
      await queryClient.invalidateQueries({ queryKey: positionLevelsQuery.queryKey });
      const texts = getMessages().portfolio.levels[kind];
      toast.success(saved === null ? texts.removed : texts.saved);
      setOpen(false);
    },
    onError: () => toast.error(getMessages().portfolio.levels[kind].failed),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const now = p.price;
    const isWrongSide = now !== null && (kind === "stop" ? price >= now : price <= now);
    const problem = !(price > 0)
      ? m.common.positiveNumber
      : isWrongSide
        ? t.wrongSide(formatPrice(now, p.currency))
        : undefined;
    setError(problem);
    if (!problem) save.mutate({ kind, position: p, price });
  }

  const Icon = kind === "target" ? Target : value === null ? ShieldPlus : ShieldCheck;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setPrice(suggested ?? value ?? Number.NaN);
        setError(undefined);
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button type="button" variant="outline" size="sm">
            <Icon />
            {value === null ? t.add : t.current(formatPrice(value, p.currency))}
            <span className="sr-only">, {name}</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="leading-tight">{t.label(name)}</DialogTitle>
          <DialogDescription>
            {fromOpportunity ? m.portfolio.levels.fromOpportunity : t.text}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-5">
          <NumberSetting
            label={t.price}
            suffix={p.currency}
            initial={suggested ?? value}
            onValue={setPrice}
            error={error}
          />
          <div className="flex flex-col gap-2">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? m.common.saving : m.common.save}
            </Button>
            {value !== null && (
              <Button
                type="button"
                variant="outline"
                disabled={save.isPending}
                onClick={() => save.mutate({ kind, position: p, price: null })}
              >
                {t.remove}
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
