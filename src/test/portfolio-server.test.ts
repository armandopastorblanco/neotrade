import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadSheet } from "@/lib/portfolio/sheet.server";
import { parseMovements, MissingColumns } from "@/lib/portfolio/parse";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe("lecture seule du Sheet", () => {
  it("utilise uniquement l’export CSV côté serveur, jamais gviz", async () => {
    vi.stubEnv("GOOGLE_SHEET_ID", "test-id");
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response("csv", { headers: { "content-type": "text/csv" } }));
    vi.stubGlobal("fetch", fetch);
    expect(await downloadSheet()).toBe("csv");
    expect(fetch.mock.calls[0]?.[0]).toBe(
      "https://docs.google.com/spreadsheets/d/test-id/export?format=csv&gid=1630023820",
    );
    expect(fetch.mock.calls[0]?.[1]).not.toHaveProperty("method");
  });
  it("refuse une page de connexion même si Google répond 200", async () => {
    vi.stubEnv("GOOGLE_SHEET_ID", "test-id");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("<html>login</html>", { headers: { "content-type": "text/html" } }),
        ),
    );
    await expect(downloadSheet()).rejects.toMatchObject({ reason: "access" });
  });
  it("refuse un CSV sans les colonnes requises avant tout import", () => {
    expect(() => parseMovements("Date,Ticker\n2026-01-01,X")).toThrow(MissingColumns);
  });
});
