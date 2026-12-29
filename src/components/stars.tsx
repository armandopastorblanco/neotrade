import { Star } from "lucide-react";

import { formatNumber } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** One to five stars, half stars included. */
export function Stars({ value, className }: { value: number; className?: string }) {
  const { m } = useI18n();
  const row = (filled: boolean) =>
    [1, 2, 3, 4, 5].map((n) => (
      <Star
        key={n}
        className={cn("size-[1em] shrink-0", filled ? "fill-current" : "opacity-40")}
        aria-hidden="true"
      />
    ));
  return (
    <span
      role="img"
      aria-label={m.fundamentals.outOf(formatNumber(value, 1))}
      className={cn("relative inline-flex w-[5em] shrink-0 text-primary", className)}
    >
      {row(false)}
      <span
        className="absolute inset-y-0 left-0 flex overflow-hidden"
        style={{ width: `${value * 20}%` }}
      >
        {row(true)}
      </span>
    </span>
  );
}
