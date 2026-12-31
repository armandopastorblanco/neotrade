import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  quote: vi.fn(),
  rate: vi.fn(),
  updates: [] as { table: string; row: Record<string, unknown> }[],
  from: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("@/lib/yahoo.server", () => ({
  readQuote: mocks.quote,
  readHistory: vi.fn(),
  readProfile: vi.fn(),
}));
vi.mock("@/lib/exchange-rate", () => ({ readExchangeRate: mocks.rate }));
vi.mock("@/lib/finnhub.server", () => ({
  finnhub: vi.fn().mockRejectedValue(new Error("offline")),
}));
import { refreshHeldQuotes } from "@/lib/portfolio/sync.server";
beforeEach(() => {
  mocks.updates.length = 0;
  mocks.quote.mockReset();
  mocks.rate.mockReset();
  mocks.rate.mockResolvedValue(1.1);
  mocks.from.mockImplementation((table: string) => {
    let mode = "read",
      page = 0;
    const chain: Record<string, unknown> = {};
    for (const name of ["select", "eq", "order", "range", "limit", "maybeSingle", "single"]) {
      chain[name] = (...args: unknown[]) => {
        if (name === "range") page = Number(args[0]);
        return chain;
      };
    }
    for (const name of ["upsert", "update"]) {
      chain[name] = (row: Record<string, unknown>) => {
        mode = "write";
        mocks.updates.push({ table, row });
        return chain;
      };
    }
    chain["then"] = (resolve: (value: unknown) => unknown) =>
      resolve({
        error: null,
        data:
          mode === "write"
            ? null
            : table === "portfolio_movements"
              ? page
                ? []
                : [
                    {
                      id: "buy",
                      ticker: "AAA",
                      kind: "achat",
                      type: "BUY",
                      quantity: 10,
                      price: 10,
                      amount: 100,
                      currency: "EUR",
                      fx_rate: 1,
                      occurred_at: "2025-01-01T10:00:00Z",
                      issues: [],
                      source: "csv",
                    },
                  ]
              : table === "ticker_mapping"
                ? [
                    {
                      ticker: "AAA",
                      currency: "EUR",
                      symbol: "AAA.PA",
                      last_price: 11,
                      priced_at: "2025-01-01T10:00:00Z",
                      closes: [],
                    },
                  ]
                : null,
      });
    return chain;
  });
});
describe("actualisation des cours sans import", () => {
  it("relit un cours même récent et conserve son heure de cotation", async () => {
    mocks.quote.mockResolvedValue({
      price: 12,
      currency: "EUR",
      pricedAt: "2026-12-31T10:00:00Z",
      marketOpen: true,
      splits: [],
    });
    const result = await refreshHeldQuotes("owner", { value: false });
    expect(mocks.quote).toHaveBeenCalledWith("AAA.PA");
    expect(result.updated).toBe(1);
    expect(mocks.updates.find((r) => r.table === "ticker_mapping")?.row).toMatchObject({
      last_price: 12,
      priced_at: "2026-12-31T10:00:00Z",
      quote_failed: false,
    });
    expect(mocks.from).not.toHaveBeenCalledWith("portfolio_sheets");
    expect(mocks.from).not.toHaveBeenCalledWith("sell_cards");
  });
  it("une lecture échouée ne remplace pas l’ancien prix par zéro", async () => {
    mocks.quote.mockResolvedValue(null);
    const result = await refreshHeldQuotes("owner", { value: false });
    expect(result.failed).toEqual(["AAA"]);
    const row = mocks.updates.find((r) => r.table === "ticker_mapping")?.row;
    expect(row?.["quote_failed"]).toBe(true);
    expect(row).not.toHaveProperty("last_price");
    expect(row).not.toHaveProperty("priced_at");
  });
  it("une devise différente est refusée", async () => {
    mocks.quote.mockResolvedValue({
      price: 12,
      currency: "USD",
      pricedAt: "2026-12-31T10:00:00Z",
      splits: [],
    });
    expect((await refreshHeldQuotes("owner", { value: false })).failed).toEqual(["AAA"]);
  });
  it("un taux indisponible conserve le dernier taux et figure dans le rapport", async () => {
    mocks.quote.mockResolvedValue(null);
    mocks.rate.mockResolvedValue(null);
    const r = await refreshHeldQuotes("owner", { value: false });
    expect(r.rateUpdated).toBe(false);
    expect(mocks.updates.find((r) => r.table === "portfolio_sync")?.row).not.toHaveProperty(
      "usd_rate",
    );
  });
});

import { quoteDistance } from "@/lib/portfolio/quote-levels";
describe("distances de valorisation", () => {
  it("recalcule les distances sur le cours actualisé", () => {
    expect(quoteDistance(100, 90)).toBeCloseTo(-10);
    expect(quoteDistance(100, 120)).toBeCloseTo(20);
    expect(quoteDistance(120, 90)).toBe(-25);
  });
  it("ne transforme pas un cours ou un niveau manquant en zéro", () => {
    expect(quoteDistance(null, 90)).toBeNull();
    expect(quoteDistance(100, null)).toBeNull();
    expect(quoteDistance(0, 90)).toBeNull();
  });
});
