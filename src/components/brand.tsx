import { cn } from "@/lib/utils";
import logo from "@/assets/neotrade-logo-v2.png.asset.json";

export function Brand({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-2.5 text-lg font-bold tracking-tight", className)}
    >
      <img
        src={logo.url}
        alt="NeoTrade"
        width={1160}
        height={404}
        fetchPriority="high"
        className="h-[3em] w-auto max-w-full object-contain"
      />
    </span>
  );
}
