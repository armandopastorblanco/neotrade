import { Copy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { getMessages, useI18n } from "@/lib/i18n";

export async function copyText(text: string) {
  const texts = getMessages().orders;
  try {
    await navigator.clipboard.writeText(text);
    toast.success(texts.copied);
  } catch {
    toast.error(texts.copyFailed); // The browser can refuse the clipboard.
  }
}

export function CopyButton({
  label,
  text,
  className,
}: {
  label: string;
  text: string;
  className?: string;
}) {
  const { m } = useI18n();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className={className}
      disabled={!text}
      aria-label={m.orders.copy(label)}
      title={m.orders.copy(label)}
      onClick={() => void copyText(text)}
    >
      <Copy className="text-muted-foreground" />
    </Button>
  );
}
