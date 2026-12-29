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
import { getMessages, useI18n, type Lang, type Messages } from "@/lib/i18n";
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

function validate(
  form: FormState,
  lang: Lang,
  m: Messages["trade"],
): { errors: Errors; values: TradeInput | null } {
  const errors: Errors = {};
  const symbol = form.symbol.trim().toUpperCase();
  const reason = form.reason.trim();
  const entry = parseDecimal(form.entry, lang);
  const size = parseDecimal(form.size, lang);
  const stop = form.stop.trim() ? parseDecimal(form.stop, lang) : null;
  const exit = form.exit.trim() ? parseDecimal(form.exit, lang) : null;

  if (!symbol) errors.symbol = m.needAsset;
  if (!entry) errors.entry = m.needEntry;
  if (!size) errors.size = m.needSize;
  if (form.stop.trim() && !stop) errors.stop = m.badPrice;
  if (form.exit.trim() && exit === null) errors.exit = m.badPrice;
  if (!form.openedOn) errors.openedOn = m.needOpenedOn;
  if (exit !== null && !form.closedOn) errors.closedOn = m.needClosedOn;
  else if (exit !== null && form.closedOn < form.openedOn) errors.closedOn = m.closedBeforeOpened;
  if (!reason) errors.reason = m.needReason;
  if (!form.emotion) errors.emotion = m.needEmotion;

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
  const { m } = useI18n();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{trade ? m.trade.editTitle(trade.symbol) : m.journal.newTrade}</DialogTitle>
          <DialogDescription>{m.trade.help}</DialogDescription>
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
  const { m, lang } = useI18n();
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
      toast.success(trade ? m.trade.edited : m.trade.saved);
      onDone();
    },
    onError: () => toast.error(getMessages().trade.failed),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const result = validate(form, lang, m.trade);
    setErrors(result.errors);
    if (result.values) save.mutate({ id: trade?.id ?? null, values: result.values });
  }

  const entry = parseDecimal(form.entry, lang);
  const exit = parseDecimal(form.exit, lang);
  const size = parseDecimal(form.size, lang);
  const pnl =
    entry && size && exit !== null
      ? tradePnl({ direction: form.direction, entry_price: entry, exit_price: exit, size })
      : null;

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <TextField
        label={m.trade.asset}
        placeholder="AI, CW8, BTC…"
        maxLength={20}
        autoCapitalize="characters"
        autoComplete="off"
        value={form.symbol}
        onChange={set("symbol")}
        error={errors.symbol}
      />
      <Choice
        label={m.trade.direction}
        options={DIRECTIONS}
        labels={m.direction}
        value={form.direction}
        onChange={set("direction")}
      />
      <div className="grid grid-cols-2 gap-4">
        <NumberField
          label={m.trade.entryPrice}
          value={form.entry}
          onChange={set("entry")}
          error={errors.entry}
        />
        <NumberField
          label={m.trade.size}
          value={form.size}
          onChange={set("size")}
          error={errors.size}
        />
        <NumberField
          label={m.trade.stop}
          value={form.stop}
          onChange={set("stop")}
          error={errors.stop}
        />
        <NumberField
          label={m.trade.exitPrice}
          value={form.exit}
          onChange={set("exit")}
          error={errors.exit}
        />
        <TextField
          label={m.trade.openedOn}
          type="date"
          className="col-span-2 sm:col-span-1"
          value={form.openedOn}
          onChange={set("openedOn")}
          error={errors.openedOn}
        />
        {form.exit.trim() && (
          <TextField
            label={m.trade.closedOn}
            type="date"
            className="col-span-2 sm:col-span-1"
            value={form.closedOn}
            onChange={set("closedOn")}
            error={errors.closedOn}
          />
        )}
      </div>
      {pnl !== null && (
        <p className="text-sm">
          {m.trade.result}{" "}
          <span className={`font-semibold tabular-nums ${pnl < 0 ? "text-loss" : "text-gain"}`}>
            {formatMoney(pnl, currency, true)}
          </span>
        </p>
      )}
      <div className="space-y-2">
        <Label htmlFor={reasonId}>{m.trade.reason}</Label>
        <Textarea
          id={reasonId}
          rows={3}
          maxLength={1000}
          placeholder={m.trade.reasonPlaceholder}
          value={form.reason}
          onChange={(e) => set("reason")(e.target.value)}
          aria-invalid={errors.reason ? true : undefined}
        />
        {errors.reason && <FieldError>{errors.reason}</FieldError>}
      </div>
      <Choice
        label={m.trade.emotion}
        options={EMOTIONS}
        labels={m.emotion}
        value={form.emotion}
        onChange={set("emotion")}
        error={errors.emotion}
        wrap
      />
      <Button type="submit" className="w-full" disabled={save.isPending}>
        {save.isPending ? m.common.saving : m.trade.submit}
      </Button>
    </form>
  );
}
