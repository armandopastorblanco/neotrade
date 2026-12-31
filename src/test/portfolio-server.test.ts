import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeCsv } from "@/lib/portfolio/import.server";
import { downloadSheet, readSheetLink } from "@/lib/portfolio/sheet.server";
import { parseMovements, MissingColumns } from "@/lib/portfolio/parse";
afterEach(() => {
  vi.unstubAllGlobals();
});
const SHEET = { sheet_id: "abcdefghijklmnopqrstuv", tab_id: "1630023820" };

describe("lecture seule du Sheet", () => {
  it("utilise uniquement l’export CSV côté serveur, jamais gviz", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response("csv", { headers: { "content-type": "text/csv" } }));
    vi.stubGlobal("fetch", fetch);
    expect(new TextDecoder().decode(await downloadSheet(SHEET))).toBe("csv");
    expect(fetch.mock.calls[0]?.[0]).toBe(
      "https://docs.google.com/spreadsheets/d/abcdefghijklmnopqrstuv/export?format=csv&gid=1630023820",
    );
    expect(fetch.mock.calls[0]?.[1]).not.toHaveProperty("method");
  });
  it("refuse une page de connexion même si Google répond 200", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("<html>login</html>", { headers: { "content-type": "text/html" } }),
        ),
    );
    await expect(downloadSheet(SHEET)).rejects.toMatchObject({ reason: "access" });
  });
  it("refuse un CSV sans les colonnes requises avant tout import", () => {
    expect(() => parseMovements("Date,Ticker\n2026-01-01,X")).toThrow(MissingColumns);
  });
});

describe("lien du Sheet et fichier déposé", () => {
  it("lit l'identifiant et l'onglet du lien, et refuse toute autre adresse", () => {
    const id = "abcdefghijklmnopqrstuv";
    expect(
      readSheetLink(`https://docs.google.com/spreadsheets/d/${id}/edit?gid=12#gid=12`),
    ).toEqual({
      sheet_id: id,
      tab_id: "12",
    });
    expect(readSheetLink(`https://docs.google.com/spreadsheets/d/${id}/edit`)?.tab_id).toBeNull();
    for (const link of [
      `https://evil.example/spreadsheets/d/${id}/edit`,
      `http://docs.google.com/spreadsheets/d/${id}`,
      `https://docs.google.com/document/d/${id}/edit`,
    ])
      expect(readSheetLink(link)).toBeNull();
  });

  it("refuse ce qui n'est pas du texte CSV et ce qui dépasse 5 Mo", () => {
    const bytes = (text: string) => new TextEncoder().encode(text);
    const reason = (content: Uint8Array) => {
      try {
        decodeCsv(content);
        return null;
      } catch (error) {
        return (error as { reason: string }).reason;
      }
    };
    expect(reason(bytes("Date;Type\n1;2"))).toBeNull();
    expect(reason(bytes("PK\u0003\u0004\u0000\u0000"))).toBe("text");
    expect(reason(bytes("%PDF-1.7\na,b"))).toBe("text");
    expect(reason(bytes("<html><a,b>"))).toBe("text");
    expect(reason(bytes("un simple texte"))).toBe("text");
    expect(reason(new Uint8Array(5 * 1024 * 1024 + 1).fill(65))).toBe("large");
    // Excel's old Windows alphabet.
    expect(decodeCsv(new Uint8Array([68, 233, 59, 97]))).toBe("Dé;a");
  });
});
