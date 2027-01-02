import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ bars: vi.fn(), updates: [] as string[] }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const name of ["select", "eq", "not", "is", "upsert"]) chain[name] = () => chain;
      chain["update"] = () => ({
        eq: (_column: string, id: string) => {
          m.updates.push(`${table}:${id}`);
          return Promise.resolve({ error: null });
        },
      });
      chain["then"] = (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null });
      return chain;
    },
  },
}));
vi.mock("@/lib/scan/daily-bars.server", () => ({ fetchDailyBars: m.bars }));

import { TwelveDataStopped } from "@/lib/scan/twelve-data.server";
import { describe as describeFailure, scanBatch } from "@/lib/workflows/scan-bourse/scan.server";

const LISTED = "f5560c16-6fed-49df-a593-5fca5c67a834";
const stock = (id: string, symbol: string) => ({
  id,
  symbol,
  name: symbol,
  exchange: "XNAS",
  currency: "USD",
  benchmark: "S&P 500",
  asset_type: "etf",
  lei: null,
});
const scan = { day: "2027-01-02", days: 280, people: [], readable: [] };
const run = async (...stocks: ReturnType<typeof stock>[]) => {
  const result = scanBatch({ id: "batch", stocks }, scan).then(
    (value) => ({ value, failure: null }),
    (failure: unknown) => ({ value: null, failure }),
  );
  await vi.runAllTimersAsync();
  return result;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("TWELVE_DATA_API_KEY", "test");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  m.updates.length = 0;
  m.bars.mockReset().mockResolvedValue({
    bars: [{ date: "2027-01-01", high: 2, low: 1, close: 2, volume: 1 }],
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("lot du scan", () => {
  it("décrit lisiblement une Error et une erreur de base de données", () => {
    expect(describeFailure(new Error("hors ligne"))).toBe("hors ligne");
    const text = describeFailure({ code: "22P02", message: "invalid uuid" });
    expect(text).toContain("22P02");
    expect(text).toContain("invalid uuid");
  });

  it("n'écrit pas dans universe pour un candidat hors de la liste", async () => {
    const { value } = await run(stock("candidate-XNAS-TEST", "TEST"), stock(LISTED, "AAA"));
    expect(value).toEqual({ read: 2, signals: 0, failures: [] });
    expect(m.updates).toEqual([`universe:${LISTED}`]);
  });

  it("passe au titre suivant quand un titre échoue", async () => {
    m.bars.mockRejectedValueOnce({ code: "22P02", message: "invalid uuid" });
    const { value } = await run(stock("held-XNAS-BAD", "BAD"), stock(LISTED, "AAA"));
    expect(value?.read).toBe(1);
    expect(value?.failures).toHaveLength(1);
    expect(value?.failures[0]).toContain("XNAS:BAD");
    expect(m.updates).toEqual([`universe:${LISTED}`]);
  });

  it("arrête le lot quand Twelve Data refuse la clé ou les crédits", async () => {
    const stopped = new TwelveDataStopped("limit");
    m.bars.mockRejectedValueOnce(stopped);
    const { failure } = await run(stock(LISTED, "AAA"), stock("held-XNAS-BBB", "BBB"));
    expect(failure).toBe(stopped);
    expect(m.bars).toHaveBeenCalledTimes(1);
  });
});
