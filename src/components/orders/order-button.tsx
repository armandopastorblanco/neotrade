import { ClipboardPen } from "lucide-react";
import { useState } from "react";

import { OrderDialog, type OrderDraft } from "@/components/orders/order-dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

/** Opens the ticket of an order the owner types at the broker. */
export function OrderButton({
  draft,
  size = "default",
  primary = false,
}: {
  draft: OrderDraft;
  size?: "default" | "sm";
  primary?: boolean;
}) {
  const { m } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant={primary ? "default" : "outline"}
        size={size}
        aria-label={m.orders.prepareFor(draft.name)}
        onClick={() => setOpen(true)}
      >
        <ClipboardPen /> {m.orders.prepare}
      </Button>
      <OrderDialog draft={draft} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
