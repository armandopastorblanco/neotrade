import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";

import { TextField } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { linkTicker } from "@/lib/orders.functions";

const TICKER = /^[A-Z0-9][A-Z0-9.-]{0,19}$/;

/** Asks once for the ticker Revolut gives a stock never bought before. Never guessed. */
export function TickerForm({
  stock,
  onDone,
}: {
  stock: { symbol: string; name: string; currency: string };
  onDone: (ticker: string) => Promise<void>;
}) {
  const { m } = useI18n();
  const t = m.orders;
  const link = useServerFn(linkTicker);
  const [text, setText] = useState("");
  const [isWrong, setIsWrong] = useState(false);
  const ticker = text.trim().toUpperCase();
  const save = useMutation({
    mutationFn: () =>
      link({
        data: { ticker, symbol: stock.symbol, currency: stock.currency === "USD" ? "USD" : "EUR" },
      }),
    onSuccess: async ({ error }) => {
      if (!error) await onDone(ticker);
    },
  });
  const problem = save.isError ? "unavailable" : save.data?.error;

  function submit(event: FormEvent) {
    event.preventDefault();
    setIsWrong(!TICKER.test(ticker));
    if (TICKER.test(ticker)) save.mutate();
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div>
        <h3 className="font-semibold">{t.associateTitle}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{t.associateText(stock.name)}</p>
      </div>
      <TextField
        label={t.ticker}
        value={text}
        onChange={(next) => {
          setText(next);
          setIsWrong(false);
          save.reset();
        }}
        maxLength={20}
        autoComplete="off"
        autoCapitalize="characters"
        error={
          isWrong
            ? t.badTicker
            : problem === "taken"
              ? t.taken
              : problem
                ? m.portfolio.associate.errors[problem]
                : undefined
        }
      />
      <Button type="submit" className="w-full" disabled={save.isPending}>
        {save.isPending ? t.associating : t.associateAction}
      </Button>
    </form>
  );
}
