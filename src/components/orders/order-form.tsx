import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Copy, TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { DirectionTag } from "@/components/direction-tag";
import { Choice, NumberField } from "@/components/fields";
import { CopyButton, copyText } from "@/components/orders/copy-button";
import type { OrderDraft } from "@/components/orders/order-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useNumberText } from "@/hooks/use-number-text";
import {
  createOrders,
  limitHoldings,
  ordersQuery,
  updateOrder,
  type Holdings,
  type OrderInput,
  type Settings,
  type Trade,
} from "@/lib/data";
import {
  formatDate,
  formatMoney,
  formatNumber,
  formatPercent,
  parisNow,
  toInput,
} from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import {
  ORDER_TYPES,
  orderFigures,
  orderQuantity,
  orderWarnings,
  quantityForAmount,
  quantityProblem,
  saleQuantity,
  type OrderType,
  type OrderWarning,
} from "@/lib/orders";
import { nextResults } from "@/lib/orders.functions";
import type { ValuedPosition } from "@/lib/portfolio/compute";
import { earningsAreSoon } from "@/lib/scan/rules";
import type { Sector } from "@/lib/sectors";
import { capitalOf, parseDecimal, positionSize, sectorShares, type Direction } from "@/lib/trading";

const SHARES = [25, 50, 100] as const;

/** The price as the cards show it: Revolut takes cents, and four decimals under one. */
const shownPrice = (price: number | null) =>
  price === null ? null : Number(price.toFixed(price < 1 ? 4 : 2));

