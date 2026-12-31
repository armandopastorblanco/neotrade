import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";

import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { TickerMapping } from "@/lib/data";
import { formatPrice } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { findListings } from "@/lib/portfolio.functions";
import { titleKey } from "@/lib/portfolio/compute";
import { plain } from "@/lib/portfolio/model";

const TYPING_PAUSE_MS = 350;
const CODE = /^[A-Z0-9][A-Z0-9 .:_-]{0,29}$/;

export interface PickedTitle {
  ticker: string;
  currency: string;
  name: string | null;
  symbol: string | null;
  /** Never seen in this portfolio: the broker's code is asked for. */
  isNew?: boolean;
}

/** Finds a stock among those of the portfolio, then among all those quoted in the currency. */
export function TitlePicker({
  id,
  mappings,
  currency,
  invalid,
  onPick,
}: {
  id: string;
  mappings: TickerMapping[];
  currency: "EUR" | "USD";
  invalid: boolean;
  onPick: (title: PickedTitle) => void;
}) {
  const { m } = useI18n();
  const t = m.movement;
  const a = m.portfolio.associate;
  const find = useServerFn(findListings);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const { data, isFetching, isError } = useQuery({
    queryKey: ["listings", currency, query],
    queryFn: () => find({ data: { query, currency } }),
    enabled: query.length > 1,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  const typed = plain(text);
  const known = typed
    ? mappings
        .filter((row) =>
          [row.ticker, row.symbol, row.name, row.imported_name].some(
            (value) => value && plain(value).includes(typed),
          ),
        )
        .slice(0, 6)
    : [];
  const listings = (data?.listings ?? []).filter(
    (l) => !mappings.some((row) => row.symbol === l.symbol && row.currency === currency),
  );
  const waiting = isFetching || text.trim() !== query;
  const code = text.trim().toUpperCase();
  const canUseCode =
    CODE.test(code) &&
    !waiting &&
    !mappings.some((row) => row.ticker === code && row.currency === currency);

  return (
    <Command
      shouldFilter={false}
      className={`h-auto rounded-md border bg-transparent ${invalid ? "border-loss" : "border-input"}`}
    >
      <CommandInput
        id={id}
        value={text}
        onValueChange={setText}
        maxLength={60}
        autoComplete="off"
        placeholder={t.searchTitle}
        aria-label={t.searchTitle}
        className="text-base md:text-sm"
      />
      {typed && (
        <CommandList className="max-h-72">
          {known.length > 0 && (
            <CommandGroup heading={t.yours}>
              {known.map((row) => (
                <CommandItem
                  key={titleKey(row)}
                  value={`own:${titleKey(row)}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2.5"
                  onSelect={() =>
                    onPick({
                      ticker: row.ticker,
                      currency: row.currency,
                      name: row.name ?? row.imported_name,
                      symbol: row.symbol,
                    })
                  }
                >
                  <span className="truncate">{row.name ?? row.imported_name ?? row.ticker}</span>
                  <span className="text-xs text-muted-foreground">
                    {row.ticker}, {row.currency}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {(waiting ||
            isError ||
            data?.failed ||
            (listings.length === 0 && known.length === 0)) && (
            <p role="status" className="px-3 py-3 text-sm text-muted-foreground">
              {waiting ? a.searching : isError || data?.failed ? a.errors.unavailable : a.none}
            </p>
          )}
          {!waiting && listings.length > 0 && (
            <CommandGroup heading={t.others}>
              {listings.map((listing) => (
                <CommandItem
                  key={listing.symbol}
                  value={`new:${listing.symbol}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2.5"
                  onSelect={() =>
                    onPick({
                      ticker: listing.symbol,
                      currency,
                      name: listing.name,
                      symbol: listing.symbol,
                      isNew: true,
                    })
                  }
                >
                  <span className="min-w-0">
                    <span className="block truncate">{listing.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {listing.symbol}, {listing.market}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">
                    {formatPrice(listing.price, currency)}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {canUseCode && (
            <CommandGroup>
              <CommandItem
                value={`code:${code}`}
                className="py-2.5"
                onSelect={() => onPick({ ticker: code, currency, name: null, symbol: null })}
              >
                {t.useCode(code)}
              </CommandItem>
            </CommandGroup>
          )}
        </CommandList>
      )}
    </Command>
  );
}
