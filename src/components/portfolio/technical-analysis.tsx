import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw, ShieldPlus, Sparkles } from "lucide-react";
import { useState, type ReactNode } from "react";

import { OrderButton } from "@/components/orders/order-button";
import { PositionLevel } from "@/components/portfolio/position-level";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate, formatDateTime, formatNumber, formatPercent, formatPrice } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { ValuedPosition } from "@/lib/portfolio/compute";
import { analyseTechnique } from "@/lib/technical-analysis.functions";
import type { TechnicalAnalysis, TechnicalVerdict } from "@/lib/technical-analysis";

const PARTS = ["situation", "levels", "performance", "strength", "watch"] as const;
const PERIODS = ["1", "3", "6", "12"] as const;
const RELATIVE_PERIODS = ["3", "6", "12"] as const;

const VERDICT_STYLE: Record<TechnicalVerdict, string> = {
  vendre: "border-loss/40 bg-loss/10 text-loss",
  alleger: "border-loss/40 bg-loss/10 text-loss",
  renforcer: "border-gain/40 bg-gain/10 text-gain",
  conserver: "border-gain/40 bg-gain/10 text-gain",
  surveiller: "border-border bg-muted text-muted-foreground",
};

function CommentBlocks({ analysis }: { analysis: TechnicalAnalysis }) {
  const { m } = useI18n();
  const t = m.technical;
  if (!analysis.comment) return <p className="text-sm text-muted-foreground">{t.aiUnavailable}</p>;
  return (
    <div className="space-y-4" lang={analysis.language}>
      {PARTS.map((part) => (
        <section key={part}>
          <h3 className="text-sm font-semibold text-primary">{t.parts[part]}</h3>
          <p className="mt-1 whitespace-pre-line text-sm leading-relaxed">{analysis.comment![part]}</p>
        </section>
      ))}
    </div>
  );
}

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border bg-background/40 p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm font-medium">{children}</dd>
    </div>
  );
}

function Indicators({ analysis }: { analysis: TechnicalAnalysis }) {
  const { m } = useI18n();
  const t = m.technical;
  const f = analysis.figures;
  const price = (value: number | null) => (value === null ? t.notAvailable : formatPrice(value, f.currency));
  const percent = (value: number | null) => (value === null ? t.notAvailable : formatPercent(value, true));
  const number = (value: number | null) => (value === null ? t.notAvailable : formatNumber(value));
  const position = f.position;
  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-2 text-sm font-semibold">{t.groups.trend}</h3>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Metric label={t.indicators.close}>{price(f.close)}</Metric>
          <Metric label={t.indicators.mm50}>{price(f.shortAverage)}</Metric>
          <Metric label={t.indicators.mm200}>{price(f.longAverage)}</Metric>
          <Metric label={t.indicators.shortGap}>{percent(f.shortGap)}</Metric>
          <Metric label={t.indicators.longGap}>{percent(f.longGap)}</Metric>
          <Metric label={t.indicators.longSlope}>{percent(f.longSlope20)}</Metric>
          <Metric label={t.indicators.rsi}>{number(f.rsi14)}</Metric>
        </dl>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-semibold">{t.groups.performance}</h3>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {PERIODS.map((period) => (
            <Metric key={period} label={`${t.indicators.performance} · ${t.periods[period]}`}>
              {percent(f.performance[period])}
            </Metric>
          ))}
          {RELATIVE_PERIODS.map((period) => (
            <Metric key={period} label={`${t.indicators.relative} · ${t.periods[period]}`}>
              {percent(f.relative[period])}
            </Metric>
          ))}
        </dl>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-semibold">{t.groups.levels}</h3>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Metric label={t.indicators.high52}>{price(f.high52)}</Metric>
          <Metric label={t.indicators.low52}>{price(f.low52)}</Metric>
          <Metric label={t.indicators.support20}>{price(f.support20)}</Metric>
          <Metric label={t.indicators.support60}>{price(f.support60)}</Metric>
          <Metric label={t.indicators.resistance20}>{price(f.resistance20)}</Metric>
          <Metric label={t.indicators.resistance60}>{price(f.resistance60)}</Metric>
          <Metric label={t.indicators.atr}>{price(f.atr14)}</Metric>
          <Metric label={t.indicators.atrPercent}>{percent(f.atrPercent)}</Metric>
          <Metric label={t.indicators.volume}>{number(f.volume)}</Metric>
          <Metric label={t.indicators.volumeRatio}>
            {f.volumeRatio === null ? t.notAvailable : `${formatNumber(f.volumeRatio)} ×`}
          </Metric>
        </dl>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-semibold">{t.groups.position}</h3>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Metric label={t.indicators.cost}>{price(position.averageCost)}</Metric>
          <Metric label={t.indicators.gain}>{percent(position.gainPercent)}</Metric>
          <Metric label={t.indicators.weight}>{percent(position.weightPercent)}</Metric>
          <Metric label={t.indicators.stop}>{price(position.stop)}</Metric>
          <Metric label={t.indicators.stopKind}>
            {position.stopKind === null ? t.notAvailable : t.stopKinds[position.stopKind]}
          </Metric>
          <Metric label={t.indicators.stopDistance}>{percent(position.stopDistancePercent)}</Metric>
          <Metric label={t.indicators.target}>{price(position.target)}</Metric>
          <Metric label={t.indicators.buySignal}>
            {position.activeBuySignal === null ? t.notAvailable : m.opportunities.signal[position.activeBuySignal]}
          </Metric>
          <Metric label={t.indicators.earnings}>
            {position.nextEarningsOn === null ? t.notAvailable : formatDate(position.nextEarningsOn)}
          </Metric>
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">
          {position.sellSignals.length === 0
            ? t.noSellSignals
            : `${t.indicators.sellSignals} : ${position.sellSignals.map((kind) => m.sales.signal[kind]).join(", ")}`}
        </p>
      </section>
    </div>
  );
}

