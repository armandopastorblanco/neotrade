import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { Choice } from "@/components/fields";
import { OrderForm } from "@/components/orders/order-form";
import { TickerForm } from "@/components/orders/ticker-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  exchangeRateQuery,
  holdingsQuery,
  opportunitiesQuery,
  ordersQuery,
  portfolioQuery,
  positionLevelsQuery,
  sectorsQuery,
  settingsQuery,
  tradesQuery,
  type OrderTicket,
} from "@/lib/data";
import { plainSymbol } from "@/lib/finnhub-symbol";
import { useI18n } from "@/lib/i18n";
import { isOpen, revolutTickers } from "@/lib/orders";
import { computeBook, titleKey, valueBook } from "@/lib/portfolio/compute";
import { isHeld } from "@/lib/portfolio/held";
import { positionTarget } from "@/lib/portfolio/targets";
import type { Direction } from "@/lib/trading";
import type { OrderType } from "@/lib/orders";

/** What the page that opens a ticket knows of the order. */
export interface OrderDraft {
  /** At the price source, with its market suffix. Null while the stock is not associated. */
  symbol: string | null;
  name: string;
  currency: string;
  /** Revolut's ticker, when the order starts from a held stock. */
  ticker?: string;
  /** Null lets the owner choose between selling and buying more. */
  direction: Direction | null;
  opportunityId?: string;
  sellCardId?: string;
  /** Price shown by the card, when it is newer than the portfolio's. */
  price?: number;
  /** Quantity and type calculated elsewhere, such as the risk calculator. */
  quantity?: number;
  orderType?: OrderType;
  levels?: { price: number; stop: number; target: number | null };
  /** Day of close results, null when they are not close. Left out when the card does not know. */
  earningsOn?: string | null;
  /** A saved ticket to change. */
  ticket?: OrderTicket;
}

