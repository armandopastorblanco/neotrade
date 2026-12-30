import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { searchStocks, type StockMatch } from "@/lib/fundamentals.functions";
import { useI18n } from "@/lib/i18n";

const TYPING_PAUSE_MS = 350;

/** Floating "+" that looks a stock up and opens its fundamental analysis. */
export function AnalysisSearch() {
  const { m } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          size="icon"
          aria-label={m.fundamentals.open}
          title={m.fundamentals.open}
          className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 size-14 rounded-full shadow-lg md:right-8 md:bottom-8 md:size-14 [&_svg]:size-6"
        >
          <Plus />
        </Button>
      </DialogTrigger>
      <DialogContent className="top-4 translate-y-0 gap-4 md:top-[15vh]">
        <DialogHeader>
          <DialogTitle>{m.fundamentals.title}</DialogTitle>
          <DialogDescription>{m.fundamentals.searchHelp}</DialogDescription>
        </DialogHeader>
        <Search />
      </DialogContent>
    </Dialog>
  );
}

function Search() {
  const { m } = useI18n();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  return (
    <StockSearch
      value={text}
      onValueChange={setText}
      inputLabel={m.fundamentals.searchHelp}
      onSelect={(match) =>
        void navigate({ to: "/analyse/$symbol", params: { symbol: match.symbol } })
      }
    />
  );
}

interface StockSearchProps {
  value: string;
  onValueChange: (value: string) => void;
  onSelect: (match: StockMatch) => void;
  inputLabel: string;
  id?: string;
}

/** The same stock lookup, usable in the analysis dialog or in a form field. */
export function StockSearch({
  value,
  onValueChange,
  onSelect,
  inputLabel,
  id,
}: StockSearchProps) {
  const { m } = useI18n();
  const search = useServerFn(searchStocks);
  const [query, setQuery] = useState("");
  const [dismissed, setDismissed] = useState(() => value.trim().length > 0);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(value.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [value]);

  const { data, isFetching, isError } = useQuery({
    queryKey: ["stock-search", query],
    queryFn: () => search({ data: { query } }),
    enabled: query.length > 0,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  const waiting = isFetching || value.trim() !== query;
  const failure = isError ? "unavailable" : data?.error;
  const matches = data && !data.error && "matches" in data ? data.matches : [];
  const showResults = !dismissed && value.trim().length > 0;

  return (
    <Command shouldFilter={false} className="h-auto rounded-md border border-input bg-transparent">
      <CommandInput
        id={id}
        value={value}
        onValueChange={(next) => {
          setDismissed(false);
          onValueChange(next);
        }}
        maxLength={60}
        autoComplete="off"
        placeholder={m.fundamentals.searchPlaceholder}
        aria-label={inputLabel}
        className="text-base md:text-sm"
      />
      {showResults && (
        <CommandList className="max-h-[50vh]">
          {(waiting || failure || matches.length === 0) && (
            <p role="status" className="px-3 py-4 text-sm text-muted-foreground">
              {waiting
                ? m.fundamentals.searching
                : failure
                  ? m.fundamentals.failures[failure]
                  : m.fundamentals.noMatch}
            </p>
          )}
          {!waiting &&
            matches.map((match) => (
              <CommandItem
                key={match.symbol}
                value={match.symbol}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-3 py-3"
                onSelect={() => {
                  setDismissed(true);
                  onSelect(match);
                }}
              >
                <span className="truncate">{match.name}</span>
                <span className="font-semibold">{match.symbol}</span>
              </CommandItem>
            ))}
        </CommandList>
      )}
    </Command>
  );
}
