import type { z } from "zod";

/** Why Finnhub could not answer. Pages have a text for each. */
export type FinnhubFailure = "key" | "plan" | "limit" | "unavailable";

export class FinnhubError extends Error {
  constructor(readonly reason: FinnhubFailure) {
    super(`Finnhub: ${reason}`);
  }
}

const FAILURES: Record<number, FinnhubFailure> = { 401: "key", 403: "plan", 429: "limit" };

export async function finnhub<T>(
  path: string,
  params: Record<string, string>,
  schema: z.ZodType<T>,
): Promise<T> {
  const apiKey = process.env["FINNHUB_API_KEY"];
  if (!apiKey) throw new FinnhubError("key");
  let response: Response;
  try {
    response = await fetch(`https://finnhub.io/api/v1${path}?${new URLSearchParams(params)}`, {
      headers: { "X-Finnhub-Token": apiKey },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error("Finnhub did not answer", path, error);
    throw new FinnhubError("unavailable");
  }
  if (!response.ok) {
    const reason = FAILURES[response.status] ?? "unavailable";
    // Finnhub also answers 401 for a market that the plan does not include.
    const text = await response.text();
    throw new FinnhubError(/access to this resource/i.test(text) ? "plan" : reason);
  }
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    console.error("Unexpected Finnhub answer", path, parsed.error.issues[0]);
    throw new FinnhubError("unavailable");
  }
  return parsed.data;
}
