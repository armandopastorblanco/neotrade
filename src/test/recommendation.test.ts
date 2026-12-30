import { describe, expect, it } from "vitest";

import { DEFAULT_PREFERENCES } from "@/lib/preferences";
import { blockingFilter } from "@/lib/scan/evaluate";
import type { Bar } from "@/lib/scan/indicators";
import { checkRules, readSinceMorning } from "@/lib/scan/recommendation";
import { DEFAULT_RULES, detectSignal, marketAllows } from "@/lib/scan/rules";
import { computeAlerts, limitAlerts, riskReward } from "@/lib/trading";
import { analysisSymbol, arrangeWatchlist, scoreTrend } from "@/lib/watchlist-view";

const bar = (close: number, over: Partial<Bar> = {}): Bar => ({
  date: "2026-01-01",
  high: close + 1,
  low: close - 1,
  close,
  volume: 1000,
  ...over,
});
const rising = Array.from({ length: 260 }, (_, i) => bar(100 + i * 0.5));
const dip = bar(219, { high: 220, low: 217 });
const series = {
  calme: rising,
  repli: [...rising.slice(2), dip, bar(221)],
  cassure: [...rising, bar(240, { volume: 5000 })],
  baisse: Array.from({ length: 260 }, (_, i) => bar(300 - i * 0.5)),
};
const check = (bars: Bar[], index: Bar[] | null, rules = DEFAULT_RULES) =>
  checkRules({
    bars,
    index,
    rules,
    benchmark: "S&P 500",
    earnings: { on: null, soon: false },
  });

describe("carte de recommandation", () => {
  it("donne toujours le même résultat que le scan", () => {
    const rules = [
      DEFAULT_RULES,
      { ...DEFAULT_RULES, pullback_enabled: false },
      { ...DEFAULT_RULES, breakout_enabled: false },
      { ...DEFAULT_RULES, index_filter: false },
      { ...DEFAULT_RULES, min_reward_risk: 3 },
    ];
    for (const r of rules)
      for (const bars of Object.values(series))
        for (const index of [series.calme, series.baisse, null]) {
          const { checks, paysEnough } = check(bars, index, r)!;
          const allowed = checks.index.state === "ok" || checks.index.state === "off";
          const entry = checks.pullback.state === "ok" || checks.breakout.state === "ok";
          const shown = allowed && checks.trend.state === "ok" && entry && paysEnough;
          expect(shown).toBe(marketAllows(index, r) && detectSignal(bars, r) !== null);
        }
  });

  it("calcule les niveaux indicatifs à la dernière clôture avec les réglages", () => {
    const { levels } = check(series.calme, series.calme, { ...DEFAULT_RULES, reward_multiple: 3 })!;
    expect(levels?.entry_price).toBe(series.calme.at(-1)?.close);
    expect(riskReward(levels!)).toBeCloseTo(3);
  });

  it("ne donne rien quand l'historique est trop court", () => {
    expect(check(rising.slice(-252), series.calme)).toBeNull();
  });

  it("nomme le réglage qui écarte le titre", () => {
    const facts = {
      exchange: "XPAR",
      asset_type: "action",
      industry: null,
      marketCap: null,
      figures: null,
    };
    expect(blockingFilter(facts, DEFAULT_PREFERENCES)).toBeNull();
    expect(blockingFilter(facts, { ...DEFAULT_PREFERENCES, scan_exchanges: ["XNAS"] })).toBe(
      "market",
    );
  });

  it("relit les cours une fois passé 7 h à Paris", () => {
    const at = (time: string) => new Date(`2026-03-03T${time}:00+01:00`);
    expect(readSinceMorning(at("06:30"), at("06:50"))).toBe(true);
    expect(readSinceMorning(at("06:30"), at("07:10"))).toBe(false);
    expect(readSinceMorning(at("07:05"), at("22:00"))).toBe(true);
  });
});

it("un signal attendu passe avant les autres alertes du jour", () => {
  const signal = (id: string, symbol: string) => ({
    id,
    symbol,
    exchange: "XNYS",
    published_on: "2026-03-03",
    status: "nouvelle" as const,
    asset_type: "action" as const,
    signal_type: "repli" as const,
  });
  const alerts = computeAlerts({
    opportunities: [signal("a", "KO"), signal("b", "PG")],
    awaited: [{ symbol: "PG", exchange: "XNYS" }],
    watchlist: [{ symbol: "KO", asset_type: "action" }],
    trades: [],
    holdings: [],
    capital: 1000,
    riskPercent: 1,
    maxPositions: 10,
    maxSectorPercent: 30,
  });
  const [first] = limitAlerts(alerts, { max: 1, hour: 8 }, { day: "2026-03-03", hour: 9 });
  expect(first).toMatchObject({ symbol: "PG", awaited: true });
});

describe("watchlist", () => {
  const report = (symbol: string, score: number | null, date: string) => ({
    symbol,
    name: symbol,
    score,
    previousScore: null,
    date,
  });
  const row = (id: string, latest: ReturnType<typeof report> | null) => ({
    id,
    created_at: "2026-01-01",
    report: latest,
  });
  const rows = [
    row("jamais", null),
    row("haute", report("A", 4, "2026-01-02")),
    row("basse", report("B", 2.5, "2026-01-05")),
    row("sans-note", report("C", null, "2026-01-03")),
  ];
  const ids = (...args: [Parameters<typeof arrangeWatchlist>[1], boolean, number]) =>
    arrangeWatchlist(rows, ...args).map((r) => r.id);

  it("trie par note et par date d'analyse, sans analyse en dernier", () => {
    expect(ids("score", false, 0).slice(0, 2)).toEqual(["haute", "basse"]);
    expect(ids("score", true, 0).slice(0, 2)).toEqual(["basse", "haute"]);
    expect(ids("analysis", false, 0)).toEqual(["basse", "sans-note", "haute", "jamais"]);
  });

  it("filtre sur la note minimale, borne comprise", () => {
    expect(ids("added", false, 2.5).sort()).toEqual(["basse", "haute"]);
    expect(ids("added", false, 3)).toEqual(["haute"]);
  });

  it("indique la hausse ou la baisse depuis l'analyse précédente", () => {
    expect(scoreTrend({ score: 4, previousScore: 3.5 })).toBe("up");
    expect(scoreTrend({ score: 3, previousScore: 3.5 })).toBe("down");
    expect(scoreTrend({ score: 3, previousScore: 3 })).toBeNull();
    expect(scoreTrend({ score: 3, previousScore: null })).toBeNull();
  });

  it("ne confond pas deux sociétés de même symbole sur deux marchés", () => {
    const universe = [{ symbol: "MC", name: "LVMH", exchange: "XPAR" }];
    const symbol = (name: string | null) => analysisSymbol({ symbol: "MC", name }, [], universe);
    expect(symbol("LVMH Moët Hennessy")).toBe("MC.PA");
    expect(symbol(null)).toBe("MC.PA");
    expect(symbol("Moelis & Company")).toBe("MC");
  });
});