function History({ history }: { history: TechnicalAnalysis[] }) {
  const { m } = useI18n();
  const t = m.technical;
  if (history.length === 0) return <p className="text-sm text-muted-foreground">{t.historyEmpty}</p>;
  return (
    <div className="space-y-3">
      {history.map((analysis) => (
        <details key={analysis.id} className="rounded-lg border p-3">
          <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
            <span>{formatDateTime(analysis.created_at)}</span>
            <Badge variant="outline" className={VERDICT_STYLE[analysis.verdict]}>
              {t.verdict[analysis.verdict]}
            </Badge>
            <span className="text-muted-foreground">{t.settingsVersion(analysis.settings_version)}</span>
          </summary>
          <div className="mt-4 border-t pt-4">
            <CommentBlocks analysis={analysis} />
          </div>
        </details>
      ))}
    </div>
  );
}

/** A complete, deterministic reading of one held stock, with an optional AI explanation. */
export function TechnicalAnalysisButton({
  position,
  name,
  stop,
}: {
  position: ValuedPosition;
  name: string;
  stop: number | null;
}) {
  const { m, lang } = useI18n();
  const t = m.technical;
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof analyseTechnique>> | null>(null);
  const [tab, setTab] = useState("synthese");
  const run = useServerFn(analyseTechnique);
  const analysisMutation = useMutation({
    mutationFn: () => run({ data: { ticker: position.ticker, currency: position.currency, language: lang } }),
    onSuccess: (data) => {
      setResult(data);
      setTab("synthese");
    },
  });
  const analysis = result?.state === "ready" ? result.analysis : (result?.history[0] ?? null);
  const figures = analysis?.figures;
  const canApplyStop = figures?.position.stop != null && figures.position.stop < figures.close;
  const orderDirection = analysis?.verdict === "renforcer" ? "achat" : "vente";

  function changeOpen(next: boolean) {
    setOpen(next);
    if (next && result === null && !analysisMutation.isPending) analysisMutation.mutate();
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={t.openFor(name)}
        onClick={() => changeOpen(true)}
      >
        <Sparkles /> {t.open}
      </Button>
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="leading-tight">{t.title(name)}</DialogTitle>
            <DialogDescription>{t.intro}</DialogDescription>
          </DialogHeader>
          {analysisMutation.isPending && (
            <p role="status" className="rounded-lg border bg-muted/40 p-4 text-sm">
              {t.loading}
            </p>
          )}
          {analysisMutation.isError && (
            <p role="alert" className="text-sm text-loss">
              {t.failed}
            </p>
          )}
          {result?.state === "unavailable" && (
            <p role="alert" className="text-sm text-muted-foreground">
              {t.unavailable}
            </p>
          )}
          {analysis && (
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="synthese">{t.tabs.synthese}</TabsTrigger>
                <TabsTrigger value="indicateurs">{t.tabs.indicateurs}</TabsTrigger>
                <TabsTrigger value="historique">{t.tabs.historique}</TabsTrigger>
              </TabsList>
              <TabsContent value="synthese" className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className={VERDICT_STYLE[analysis.verdict]}>
                    {t.verdict[analysis.verdict]}
                  </Badge>
                  <span className="text-sm text-muted-foreground">{t.reason[analysis.rule]}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t.closeOn(formatDate(analysis.figures.closeOn))} · {t.settingsVersion(analysis.settings_version)}
                </p>
                <CommentBlocks analysis={analysis} />
                {(analysis.verdict === "vendre" ||
                  analysis.verdict === "alleger" ||
                  analysis.verdict === "renforcer") && (
                  <div className="flex flex-wrap gap-2 border-t pt-4">
                    <OrderButton
                      size="sm"
                      primary
                      draft={{
                        symbol: analysis.symbol,
                        name: analysis.name,
                        currency: analysis.currency,
                        ticker: analysis.ticker,
                        direction: orderDirection,
                        price: analysis.figures.close,
                        ...(analysis.figures.position.stop !== null && {
                          levels: {
                            price: analysis.figures.close,
                            stop: analysis.figures.position.stop,
                            target: analysis.figures.position.target,
                          },
                        }),
                        earningsOn: analysis.figures.position.nextEarningsOn,
                      }}
                    />
                    <PositionLevel
                      kind="stop"
                      position={position}
                      name={name}
                      value={stop}
                      suggested={analysis.figures.position.stop}
                      trigger={
                        <Button type="button" variant="outline" size="sm" disabled={!canApplyStop}>
                          <ShieldPlus /> {t.applyStop}
                        </Button>
                      }
                    />
                  </div>
                )}
              </TabsContent>
              <TabsContent value="indicateurs">
                <Indicators analysis={analysis} />
              </TabsContent>
              <TabsContent value="historique">
                <History history={result?.history ?? [analysis]} />
              </TabsContent>
            </Tabs>
          )}
          {result !== null && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="justify-self-start"
              disabled={analysisMutation.isPending}
              onClick={() => analysisMutation.mutate()}
            >
              <RefreshCw /> {t.again}
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
