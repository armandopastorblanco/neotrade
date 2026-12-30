import { describe, expect, it } from "vitest";

import { filterSnapshotsByRange, isChartRange } from "@/lib/portfolio/chart-range";

const NOW = new Date("2026-12-30T15:21:00Z");
const points = (...days: string[]) => days.map((week_on) => ({ week_on }));

describe("périodes de la courbe du portefeuille", () => {
  it("conserve tout l'historique en années", () => {
    const snapshots = points("2020-01-06", "2025-01-06", "2026-12-28");
    expect(filterSnapshotsByRange(snapshots, "annees", NOW)).toEqual(snapshots);
  });

  it("garde les 24 derniers mois, borne comprise", () => {
    expect(
      filterSnapshotsByRange(
        points("2024-12-29", "2024-12-30", "2025-12-29", "2026-12-28"),
        "mois",
        NOW,
      ).map((point) => point.week_on),
    ).toEqual(["2024-12-30", "2025-12-29", "2026-12-28"]);
  });

  it("garde les 90 derniers jours, borne comprise", () => {
    expect(
      filterSnapshotsByRange(
        points("2026-09-30", "2026-10-01", "2026-11-02", "2026-12-28"),
        "jours",
        NOW,
      ).map((point) => point.week_on),
    ).toEqual(["2026-10-01", "2026-11-02", "2026-12-28"]);
  });

  it("refuse une période inconnue dans l'adresse", () => {
    expect(isChartRange("annees")).toBe(true);
    expect(isChartRange("inconnue")).toBe(false);
  });
});
