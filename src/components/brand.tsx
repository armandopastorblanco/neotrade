import { cn } from "@/lib/utils";

export function Brand({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-2.5 text-lg font-bold tracking-tight", className)}
    >
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="8" className="fill-primary" />
        <g
          fill="none"
          className="stroke-primary-foreground"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="3.4"
        >
          <path d="M8 25V11l14 12V7" />
          <path d="M17.5 10.5 22 6l4.5 4.5" />
        </g>
      </svg>
      NeoTrade
    </span>
  );
}