export function OrderForm({
  draft,
  stock,
  direction,
  position,
  heldElsewhere,
  initial,
  sector,
  cashEur,
  rate,
  capitalRate,
  settings,
  trades,
  sectors,
  holdings,
  pending,
  onDone,
}: {
  draft: OrderDraft;
  stock: { symbol: string; name: string; currency: string; ticker: string };
  direction: Direction;
  position: ValuedPosition | null;
  heldElsewhere: boolean;
  initial: { price: number | null; stop: number | null; target: number | null };
  sector: Sector | null;
  cashEur: number | null;
  /** The order's currency, then the capital's, for one euro. Null when unknown. */
  rate: number | null;
  capitalRate: number | null;
  settings: Settings;
  trades: Trade[];
  sectors: Record<string, Sector>;
  holdings: Holdings;
  pending: number;
  onDone: () => void;
}) {
  const { m, lang } = useI18n();
  const t = m.orders;
  const { ticket } = draft;
  const isBuy = direction === "achat";
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [type, setType] = useState<OrderType>(ticket?.order_type ?? draft.orderType ?? "limite");
  /** A calculated quantity is already typed; otherwise it follows the settings or the position. */
  const [isTyped, setIsTyped] = useState(ticket !== undefined || draft.quantity !== undefined);
  const [typed, setTyped] = useNumberText(ticket?.quantity ?? draft.quantity ?? null);
  const [share, setShare] = useState<number>(100);
  const [priceText, setPrice] = useNumberText(shownPrice(initial.price));
  const [stopText, setStop] = useNumberText(shownPrice(initial.stop));
  const [targetText, setTarget] = useNumberText(shownPrice(initial.target));
  const [note, setNote] = useState(ticket?.note ?? "");
  const [stopPlaced, setStopPlaced] = useState(ticket?.stop_placed ?? false);
  const [alsoRest, setAlsoRest] = useState(false);
  const [checked, setChecked] = useState(false);

  // Close results come with an opportunity. From the portfolio, they are asked for.
  const readResults = useServerFn(nextResults);
  const { data: results } = useQuery({
    queryKey: ["next-results", stock.symbol],
    queryFn: () => readResults({ data: { symbol: stock.symbol } }),
    enabled: draft.earningsOn === undefined,
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  const earningsOn =
    draft.earningsOn !== undefined
      ? draft.earningsOn
      : results?.on && earningsAreSoon(results.on, parisNow().day, settings)
        ? results.on
        : null;

  /** Null when empty, NaN when it is not a number. */
  const read = (text: string) => (text.trim() ? (parseDecimal(text, lang) ?? Number.NaN) : null);
  const price = read(priceText);
  const stop = read(stopText);
  const target = read(targetText);
  const isPrice = (value: number | null): value is number => value !== null && value > 0;

  const capital = Math.max(0, capitalOf(trades, settings.capital, holdings.totalEur !== null).now);
  const capitalEur = capital > 0 && capitalRate ? capital / capitalRate : null;
  const size = (wholeUnits: boolean) =>
    isPrice(price) && isPrice(stop) && stop < price && capitalEur && rate
      ? (positionSize({
          capital: capitalEur,
          riskPercent: settings.risk_percent,
          entry: price,
          stop,
          wholeUnits,
          rate,
        })?.size ?? null)
      : null;
  const allowed = isBuy ? size(false) : null;
  // Outside the calculator, a purchase aims at its amount setting, not the whole portfolio.
  const targetAmount =
    settings.calculator_capital > 0 && capitalRate && rate
      ? (settings.calculator_capital / capitalRate) * rate
      : null;
  const suggested = isBuy
    ? isPrice(price) && targetAmount !== null
      ? quantityForAmount(targetAmount, price)
      : null
    : position && saleQuantity(position.quantity, share, type);
  const quantityText = isTyped ? typed : toInput(suggested);
  const quantity = read(quantityText);

  const problem = quantity === null ? "positive" : quantityProblem(quantity, type);
  // A quantity rounded down to zero has its own warning, with ways out of it.
  const isZero = quantity === 0;
  const errors = {
    quantity:
      problem === "whole"
        ? t.wholeOnly
        : problem && (checked || (quantityText.trim() !== "" && !isZero))
          ? m.common.positiveNumber
          : undefined,
    price: !isPrice(price) && (checked || priceText.trim()) ? m.common.positiveNumber : undefined,
    stop:
      stop !== null && !isPrice(stop)
        ? m.common.positiveNumber
        : isBuy && isPrice(stop) && isPrice(price) && stop >= price
          ? t.stopAbove
          : undefined,
    target:
      target !== null && !isPrice(target)
        ? m.common.positiveNumber
        : isBuy && isPrice(target) && isPrice(price) && target <= price
          ? t.targetBelow
          : undefined,
  };
  const isValid = problem === null && isPrice(price) && !errors.stop && !errors.target;

  const figuresFor = (units: number) =>
    orderFigures({
      direction,
      quantity: units,
      price: isPrice(price) ? price : 0,
      stop: isPrice(stop) && !errors.stop ? stop : null,
      held: position,
      rate,
      capitalEur,
    });
  const counted = quantity !== null && quantity >= 0 && problem !== "whole" ? quantity : null;
  const figures = counted === null || !isPrice(price) ? null : figuresFor(counted);
  const owned = limitHoldings(holdings, trades, sectors, capital);
  const warnings =
    figures && counted !== null
      ? orderWarnings({
          direction,
          type,
          quantity: counted,
          figures,
          held: position,
          fromPosition: draft.ticker !== undefined && !draft.opportunityId,
          allowed,
          oneShare: figuresFor(1),
          riskLimit: settings.risk_percent,
          positions: {
            count: heldElsewhere ? owned.length - 1 : owned.length,
            limit: settings.max_open_positions,
          },
          sector: sector && {
            sector,
            share: sectorShares(owned).get(sector) ?? 0,
            limit: settings.max_sector_percent,
          },
          capitalEur,
          cashEur,
          earningsOn,
          pending,
        })
      : [];
  if (heldElsewhere) warnings.push({ kind: "held" });
  const rest = warnings.find((w) => w.kind === "fraction")?.rest ?? 0;

  function changeType(next: OrderType) {
    setType(next);
    // A typed quantity keeps following the rule of the order type; the others are worked out again.
    if (isTyped && next === "limite" && quantity !== null && quantity > 0)
      setTyped(toInput(orderQuantity(quantity, next)));
  }
  const typeQuantity = (value: string) => {
    setIsTyped(true);
    setTyped(value);
  };

  const save = useMutation({
    mutationFn: async (isPlaced: boolean) => {
      const now = new Date().toISOString();
      const values: OrderInput = {
        symbol: stock.symbol,
        name: stock.name,
        ticker: stock.ticker,
        currency: stock.currency,
        direction,
        order_type: type,
        quantity: quantity ?? 0,
        price: price ?? 0,
        stop_price: stop,
        target_price: target,
        note: note.trim(),
        stop_placed: stopPlaced,
        ...(isPlaced && { status: "passe", placed_at: now }),
      };
      const from = {
        opportunity_id: ticket?.opportunity_id ?? draft.opportunityId ?? null,
        sell_card_id: ticket?.sell_card_id ?? draft.sellCardId ?? null,
      };
      const second: OrderInput[] =
        alsoRest && rest > 0
          ? [
              {
                ...values,
                ...from,
                order_type: "marche",
                quantity: rest,
                status: "brouillon",
                placed_at: null,
              },
            ]
          : [];
      if (ticket) {
        await updateOrder({ order: ticket, changes: values });
        if (second.length > 0) await createOrders(second);
      } else
        await createOrders([
          { status: "brouillon", placed_at: null, ...from, ...values },
          ...second,
        ]);
    },
    onSuccess: async (_, isPlaced) => {
      const texts = getMessages().orders;
      await queryClient.invalidateQueries({ queryKey: ordersQuery.queryKey });
      toast.success(isPlaced ? texts.savedPlaced : texts.saved, {
        ...(!ticket && {
          action: { label: texts.seeOrders, onClick: () => void navigate({ to: "/ordres" }) },
        }),
      });
      onDone();
    },
    onError: () => toast.error(getMessages().orders.saveFailed),
  });
  function submit(isPlaced: boolean) {
    setChecked(true);
    if (isValid) save.mutate(isPlaced);
  }

  const money = (value: number) => formatMoney(value, stock.currency);
  const eur = (value: number | null) => (value === null ? t.noRate : formatMoney(value, "EUR"));
  const amountText = figures ? money(figures.amount) : "";
  const amountEurText = figures?.amountEur != null ? eur(figures.amountEur) : "";
  const riskText =
    figures?.riskEur == null
      ? ""
      : `${eur(figures.riskEur)}${
          figures.riskPercent === null
            ? ""
            : ` (${t.ofCapital(formatPercent(figures.riskPercent))})`
        }`;
  const priceLabel = type === "limite" ? t.limitPrice : t.expectedPrice;
  const riskLabel = isBuy ? t.risk : t.riskLeft;
  const lines: [string, string][] = [
    [t.name, stock.name],
    [t.ticker, stock.ticker],
    [t.direction, m.direction[direction]],
    [t.orderType, t.type[type]],
    [t.quantity, quantityText],
    [priceLabel, priceText && `${priceText} ${stock.currency}`],
    [t.stop, stopText && `${stopText} ${stock.currency}`],
    [t.target, targetText && `${targetText} ${stock.currency}`],
    [
      t.amount,
      [amountText, stock.currency === "EUR" ? "" : amountEurText].filter(Boolean).join(", "),
    ],
    [riskLabel, riskText],
    [t.note, note.trim()],
  ];

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <dl className="divide-y border-y text-sm">
        <Row label={t.name} copy={stock.name}>
          {stock.name}
        </Row>
        <Row label={t.ticker} copy={stock.ticker}>
          <span className="flex items-center justify-end gap-2">
            <DirectionTag direction={direction} /> {stock.ticker}
          </span>
        </Row>
      </dl>

      <Choice
        label={t.orderType}
        options={[...ORDER_TYPES]}
        labels={t.type}
        value={type}
        onChange={changeType}
      />

      <div className="grid grid-cols-2 items-start gap-4">
        <div className="col-span-2 space-y-2">
          <CopyField label={t.quantity} text={quantityText}>
            <NumberField
              label={t.quantity}
              value={quantityText}
              onChange={typeQuantity}
              inputMode={type === "limite" ? "numeric" : "decimal"}
              error={errors.quantity}
              hint={
                isBuy
                  ? isTyped
                    ? undefined
                    : suggested === null
                      ? isPrice(price)
                        ? t.noRate
                        : t.needPrice
                      : t.fromAmount(formatMoney(settings.calculator_capital, settings.currency))
                  : position && t.held(formatNumber(position.quantity, 8))
              }
            />
          </CopyField>
          {isBuy
            ? isTyped &&
              suggested !== null && (
                <Button
                  type="button"
                  variant="link"
                  className="h-8 px-0"
                  onClick={() => setIsTyped(false)}
                >
                  {t.recompute}
                </Button>
              )
            : position && (
                <div className="grid grid-cols-3 gap-2">
                  {SHARES.map((percent) => (
                    <Button
                      key={percent}
                      type="button"
                      variant="outline"
                      aria-pressed={!isTyped && share === percent}
                      className={!isTyped && share === percent ? "border-primary" : ""}
                      onClick={() => {
                        setShare(percent);
                        setIsTyped(false);
                      }}
                    >
                      {formatPercent(percent)}
                    </Button>
                  ))}
                </div>
              )}
        </div>
        <CopyField label={priceLabel} text={priceText} className="col-span-2">
          <NumberField
            label={priceLabel}
            suffix={stock.currency}
            value={priceText}
            onChange={setPrice}
            error={errors.price}
          />
        </CopyField>
        <CopyField label={t.stop} text={stopText}>
          <NumberField
            label={t.stop}
            suffix={stock.currency}
            value={stopText}
            onChange={setStop}
            error={errors.stop}
            hint={stopText ? undefined : t.optional}
          />
        </CopyField>
        <CopyField label={t.target} text={targetText}>
          <NumberField
            label={t.target}
            suffix={stock.currency}
            value={targetText}
            onChange={setTarget}
            error={errors.target}
            hint={targetText ? undefined : t.optional}
          />
        </CopyField>
      </div>

      <dl aria-live="polite" className="divide-y border-y text-sm">
        <Row label={t.amount} copy={amountText}>
          {amountText || "–"}
        </Row>
        {stock.currency !== "EUR" && (
          <Row label={`${t.amount} (EUR)`} copy={amountEurText}>
            {figures ? eur(figures.amountEur) : "–"}
          </Row>
        )}
        <Row label={riskLabel} copy={riskText}>
          {riskText || (figures ? (isPrice(stop) ? t.noRate : t.noStop) : "–")}
        </Row>
      </dl>

      {warnings.length > 0 && (
        <section aria-label={t.warnings} className="rounded-xl border border-primary p-4 text-sm">
          <h3 className="flex items-center gap-2 font-semibold">
            <TriangleAlert className="size-4 text-primary" aria-hidden="true" />
            {t.warnings}
          </h3>
          <ul className="mt-2 space-y-3">
            {warnings.map((warning) => (
              <li key={warning.kind}>
                <p>{warningText(warning, m)}</p>
                {warning.kind === "tooBig" && (
                  <div className="mt-2 flex flex-col gap-2">
                    {warning.fraction > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        className="h-auto min-h-10 whitespace-normal"
                        onClick={() => {
                          setType("marche");
                          setIsTyped(false);
                        }}
                      >
                        {t.warning.useFraction(formatNumber(warning.fraction, 6))}
                      </Button>
                    )}
                    <Button type="button" variant="outline" onClick={() => typeQuantity("1")}>
                      {t.warning.useOne}
                    </Button>
                  </div>
                )}
                {warning.kind === "belowOne" && (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-2 w-full"
                    onClick={() => {
                      setType("marche");
                      setShare(100);
                      setIsTyped(false);
                    }}
                  >
                    {t.warning.useMarket}
                  </Button>
                )}
                {warning.kind === "fraction" && (
                  <CheckRow
                    label={t.warning.alsoRest(formatNumber(warning.rest, 8))}
                    checked={alsoRest}
                    onChange={setAlsoRest}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="space-y-2">
        <Label htmlFor="order-note">{t.note}</Label>
        <Textarea
          id="order-note"
          value={note}
          maxLength={2000}
          placeholder={t.optional}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <CheckRow label={t.stopPlaced} checked={stopPlaced} onChange={setStopPlaced} />

      <div className="grid gap-2 sm:grid-cols-2">
        <Button type="submit" disabled={save.isPending} className="sm:col-span-2">
          {save.isPending ? m.common.saving : t.save}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            void copyText(
              lines
                .filter(([, value]) => value)
                .map(([label, value]) =>
                  lang === "fr" ? `${label} : ${value}` : `${label}: ${value}`,
                )
                .join("\n"),
            )
          }
        >
          <Copy /> {t.copyAll}
        </Button>
        {(!ticket || ticket.status === "brouillon") && (
          <Button
            type="button"
            variant="outline"
            disabled={save.isPending}
            onClick={() => submit(true)}
          >
            {t.placed}
          </Button>
        )}
      </div>
    </form>
  );
}

function warningText(w: OrderWarning, m: ReturnType<typeof getMessages>): string {
  const t = m.orders.warning;
  switch (w.kind) {
    case "tooBig":
      return t.tooBig(
        w.riskEur === null
          ? "–"
          : `${formatMoney(w.riskEur, "EUR")}${
              w.riskPercent === null ? "" : ` (${m.orders.ofCapital(formatPercent(w.riskPercent))})`
            }`,
      );
    case "belowOne":
    case "oversell":
      return t[w.kind](formatNumber(w.held, 8));
    case "fraction":
      return t.fraction(formatNumber(w.rest, 8));
    case "risk":
      return t.risk(formatPercent(w.share), formatPercent(w.limit));
    case "positions":
      return t.positions(w.count, w.limit);
    case "sector":
      return t.sector(m.sectors[w.sector], formatPercent(w.share), formatPercent(w.limit));
    case "cash":
      return t.cash(formatMoney(w.cashEur, "EUR"));
    case "earnings":
      return t.earnings(formatDate(w.on));
    case "held":
      return t.held;
    case "pending":
      return t.pending(w.count);
  }
}

function Row({ label, copy, children }: { label: string; copy: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-semibold break-words tabular-nums">{children}</dd>
      <CopyButton label={label} text={copy} />
    </div>
  );
}

/** A field with its copy button on the line of its label. */
function CopyField({
  label,
  text,
  className = "",
  children,
}: {
  label: string;
  text: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`relative ${className}`}>
      {children}
      <CopyButton label={label} text={text} className="absolute -top-2.5 right-0" />
    </div>
  );
}

export function CheckRow({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm">
      <Checkbox
        className="size-5 rounded-[4px] border-input"
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onChange(value === true)}
      />
      {label}
    </label>
  );
}
