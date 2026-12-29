import { ArrowDownRight, ArrowUpRight } from "lucide-react";

import { useI18n } from "@/lib/i18n";
import type { Direction } from "@/lib/trading";

export function DirectionTag({ direction }: { direction: Direction }) {
  const { m } = useI18n();
  const Icon = direction === "achat" ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-secondary px-2 py-1 text-xs font-semibold">
      <Icon className="size-3.5" aria-hidden="true" />
      {m.direction[direction]}
    </span>
  );
}
