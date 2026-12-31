import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  state: {
    market: "us",
    sessions: 0,
    cursor: "2026-12-29",
    oldest_on: null as string | null,
    latest_on: null as string | null,
    reference_at: "2026-12-28T00:00:00Z",
    state: "loading",
  },
  dates: new Set<string>(),
  grouped: vi.fn(),
  rpc: vi.fn(),
  saved: [] as Record<string, unknown>[],
  from: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: m.from, rpc: m.rpc },
}));
vi.mock("@/lib/preselection/massive.server", () => ({
  groupedDay: m.grouped,
  referencePage: vi.fn(),
  splitPage: vi.fn(),
  splitHistory: vi.fn(),
}));
import { fillHistory } from "@/lib/preselection/history.server";
beforeEach(() => {
  m.state = {
    market: "us",
    sessions: 0,
    cursor: "2026-12-29",
    oldest_on: null,
    latest_on: null,
    reference_at: "2026-12-28T00:00:00Z",
    state: "loading",
  };
  m.dates.clear();
  m.saved.length = 0;
  m.grouped.mockReset();
  m.grouped.mockResolvedValue({ rows: [{ T: "AAA", h: 10, l: 9, c: 10, v: 1000 }] });
  m.rpc.mockImplementation((_name: string, input: { _date: string }) => {
    m.dates.add(input._date);
    m.state.sessions = m.dates.size;
    return Promise.resolve({ data: 1, error: null });
  });
  m.from.mockImplementation(() => {
    const chain: Record<string, unknown> = {};
    for (const name of ["select", "eq"]) {
      chain[name] = () => chain;
    }
    chain["single"] = () => Promise.resolve({ data: { ...m.state }, error: null });
    chain["update"] = (row: Record<string, unknown>) => {
      m.saved.push(row);
      Object.assign(m.state, row);
      return chain;
    };
    chain["then"] = (resolve: (value: unknown) => unknown) => resolve({ data: null, error: null });
    return chain;
  });
});
describe("reprise de l’historique US", () => {
  it("reprend la date suivante après une première exécution, sans relire une séance déjà validée", async () => {
    await fillHistory();
    const calls = m.grouped.mock.calls.map((c) => c[0]);
    const cursor = m.state.cursor;
    await fillHistory();
    let first = new Date(cursor);
    while ([0, 6].includes(first.getUTCDay())) first = new Date(first.getTime() - 86400000);
    expect(m.grouped.mock.calls[calls.length]?.[0]).toBe(first.toISOString().slice(0, 10));
    expect(new Set(m.grouped.mock.calls.map((c) => c[0])).size).toBe(m.grouped.mock.calls.length);
    expect(m.state.sessions).toBe(m.dates.size);
  });
  it("un échec laisse la date échouée en attente", async () => {
    m.grouped.mockRejectedValueOnce(new Error("offline"));
    await expect(fillHistory()).rejects.toThrow("offline");
    expect(m.state.cursor).toBe("2026-12-29");
    expect(m.state.sessions).toBe(0);
  });
  it("ne démarre aucune lecture avant la référence US vérifiée", async () => {
    m.state.reference_at = "";
    expect((await fillHistory()).complete).toBe(false);
    expect(m.grouped).not.toHaveBeenCalled();
  });
  it("arrête le premier remplissage à 300 séances", async () => {
    m.state.sessions = 300;
    expect((await fillHistory()).complete).toBe(true);
    expect(m.grouped).not.toHaveBeenCalled();
  });
});
