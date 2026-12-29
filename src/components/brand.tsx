import { cn } from "@/lib/utils";
import logo from "@/assets/neotrade-logo.webp.asset.json";

export function Brand({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-2.5 text-lg font-bold tracking-tight", className)}
    >
      <img
        src={logo.url}
        alt="NeoTrade"
        width={1135}
        height={375}
        fetchPriority="high"
        className="h-[3em] w-auto max-w-full rounded-sm object-contain"
      />
    </span>
  );
}
