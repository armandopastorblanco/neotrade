import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Choice, FieldError, NumberField, TextField } from "@/components/fields";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveTrade, tradesQuery, type Trade, type TradeInput } from "@/lib/data";
import { formatMoney, toInput, todayISO } from "@/lib/format";
import {
  DIRECTIONS,
  EMOTIONS,
  parseDecimal,
  tradePnl,
  type Direction,
  type Emotion,
} from "@/lib/trading";

interface FormState {
  symbol: string;
  direction: Direction;
  entry: string;
  stop: string;
  exit: string;
  size: string;
  openedOn: string;
  closedOn: string;
  reason: string;
  emotion: Emotion | null;
}
type Errors = Partial<Record<keyof FormState, string>>;

function initialState(trade: Trade | null): FormState {
  return {
    symbol: trade?.symbol ?? "",
    direction: trade?.direction ?? "achat",
    entry: toInput(trade?.entry_price),
    stop: toInput(trade?.stop_price),
    exit: toInput(trade?.exit_price),
    size: toInput(trade?.size),
    openedOn: trade?.opened_on ?? todayISO(),
    closedOn: trade?.closed_on ?? todayISO(),
    reason: trade?.reason ?? "",
    emotion: trade?.emotion ?? null,
  };
}

function validate(form: FormState): { errors: Errors; values: TradeInput | null } {
  const errors: Errors = {};
  const symbol = form.symbol.trim().toUpperCase();
  const reason = form.reason.trim();
  const entry = parseDecimal(form.entry);
  const size = parseDecimal(form.size);
  const stop = form.stop.trim() ? parseDecimal(form.stop) : null;
  const exit = form.exit.trim() ? parseDecimal(form.exit) : null;

  if (!symbol) errors.symbol = "Indiquez l'actif.";
  if (!entry) errors.entry = "Indiquez un prix supérieur à 0.";
  if (!size) errors.size = "Indiquez une taille supérieure à 0.";
  if (form.stop.trim() && !stop) errors.stop = "Ce prix n'est pas valide.";
  if (form.exit.trim() && exit === null) errors.exit = "Ce prix n'est pas valide.";
  if (!form.openedOn) errors.openedOn = "Indiquez la date d'ouverture.";
  if (exit !== null && !form.closedOn) errors.closedOn = "Indiquez la date de clôture.";
  else if (exit !== null && form.closedOn < form.openedOn)
    errors.closedOn = "La clôture précède l'ouverture.";
  if (!reason) errors.reason = "Notez pourquoi vous avez pris ce trade.";
  if (!form.emotion) errors.emotion = "Choisissez l'émotion dominante.";

  if (Object.keys(errors).length > 0 || !entry || !size || !form.emotion)
    return { errors, values: null };
  return {
    errors,
    values: {
      symbol,
      direction: form.direction,
      entry_price: entry,
      stop_price: stop,
      exit_price: exit,
      size,
      opened_on: form.openedOn,
      closed_on: exit === null ? null : form.closedOn,
      reason,
      emotion: form.emotion,
    },
  };
}

export function TradeDialog({
  trade,
  currency,
  onClose,
}: {
  trade: Trade | null;
  currency: string;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{trade ? `Modifier ${trade.symbol}` : "Nouveau trade"}</DialogTitle>
          <DialogDescription>
            Laissez la sortie vide tant que la position est ouverte.
          </DialogDescription>
        </DialogHeader>
        <TradeForm trade={trade} currency={currency} onDone={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function TradeForm({
  trade,
  currency,
  onDone,
}: {
  trade: Trade | null;
  currency: string;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const reasonId = useId();
  const [form, setForm] = useState(() => initialState(trade));
  const [errors, setErrors] = useState<Errors>({});
  const set =
    <K extends keyof FormState>(key: K) =>
    (value: FormState[K]) => {
      setForm((f) => ({ ...f, [key]: value }));
      setErrors(({ [key]: _, ...rest }) => rest as Errors);
    };

  const save = useMutation({
    mutationFn: saveTrade,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: tradesQuery.queryKey });
      toast.success(trade ? "Trade modifié" : "Trade enregistré");
      onDone();
    },
    onError: () => toast.error("Le trade n'a pas été enregistré. Réessayez."),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = validate(form);
    setErrors(result.errors);
    if (result.values) save.mutate({ id: trade?.id ?? null, values: result.values });
  }

  const entry = parseDecimal(form.entry);
  const exit = parseDecimal(form.exit);
  const size = parseDecimal(form.size);
  const pnl =
    entry && size && exit !== null
      ? tradePnl({ direction: form.direction, entry_price: entry, exit_price: exit, size })
      : null;

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <TextField
        label="Actif"
        placeholder="AI, CW8, BTC…"
        maxLength={20}
        autoCapitalize="characters"
        autoComplete="off"
        value={form.symbol}
        onChange={set("symbol")}
        error={errors.symbol}
      />
      <Choice
        label="Sens"
        options={DIRECTIONS}
        value={form.direction}
        onChange={set("direction")}
      />
      <div className="grid grid-cols-2 gap-4">
        <NumberField
          label="Prix d'entrée"
          value={form.entry}
          onChange={set("entry")}
          error={errors.entry}
        />
        <NumberField label="Taille" value={form.size} onChange={set("size")} error={errors.size} />
        <NumberField
          label="Stop (facultatif)"
          value={form.stop}
          onChange={set("stop")}
          error={errors.stop}
        />
        <NumberField
          label="Prix de sortie"
          value={form.exit}
          onChange={set("exit")}
          error={errors.exit}
        />
        <TextField
          label="Ouvert le"
          type="date"
          value={form.openedOn}
          onChange={set("openedOn")}
          error={errors.openedOn}
        />
        {form.exit.trim() && (
          <TextField
            label="Clôturé le"
            type="date"
            value={form.closedOn}
            onChange={set("closedOn")}
            error={errors.closedOn}
          />
        )}
      </div>
      {pnl !== null && (
        <p className="text-sm">
          Résultat{" "}
          <span
            className={`font-mono font-semibold tabular-nums ${pnl < 0 ? "text-loss" : "text-gain"}`}
          >
            {formatMoney(pnl, currency, true)}
          </span>
        </p>
      )}
      <div className="space-y-2">
        <Label htmlFor={reasonId}>Raison</Label>
        <Textarea
          id={reasonId}
          rows={3}
          maxLength={1000}
          placeholder="Ce qui vous a décidé à entrer"
          value={form.reason}
          onChange={(e) => set("reason")(e.target.value)}
          aria-invalid={errors.reason ? true : undefined}
        />
        {errors.reason && <FieldError>{errors.reason}</FieldError>}
      </div>
      <Choice
        label="Émotion"
        options={EMOTIONS}
        value={form.emotion}
        onChange={set("emotion")}
        error={errors.emotion}
        wrap
      />
      <Button type="submit" className="w-full" disabled={save.isPending}>
        {save.isPending ? "Enregistrement…" : "Enregistrer le trade"}
      </Button>
    </form>
  );
}
