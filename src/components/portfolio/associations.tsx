import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { CollapsibleGroup } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { refreshPortfolio, type PortfolioMovement, type TickerMapping } from "@/lib/data";
import { formatDate, formatPrice } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import { findListings, saveAssociation } from "@/lib/portfolio.functions";
import { titleKey, type Title } from "@/lib/portfolio/compute";

const TYPING_PAUSE_MS = 350;

/** Price and day of the last purchase or sale, to recognise the stock by. */
function lastTrade(movements: PortfolioMovement[], title: Title) {
  const trade = [...movements]
    .reverse()
    .find(
      (m) =>
        (m.kind === "achat" || m.kind === "vente") &&
        m.ticker === title.ticker &&
        m.currency === title.currency,
    );
  if (!trade?.quantity || trade.amount === null || !trade.occurred_at) return null;
  return {
    price: Math.abs(trade.amount) / trade.quantity,
    day: trade.occurred_at.slice(0, 10),
  };
}

/** The tickers only the owner can recognise, and the choices already made. */
export function Associations({
  mappings,
  movements,
  open,
}: {
  mappings: TickerMapping[];
  movements: PortfolioMovement[];
  open: Title[];
}) {
  const { m } = useI18n();
  const a = m.portfolio.associate;
  const [choosing, setChoosing] = useState<TickerMapping | null>(null);
  const held = new Set(open.map(titleKey));
  const isHeld = (row: TickerMapping) => held.has(titleKey(row));
  const waiting = mappings
    .filter((row) => !row.symbol || (isHeld(row) && row.last_price === null))
    .sort((x, y) => Number(isHeld(y)) - Number(isHeld(x)));
  const chosen = mappings.filter(
    (row) => row.symbol && row.currency !== "USD" && !waiting.includes(row),
  );
  const trade = (row: TickerMapping) => {
    const last = lastTrade(movements, row);
    return last && a.lastTrade(formatPrice(last.price, row.currency), formatDate(last.day));
  };

  return (
    <section aria-labelledby="associer">
      <h2 id="associer" className="text-lg font-semibold">
        {a.title}
        {waiting.length > 0 && ` (${waiting.length})`}
      </h2>
      {waiting.length > 0 ? (
        <>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">{a.intro}</p>
          <ul className="mt-3 divide-y border-y">
            {waiting.map((row) => (
              <li
                key={titleKey(row)}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3"
              >
                <div className="min-w-0 text-sm">
                  <p className="font-semibold">
                    {row.ticker}
                    <span
                      className={`ml-2 text-xs font-medium ${
                        isHeld(row) ? "text-primary" : "text-muted-foreground"
                      }`}
                    >
                      {isHeld(row) ? a.held : a.sold}
                    </span>
                  </p>
                  {row.imported_name && <p className="truncate">{row.imported_name}</p>}
                  <p className="text-muted-foreground">{trade(row)}</p>
                </div>
                <Button
                  variant={isHeld(row) ? "default" : "outline"}
                  aria-label={a.chooseFor(row.ticker)}
                  onClick={() => setChoosing(row)}
                >
                  {a.choose}
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">{a.done}</p>
      )}
      {chosen.length > 0 && (
        <div className="mt-3">
          <CollapsibleGroup label={a.known(chosen.length)} forceOpen={false}>
            <ul className="divide-y border-y">
              {chosen.map((row) => (
                <li
                  key={titleKey(row)}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-2 text-sm"
                >
                  <p className="min-w-0">
                    <span className="font-semibold">{row.ticker}</span>
                    <span className="block truncate text-muted-foreground">
                      {row.name}, {row.symbol}
                    </span>
                  </p>
                  <Button
                    variant="ghost"
                    aria-label={a.editFor(row.ticker)}
                    onClick={() => setChoosing(row)}
                  >
                    {a.edit}
                  </Button>
                </li>
              ))}
            </ul>
          </CollapsibleGroup>
        </div>
      )}

      <Dialog open={choosing !== null} onOpenChange={(isOpen) => !isOpen && setChoosing(null)}>
        <DialogContent className="top-4 translate-y-0 gap-4 md:top-[15vh]">
          {choosing && (
            <>
              <DialogHeader>
                <DialogTitle>{a.chooseFor(choosing.ticker)}</DialogTitle>
                <DialogDescription>
                  {trade(choosing) && `${trade(choosing)}. `}
                  {a.help}
                </DialogDescription>
              </DialogHeader>
              <Search row={choosing} onDone={() => setChoosing(null)} />
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Search({ row, onDone }: { row: TickerMapping; onDone: () => void }) {
  const { m } = useI18n();
  const a = m.portfolio.associate;
  const queryClient = useQueryClient();
  const find = useServerFn(findListings);
  const save = useServerFn(saveAssociation);
  // What the file says of the stock finds it better than the broker's code.
  const start = row.isin ?? row.imported_name?.slice(0, 60) ?? row.ticker;
  const [text, setText] = useState(start);
  const [query, setQuery] = useState(start);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const currency = row.currency === "USD" ? "USD" : "EUR";

  const { data, isFetching, isError } = useQuery({
    queryKey: ["listings", currency, query],
    queryFn: () => find({ data: { query, currency } }),
    enabled: query.length > 0,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  const choice = useMutation({
    mutationFn: ({ symbol }: { symbol: string; name: string }) =>
      save({ data: { ticker: row.ticker, currency, symbol } }),
    onSuccess: async ({ error, held }, { name }) => {
      if (error) return;
      await refreshPortfolio(queryClient);
      const texts = getMessages().portfolio.associate;
      toast.success(texts.saved(row.ticker, name));
      if (held) toast.warning(texts.doubt);
      onDone();
    },
  });
  const waiting = isFetching || text.trim() !== query;
  const failed = isError || data?.failed;
  const listings = data?.listings ?? [];
  const problem = choice.isError ? "unavailable" : choice.data?.error;

  return (
    <>
      <Command shouldFilter={false} className="rounded-md border border-input bg-transparent">
        <CommandInput
          value={text}
          onValueChange={setText}
          maxLength={60}
          placeholder={a.search}
          aria-label={a.search}
          className="text-base md:text-sm"
        />
        <CommandList className="max-h-[50vh]">
          {text.trim() && (waiting || failed || listings.length === 0) && (
            <p role="status" className="px-3 py-4 text-sm text-muted-foreground">
              {waiting ? a.searching : failed ? a.errors.unavailable : a.none}
            </p>
          )}
          {!waiting &&
            listings.map((listing) => (
              <CommandItem
                key={listing.symbol}
                value={listing.symbol}
                disabled={choice.isPending}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-3 py-3"
                onSelect={() => choice.mutate(listing)}
              >
                <span className="min-w-0">
                  <span className="block truncate">{listing.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {listing.symbol}, {listing.market}
                    {listing.scanned && (
                      <span className="font-medium text-primary"> · {a.scanned}</span>
                    )}
                  </span>
                </span>
                <span className="font-semibold tabular-nums">
                  {formatPrice(listing.price, currency)}
                </span>
              </CommandItem>
            ))}
        </CommandList>
      </Command>
      {choice.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          {a.saving}
        </p>
      )}
      {problem && !choice.isPending && (
        <p role="alert" className="text-sm text-loss">
          {a.errors[problem]}
        </p>
      )}
    </>
  );
}
