import { formatPercent, formatPrice } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { Levels } from "@/lib/trading";

/** Stop, entry and target on one line, to scale: the green part is what the risk buys. */
export function PriceLadder({
  levels,
  currency,
  compact = false,
}: {
  levels: Levels;
  currency: string;
  compact?: boolean;
}) {
  const { m } = useI18n();
  const { entry_price, stop_price, target_price } = levels;
  const risk = Math.abs(entry_price - stop_price);
  const reward = Math.abs(target_price - entry_price);
  const split = (risk / (risk + reward)) * 100;
  const change = (price: number) =>
    formatPercent(((price - entry_price) / entry_price) * 100, true);

  return (
    <div>
      <div className="relative flex h-1.5 gap-0.5" aria-hidden="true">
        <span className="rounded-l-full bg-loss" style={{ width: `${split}%` }} />
        <span className="flex-1 rounded-r-full bg-gain" />
        <span
          className="absolute -top-1.5 h-4.5 w-1 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-card"
          style={{ left: `${split}%` }}
        />
      </div>
      {!compact && (
        <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
          <Level
            label={m.levels.stop}
            price={formatPrice(stop_price, currency)}
            note={change(stop_price)}
            tone="text-loss"
          />
          <Level
            label={m.levels.entry}
            price={formatPrice(entry_price, currency)}
            className="text-center"
          />
          <Level
            label={m.levels.target}
            price={formatPrice(target_price, currency)}
            note={change(target_price)}
            tone="text-gain"
            className="text-right"
          />
        </dl>
      )}
    </div>
  );
}

function Level({
  label,
  price,
  note,
  tone,
  className,
}: {
  label: string;
  price: string;
  note?: string;
  tone?: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>
        <span className="block font-medium tabular-nums">{price}</span>
        {note && <span className={`block text-xs tabular-nums ${tone}`}>{note}</span>}
      </dd>
    </div>
  );
}
