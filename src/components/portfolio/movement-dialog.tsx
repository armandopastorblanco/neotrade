import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { TriangleAlert } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FieldError, NumberField, TextField } from "@/components/fields";
import { TitlePicker, type PickedTitle } from "@/components/portfolio/title-picker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useNumberText } from "@/hooks/use-number-text";
import {
  dayRateQuery,
  holdingsQuery,
  portfolioQuery,
  refreshPortfolio,
  salesQuery,
  type PortfolioMovement,
} from "@/lib/data";
import { formatMoney, formatNumber, parisNow, toInput } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import { saveMovement } from "@/lib/portfolio-import.functions";
import { titleKey } from "@/lib/portfolio/compute";
import { manualRow, type ManualMovement } from "@/lib/portfolio/manual";
import { movementWarnings, type MovementWarning } from "@/lib/portfolio/match";
import { amountOf, isTrade, MODEL_KINDS, needsTitle, type ModelKind } from "@/lib/portfolio/model";
import { checkSalesNow } from "@/lib/sales.functions";
import { parseDecimal } from "@/lib/trading";

const CODE = /^[A-Z0-9][A-Z0-9 .:_-]{0,29}$/;

/** What the page that opens the form already knows. */
export interface MovementStart {
  /** A typed movement to change. */
  movement?: PortfolioMovement;
  /** An order placed at the broker: its stock and side cannot change. */
  ticketId?: string;
  kind?: ModelKind;
  title?: PickedTitle;
  quantity?: number;
  price?: number;
  currency?: "EUR" | "USD";
}

export function MovementDialog({
  open,
  onClose,
  start = {},
}: {
  open: boolean;
  onClose: () => void;
  start?: MovementStart;
}) {
  const { m } = useI18n();
  const t = m.movement;
  const { data } = useQuery({ ...portfolioQuery, enabled: open });
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-xl gap-5" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="leading-tight">
            {start.ticketId ? t.execute : start.movement ? t.edit : t.add}
          </DialogTitle>
          <DialogDescription>{start.ticketId ? t.executeText : t.text}</DialogDescription>
        </DialogHeader>
        {open &&
          (data ? (
            <MovementForm start={start} portfolio={data} onDone={onClose} />
          ) : (
            <Skeleton className="h-80" aria-label={m.common.loading} />
          ))}
      </DialogContent>
    </Dialog>
  );
}

/** After a movement, the sell signals are checked again while the page already shows the rest. */
export function useSalesCheck() {
  const queryClient = useQueryClient();
  const check = useServerFn(checkSalesNow);
  return () =>
    void check()
      .then(() =>
        Promise.all(
          [salesQuery.queryKey, holdingsQuery.queryKey].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        ),
      )
      .catch((error: unknown) => console.error("The sell signals were not checked", error));
}