export function OrderDialog({
  draft,
  open,
  onClose,
}: {
  draft: OrderDraft;
  open: boolean;
  onClose: () => void;
}) {
  const { m } = useI18n();
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-xl gap-5" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="leading-tight">{draft.name}</DialogTitle>
          <DialogDescription>{m.orders.manual}</DialogDescription>
        </DialogHeader>
        {open && <OrderLoader draft={draft} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

/** Reads what the ticket needs, then asks for the ticker or the side when they are not known. */
function OrderLoader({ draft, onClose }: { draft: OrderDraft; onClose: () => void }) {
  const { m } = useI18n();
  const queryClient = useQueryClient();
  const [side, setSide] = useState<Direction>(draft.direction ?? "vente");
  const [chosen, setChosen] = useState<string>();
  const [settings, trades, sectors, held, portfolio, orders, levels, opportunities] = useQueries({
    queries: [
      settingsQuery,
      tradesQuery,
      sectorsQuery,
      holdingsQuery,
      portfolioQuery,
      ordersQuery,
      positionLevelsQuery,
      opportunitiesQuery,
    ],
  });
  const rate = useQuery(exchangeRateQuery("EUR", draft.currency));
  const capitalCurrency = settings.data?.currency ?? "EUR";
  const capitalRate = useQuery(exchangeRateQuery("EUR", capitalCurrency));
  const valuation = useMemo(() => {
    if (!portfolio.data) return null;
    const { mappings, movements, sync } = portfolio.data;
    const byKey = new Map(mappings.map((row) => [titleKey(row), row]));
    const priceOf = (key: string) => {
      const row = byKey.get(key);
      return row?.symbol ? row.last_price : null;
    };
    return valueBook(
      computeBook(movements),
      (title) => priceOf(titleKey(title)),
      sync?.usd_rate ?? 1,
    );
  }, [portfolio.data]);

  const all = [settings, trades, sectors, held, portfolio, orders, levels, opportunities];
  if (all.some((query) => query.isError))
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm">
          {m.errors.dataTitle}. {m.errors.dataText}
        </p>
        <Button
          variant="outline"
          onClick={() => all.forEach((query) => query.isError && void query.refetch())}
        >
          {m.common.retry}
        </Button>
      </div>
    );
  if (
    !settings.data ||
    !trades.data ||
    !sectors.data ||
    !held.data ||
    !portfolio.data ||
    !orders.data ||
    !levels.data ||
    !opportunities.data ||
    !valuation ||
    rate.isPending ||
    capitalRate.isPending
  )
    return <Skeleton className="h-80" aria-label={m.common.loading} />;

  const { symbol, name, currency } = draft;
  if (!symbol)
    return (
      <div className="space-y-3">
        <p className="text-sm">{m.orders.associatePosition}</p>
        <Button asChild>
          <Link to="/portefeuille" search={{ onglet: "import" }} onClick={onClose}>
            {m.portfolio.associateNow}
          </Link>
        </Button>
      </div>
    );
  const stock = { symbol, name, currency };
  const tickers = draft.ticker
    ? [draft.ticker]
    : revolutTickers(stock, portfolio.data.mappings).filter((t, i, l) => l.indexOf(t) === i);
  const ticker = chosen ?? (tickers.length === 1 ? tickers[0] : undefined);
  if (!ticker)
    return tickers.length > 1 ? (
      <div className="space-y-3">
        <p className="text-sm">{m.orders.severalTickers}</p>
        <div className="flex flex-wrap gap-2">
          {tickers.map((t) => (
            <Button key={t} variant="outline" onClick={() => setChosen(t)}>
              {t}
            </Button>
          ))}
        </div>
      </div>
    ) : (
      <TickerForm
        stock={stock}
        onDone={async (typed) => {
          await queryClient.invalidateQueries({ queryKey: portfolioQuery.queryKey });
          setChosen(typed);
        }}
      />
    );

  const mapping = portfolio.data.mappings.find(
    (row) => row.ticker === ticker && row.currency === currency,
  );
  const position =
    valuation.positions.find((p) => p.ticker === ticker && p.currency === currency) ?? null;
  // The same company bought on another market is held too, but its shares are sold there.
  const heldElsewhere =
    !position && isHeld({ symbol, name, exchange: null }, held.data.stocks) && side === "achat";
  if (side === "vente" && !position && !draft.ticket)
    return <p className="text-sm">{m.orders.needPosition}</p>;

  const stop =
    position &&
    (levels.data.stops.find(
      (s) => s.ticker === ticker && s.currency === currency && s.opened_on === position.openedOn,
    )?.stop_price ??
      null);
  const target =
    position &&
    (positionTarget(
      { ticker, currency, openedOn: position.openedOn, symbol, name },
      levels.data.targets,
      opportunities.data.filter((o) => o.status === "suivie"),
    )?.price ??
      null);
  const { ticket } = draft;
  const initial = ticket
    ? { price: ticket.price, stop: ticket.stop_price, target: ticket.target_price }
    : draft.levels
      ? draft.levels
      : { price: draft.price ?? position?.price ?? null, stop, target };

  return (
    <>
      {draft.direction === null && (
        <Choice
          label={m.orders.direction}
          options={["vente", "achat"]}
          labels={m.orders.side}
          value={side}
          onChange={setSide}
        />
      )}
      <OrderForm
        key={side}
        draft={draft}
        stock={{ ...stock, ticker }}
        direction={side}
        position={position}
        heldElsewhere={heldElsewhere}
        initial={initial}
        sector={mapping?.sector ?? sectors.data[plainSymbol(symbol)] ?? null}
        cashEur={portfolio.data.sync?.synced_at ? valuation.cashEur : null}
        rate={rate.data ?? (currency === "USD" ? (portfolio.data.sync?.usd_rate ?? null) : null)}
        capitalRate={capitalRate.data ?? null}
        settings={settings.data}
        trades={trades.data}
        sectors={sectors.data}
        holdings={held.data}
        pending={
          orders.data.tickets.filter(
            (o) =>
              o.id !== ticket?.id && o.ticker === ticker && o.currency === currency && isOpen(o),
          ).length
        }
        onDone={onClose}
      />
    </>
  );
}
