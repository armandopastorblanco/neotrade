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
import { searchStocks } from "@/lib/fundamentals.functions";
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
  const search = useServerFn(searchStocks);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const { data, isFetching, isError } = useQuery({
    queryKey: ["stock-search", query],
    queryFn: () => search({ data: { query } }),
    enabled: query.length > 0,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  const waiting = isFetching || text.trim() !== query;
  const failure = isError ? "unavailable" : data?.error;
  const matches = data && !data.error && "matches" in data ? data.matches : [];

  return (
    <Command shouldFilter={false} className="rounded-md border border-input bg-transparent">
      <CommandInput
        value={text}
        onValueChange={setText}
        maxLength={60}
        placeholder={m.fundamentals.searchPlaceholder}
        aria-label={m.fundamentals.searchHelp}
        className="text-base md:text-sm"
      />
      <CommandList className="max-h-[50vh]">
        {text.trim() && (
          <>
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
                  onSelect={() =>
                    void navigate({ to: "/analyse/$symbol", params: { symbol: match.symbol } })
                  }
                >
                  <span className="truncate">{match.name}</span>
                  <span className="font-semibold">{match.symbol}</span>
                </CommandItem>
              ))}
          </>
        )}
      </CommandList>
    </Command>
  );
}