function MovementForm({
  start: { movement, ticketId, ...start },
  portfolio: { mappings, movements },
  onDone,
}: {
  start: MovementStart;
  portfolio: Awaited<ReturnType<NonNullable<typeof portfolioQuery.queryFn>>>;
  onDone: () => void;
}) {
  const { m, lang } = useI18n();
  const t = m.movement;
  const ids = useId();
  const queryClient = useQueryClient();
  const send = useServerFn(saveMovement);
  const checkSales = useSalesCheck();
  const today = parisNow().day;

  const known = movement?.ticker
    ? mappings.find((row) => row.ticker === movement.ticker && row.currency === movement.currency)
    : undefined;
  const [day, setDay] = useState(movement?.occurred_at?.slice(0, 10) ?? today);
  const [kind, setKind] = useState<ModelKind>(
    (movement?.kind as ModelKind | undefined) ?? start.kind ?? "achat",
  );
  const [currency, setCurrency] = useState<"EUR" | "USD">(
    movement ? (movement.currency === "USD" ? "USD" : "EUR") : (start.currency ?? "EUR"),
  );
  const [title, setTitle] = useState<PickedTitle | null>(
    movement?.ticker
      ? {
          ticker: movement.ticker,
          currency: movement.currency ?? "EUR",
          name: known?.name ?? known?.imported_name ?? null,
          symbol: known?.symbol ?? null,
        }
      : (start.title ?? null),
  );
  const [code, setCode] = useState("");
  const [quantityText, setQuantity] = useNumberText(movement?.quantity ?? start.quantity ?? null);
  const [priceText, setPrice] = useNumberText(movement?.price ?? start.price ?? null);
  const [feesText, setFees] = useNumberText(movement?.fees ?? null);
  const [amountText, setAmount] = useNumberText(
    movement?.amount == null
      ? null
      : movement.kind === "dividende"
        ? movement.amount
        : Math.abs(movement.amount),
  );
  const [isAmountTyped, setIsAmountTyped] = useState(movement !== undefined);
  const [rateText, setRate] = useNumberText(
    movement?.fx_rate && movement.currency === "USD"
      ? Number((1 / movement.fx_rate).toFixed(6))
      : null,
  );
  const [isRateTyped, setIsRateTyped] = useState(
    movement?.currency === "USD" && movement.fx_rate !== null,
  );
  const [note, setNote] = useState(movement?.note ?? "");
  const [checked, setChecked] = useState(false);

  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(day);
  const { data: official } = useQuery({
    ...dayRateQuery("EUR", "USD", day),
    enabled: currency === "USD" && isDay && day <= today,
  });

  /** Null when empty, NaN when it is not a number. */
  const read = (text: string) => (text.trim() ? (parseDecimal(text, lang) ?? Number.NaN) : null);
  const withTitle = needsTitle(kind);
  const trades = isTrade(kind);
  const withQuantity = trades || kind === "division";
  const quantity = withQuantity ? read(quantityText) : null;
  const price = trades ? read(priceText) : null;
  const fees = kind === "frais" || kind === "division" ? null : read(feesText);
  const expected = amountOf(kind, quantity || null, price || null, fees);
  const computed = expected === null || Number.isNaN(expected) ? null : Number(expected.toFixed(2));
  const shownAmount = isAmountTyped || !trades ? amountText : toInput(computed);
  const amount = kind === "division" ? 0 : read(shownAmount);
  const dayRate = official ? toInput(Number((1 / official).toFixed(6))) : "";
  const shownRate = isRateTyped ? rateText : dayRate;
  const toEur = currency === "USD" ? read(shownRate) : null;

  const isPositive = (value: number | null): value is number => value !== null && value > 0;
  const need = (value: number | null, text: string) =>
    !isPositive(value) && (checked || text.trim() !== "") ? m.common.positiveNumber : undefined;
  const ticker = title?.isNew ? code.trim().toUpperCase() : (title?.ticker ?? null);
  const errors = {
    day: !isDay ? t.errors.date : day > today ? t.errors.future : undefined,
    title: withTitle && !title && checked ? t.errors.title : undefined,
    code: title?.isNew && !CODE.test(ticker ?? "") && checked ? t.errors.code : undefined,
    quantity: withQuantity ? need(quantity, quantityText) : undefined,
    price: trades && priceText.trim() ? need(price, priceText) : undefined,
    fees: fees !== null && !(fees >= 0) ? m.common.positiveNumber : undefined,
    amount:
      kind === "division"
        ? undefined
        : kind === "dividende"
          ? amount === null || Number.isNaN(amount)
            ? checked || shownAmount.trim()
              ? m.common.positiveNumber
              : undefined
            : undefined
          : need(amount, shownAmount),
    rate: toEur !== null && !isPositive(toEur) ? m.common.positiveNumber : undefined,
  };
  const isValid =
    !errors.day &&
    (!withTitle || (title !== null && CODE.test(ticker ?? ""))) &&
    (!withQuantity || isPositive(quantity)) &&
    !errors.price &&
    !errors.fees &&
    amount !== null &&
    !Number.isNaN(amount) &&
    (kind === "dividende" || kind === "division" || amount > 0) &&
    !errors.rate;

  const input: ManualMovement | null = isValid
    ? {
        id: movement?.id ?? null,
        ticketId: ticketId ?? null,
        day,
        kind,
        ticker: withTitle ? ticker : null,
        symbol: withTitle && title?.isNew ? title.symbol : null,
        quantity,
        price: isPositive(price) ? price : null,
        amount,
        currency,
        fees,
        toEur,
        note: note.trim(),
      }
    : null;
  const symbols = new Map(mappings.map((row) => [titleKey(row), row.symbol]));
  const warnings = input
    ? movementWarnings(
        manualRow(input),
        movements.filter((other) => other.id !== movement?.id),
        expected,
        (of) =>
          symbols.get(titleKey(of)) ?? (of.ticker === ticker ? (title?.symbol ?? null) : null),
      )
    : [];

  const save = useMutation({
    mutationFn: (data: ManualMovement) => send({ data }),
    onSuccess: async ({ error }) => {
      if (error) return;
      await refreshPortfolio(queryClient);
      const texts = getMessages().movement;
      toast.success(ticketId ? texts.executed : texts.saved);
      checkSales();
      onDone();
    },
  });
  const failure = save.isError ? t.failed : save.data?.error ? t.failures[save.data.error] : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (input) save.mutate(input);
  }
  function pick(next: PickedTitle) {
    setTitle(next);
    setCode(next.ticker);
    setCurrency(next.currency === "USD" ? "USD" : "EUR");
    save.reset();
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t.date}
          type="date"
          value={day}
          max={today}
          onChange={setDay}
          error={errors.day}
        />
        <PickOne
          id={`${ids}-kind`}
          label={t.type}
          value={kind}
          disabled={ticketId !== undefined}
          options={MODEL_KINDS.map((k) => ({ value: k, label: t.kinds[k] }))}
          onChange={(next) => {
            setKind(next as ModelKind);
            if (!movement) setIsAmountTyped(false);
          }}
        />
      </div>

      <PickOne
        id={`${ids}-currency`}
        label={t.currency}
        value={currency}
        disabled={withTitle && title !== null}
        options={["EUR", "USD"].map((c) => ({ value: c, label: c }))}
        onChange={(next) => setCurrency(next === "USD" ? "USD" : "EUR")}
      />

      {withTitle && (
        <div className="space-y-2">
          <Label htmlFor={`${ids}-title`}>{t.title}</Label>
          {title ? (
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border border-input px-3 py-2">
              <span className="min-w-0 text-sm">
                <span className="block truncate font-semibold">{title.name ?? title.ticker}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {title.isNew ? title.symbol : title.ticker}, {title.currency}
                </span>
              </span>
              {!ticketId && (
                <Button type="button" size="sm" variant="ghost" onClick={() => setTitle(null)}>
                  {t.changeTitle}
                </Button>
              )}
            </div>
          ) : (
            <TitlePicker
              id={`${ids}-title`}
              mappings={mappings}
              currency={currency}
              invalid={errors.title !== undefined}
              onPick={pick}
            />
          )}
          {errors.title && <FieldError>{errors.title}</FieldError>}
        </div>
      )}
      {withTitle && title?.isNew && (
        <TextField
          label={t.code}
          value={code}
          onChange={setCode}
          maxLength={30}
          autoComplete="off"
          autoCapitalize="characters"
          hint={t.codeHint}
          error={errors.code}
        />
      )}

      {withQuantity && (
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            label={kind === "division" ? t.addedQuantity : t.quantity}
            value={quantityText}
            onChange={setQuantity}
            error={errors.quantity}
          />
          {trades && (
            <NumberField
              label={t.price}
              value={priceText}
              onChange={setPrice}
              suffix={currency}
              error={errors.price}
            />
          )}
        </div>
      )}
      {kind !== "division" && (
        <div className="grid items-start gap-4 sm:grid-cols-2">
          {kind !== "frais" && (
            <NumberField
              label={t.fees}
              value={feesText}
              onChange={setFees}
              suffix={currency}
              placeholder={t.optional}
              error={errors.fees}
            />
          )}
          <div>
            <NumberField
              label={t.amount}
              value={shownAmount}
              onChange={(next) => {
                setIsAmountTyped(true);
                setAmount(next);
              }}
              suffix={currency}
              error={errors.amount}
              hint={
                trades && !isAmountTyped
                  ? t.computed
                  : kind === "achat"
                    ? t.amountHint.achat
                    : kind === "vente" || kind === "dividende"
                      ? t.amountHint.autre
                      : undefined
              }
            />
            {trades && isAmountTyped && computed !== null && (
              <Button
                type="button"
                variant="link"
                className="h-auto px-0 py-1"
                onClick={() => setIsAmountTyped(false)}
              >
                {t.recompute}
              </Button>
            )}
          </div>
        </div>
      )}
      {currency === "USD" && (
        <NumberField
          label={t.rate}
          value={shownRate}
          onChange={(next) => {
            setIsRateTyped(true);
            setRate(next);
          }}
          hint={t.rateHint}
          error={errors.rate}
        />
      )}
      <div className="space-y-2">
        <Label htmlFor={`${ids}-note`}>{t.note}</Label>
        <Textarea
          id={`${ids}-note`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={2000}
          rows={2}
          placeholder={t.optional}
        />
      </div>

      {warnings.length > 0 && (
        <section role="status" className="rounded-md border border-primary p-3 text-sm">
          <h3 className="flex items-center gap-2 font-medium">
            <TriangleAlert className="size-4 text-primary" aria-hidden="true" /> {t.warnings}
          </h3>
          <ul className="mt-2 space-y-1">
            {warnings.map((warning) => (
              <li key={warning.kind}>{warningText(warning, currency)}</li>
            ))}
          </ul>
        </section>
      )}
      {failure && !save.isPending && (
        <p role="alert" className="text-sm text-loss">
          {failure}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={save.isPending}>
        {save.isPending ? t.saving : ticketId ? t.saveExecution : t.save}
      </Button>
    </form>
  );
}

function warningText(warning: MovementWarning, currency: string): string {
  const t = getMessages().movement.warning;
  switch (warning.kind) {
    case "oversell":
      return t.oversell(formatNumber(warning.held, 8));
    case "gap":
      return t.gap(formatMoney(warning.expected, currency));
    case "twin":
    case "cash":
      return t[warning.kind];
  }
}

function PickOne({
  id,
  label,
  value,
  options,
  disabled = false,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="h-11 md:h-10">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
