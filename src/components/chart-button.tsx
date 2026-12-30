import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChartLine as ChartIcon, X } from "lucide-react";
import { lazy, Suspense } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import type { ChartStock } from "@/lib/scan/chart";

// The charting library is only downloaded with the first chart.
const ChartTabs = lazy(() => import("@/components/chart/chart-tabs"));

/** Opens the charts of a stock: the whole screen on a phone, a large window elsewhere. */
export function ChartButton({
  stock,
  isExample = false,
  size = "default",
  iconOnly = false,
}: {
  stock: ChartStock;
  /** Opened from a made-up opportunity, whose levels mean nothing on real prices. */
  isExample?: boolean;
  size?: "default" | "sm";
  iconOnly?: boolean;
}) {
  const { m } = useI18n();
  const t = m.chart;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant={iconOnly ? "ghost" : "outline"}
          size={iconOnly ? "icon" : size}
          aria-label={t.openFor(stock.symbol)}
          {...(iconOnly && { title: t.openFor(stock.symbol) })}
        >
          <ChartIcon className={iconOnly ? "text-muted-foreground" : ""} />
          {!iconOnly && t.open}
        </Button>
      </DialogTrigger>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content className="fixed inset-0 z-50 flex flex-col bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] focus-visible:outline-hidden data-[state=open]:animate-in data-[state=open]:fade-in-0 roomy:inset-auto roomy:top-1/2 roomy:left-1/2 roomy:h-[min(52rem,92dvh)] roomy:w-[min(72rem,94vw)] roomy:-translate-x-1/2 roomy:-translate-y-1/2 roomy:rounded-xl roomy:border roomy:shadow-lg">
          <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 pt-3 roomy:px-6 roomy:pt-5">
            <div className="min-w-0">
              <DialogTitle className="truncate leading-tight">
                {stock.name ?? stock.symbol}
              </DialogTitle>
              <DialogDescription className="truncate">{stock.symbol}</DialogDescription>
            </div>
            <DialogClose asChild>
              <Button variant="outline" size="icon" aria-label={m.common.close}>
                <X />
              </Button>
            </DialogClose>
          </header>
          <Suspense fallback={<Skeleton className="m-4 flex-1 roomy:m-6" aria-hidden="true" />}>
            <ChartTabs stock={stock} isExample={isExample} />
          </Suspense>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
