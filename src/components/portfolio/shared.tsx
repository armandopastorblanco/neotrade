import type { ReactNode } from "react";

import type { TickerMapping } from "@/lib/data";
import { titleKey, type Title } from "@/lib/portfolio/compute";
import { cn } from "@/lib/utils";

export type MappingsByKey = Map<string, TickerMapping>;

/** Name of the chosen stock, or until then the one in the file, or the broker's code. */
export const nameOf = (byKey: MappingsByKey, title: Title) => {
  const row = byKey.get(titleKey(title));
  return row?.name ?? row?.imported_name ?? title.ticker;
};

export const tone = (value: number | null) =>
  value === null || Math.abs(value) < 0.005 ? "" : value > 0 ? "text-gain" : "text-loss";

/** Name, then ticker, on two lines that never push the numbers away. */
export function TitleName({
  byKey,
  title,
  note,
}: {
  byKey: MappingsByKey;
  title: Title;
  note?: ReactNode;
}) {
  const name = nameOf(byKey, title);
  return (
    <span className="block min-w-0">
      <span className="block truncate font-semibold">{name}</span>
      <span className="block truncate text-xs text-muted-foreground">
        {name === title.ticker ? title.currency : title.ticker}
        {note && <> · {note}</>}
      </span>
    </span>
  );
}

export function Stat({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="bg-card p-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 text-lg font-semibold tabular-nums", className)}>{children}</dd>
    </div>
  );
}
