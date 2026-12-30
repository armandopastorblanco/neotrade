import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useI18n, type Lang } from "@/lib/i18n";
import { tradingViewUrl } from "@/lib/tradingview";

const WIDGET_ORIGIN = "https://www.tradingview-widget.com";
const TIMEOUT_MS = 20_000;

/**
 * The official embed code of the Advanced Chart, in a page of its own: the language belongs to the
 * script, and a page can only load that script once. The widget says when it is ready, and when it
 * has nothing to show for the symbol.
 */
const embedPage = (symbol: string, lang: Lang) => `<!doctype html>
<html lang="${lang}" style="height:100%;color-scheme:dark">
<body style="height:100%;margin:0">
<script>
addEventListener("message", (event) => {
  const name = event.data && event.data.name;
  if (event.origin === "${WIDGET_ORIGIN}" && (name === "tv-widget-load" || name === "tv-widget-no-data"))
    parent.postMessage({ neotradeWidget: name }, "*");
});
</script>
<script type="module" src="https://widgets.tradingview-widget.com/w/${lang}/tv-advanced-chart.js"></script>
<tv-advanced-chart symbol="${symbol.replace(/[^A-Z0-9:._-]/g, "")}" interval="1D" theme="dark" style="display:block;height:100%"></tv-advanced-chart>
</body>
</html>`;

export function TradingViewChart({ symbol }: { symbol: string | null }) {
  const { m, lang } = useI18n();
  const t = m.chart;
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "cannotShow" | "noAnswer">("loading");

  useEffect(() => {
    setState("loading");
    const timer = setTimeout(() => setState((s) => (s === "loading" ? "noAnswer" : s)), TIMEOUT_MS);
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const name: unknown = event.data?.neotradeWidget;
      if (name === "tv-widget-load") setState((s) => (s === "loading" ? "ready" : s));
      if (name === "tv-widget-no-data") setState("cannotShow");
    };
    window.addEventListener("message", listen);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("message", listen);
    };
  }, [symbol, lang]);

  if (symbol === null) return <p className="py-6">{t.noSymbol}</p>;
  const failed = state === "cannotShow" || state === "noAnswer";
  const link = (
    <a href={tradingViewUrl(symbol)} target="_blank" rel="noreferrer">
      <ExternalLink /> {t.openTradingView}
    </a>
  );
  if (failed)
    return (
      <div className="py-6">
        <p role="alert" className="max-w-prose">
          {t[state]}
        </p>
        <Button asChild className="mt-4">
          {link}
        </Button>
      </div>
    );
  return (
    <>
      <iframe
        ref={frame}
        key={`${symbol}-${lang}`}
        title={`TradingView, ${symbol}`}
        srcDoc={embedPage(symbol, lang)}
        className="min-h-0 w-full flex-1 border-0"
      />
      <Button asChild variant="link" size="sm" className="mt-1 self-start px-0">
        {link}
      </Button>
    </>
  );
}
