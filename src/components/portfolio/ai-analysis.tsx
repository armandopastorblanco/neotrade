import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { portfolioQuery } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { analysePortfolio } from "@/lib/portfolio.functions";
import type { PortfolioAnalysis } from "@/lib/portfolio/report";

const PARTS = ["concentration", "diversification", "losses"] as const;

export function AiAnalysis({
  analysis,
  date,
  ready,
}: {
  analysis: PortfolioAnalysis | null;
  date: string | null;
  /** Every position has a price, so the figures to comment exist. */
  ready: boolean;
}) {
  const { m } = useI18n();
  const a = m.portfolio.analysis;
  const queryClient = useQueryClient();
  const run = useServerFn(analysePortfolio);
  const { mutate, isPending, isError, data } = useMutation({
    mutationFn: () => run(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: portfolioQuery.queryKey }),
  });
  const failure = isError ? "failed" : data?.error;

  return (
    <section aria-labelledby="analyse-ia" className="rounded-xl border bg-card p-4 md:p-6">
      <h2 id="analyse-ia" className="text-lg font-semibold">
        {a.title}
      </h2>
      {analysis ? (
        <div className="mt-3 max-w-prose space-y-4" lang="fr">
          {PARTS.map((part) => (
            <div key={part}>
              <h3 className="text-sm font-medium text-primary">{a[part]}</h3>
              <p className="mt-1 leading-relaxed">{analysis[part]}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">{a.intro}</p>
      )}
      {analysis && date && (
        <p className="mt-4 text-xs text-muted-foreground">{a.note(formatDateTime(date))}</p>
      )}
      <Button
        className="mt-4"
        variant={analysis ? "outline" : "default"}
        disabled={!ready || isPending}
        onClick={() => mutate()}
      >
        <Sparkles aria-hidden="true" />
        {isPending ? a.working : analysis ? a.again : a.run}
      </Button>
      {!ready && <p className="mt-2 text-sm text-muted-foreground">{a.incomplete}</p>}
      {failure && (
        <p role="alert" className="mt-2 text-sm text-loss">
          {a[failure]}
        </p>
      )}
    </section>
  );
}
