import type { Tables } from "@/integrations/supabase/types";
import { formatPercent } from "@/lib/format";
import type { Lang, Messages } from "@/lib/i18n";
import type { Alert, Direction } from "@/lib/trading";

type Texts = Pick<
  Tables<"opportunities">,
  "thesis" | "thesis_en" | "thesis_es" | "horizon" | "horizon_en" | "horizon_es"
>;

/** Thesis and horizon in one language, or in French when not translated. */
export function opportunityText(o: Texts, lang: Lang): { thesis: string; horizon: string } {
  if (lang === "en") return { thesis: o.thesis_en ?? o.thesis, horizon: o.horizon_en ?? o.horizon };
  if (lang === "es") return { thesis: o.thesis_es ?? o.thesis, horizon: o.horizon_es ?? o.horizon };
  return { thesis: o.thesis, horizon: o.horizon };
}

/** The same words on the dashboard, in the e-mail and in the phone notification. */
export function alertText(
  alert: Alert,
  opportunities: (Texts & { id: string; direction: Direction })[],
  m: Messages,
  lang: Lang,
): { title: string; detail: string } {
  switch (alert.kind) {
    case "opportunite": {
      const match = opportunities.find((o) => o.id === alert.opportunityId);
      const write = alert.awaited
        ? m.alerts.awaitedDetail
        : alert.watched
          ? m.alerts.opportunityDetail
          : m.alerts.signalDetail;
      return {
        title: m.alerts.opportunity(alert.symbol),
        detail: match ? write(match.direction, opportunityText(match, lang).horizon) : "",
      };
    }
    case "vente":
      return {
        title: m.alerts.sale(alert.symbol),
        detail: m.alerts.saleDetail(
          m.sales.category[alert.category],
          alert.signals.map((kind) => m.sales.signal[kind].toLowerCase()).join(", "),
        ),
      };
    case "stop":
      return { title: m.alerts.noStop(alert.symbol), detail: m.alerts.noStopDetail };
    case "risque":
      return {
        title: m.alerts.risk(alert.symbol, formatPercent(alert.share)),
        detail: m.alerts.riskDetail(formatPercent(alert.limit)),
      };
    case "serie":
      return { title: m.alerts.streak(alert.count), detail: m.alerts.streakDetail };
    case "positions":
      return {
        title: m.alerts.positions(alert.count),
        detail: m.alerts.positionsDetail(alert.limit),
      };
    case "secteur":
      return {
        title: m.alerts.sector(m.sectors[alert.sector], formatPercent(alert.share)),
        detail: m.alerts.sectorDetail(formatPercent(alert.limit)),
      };
  }
}
