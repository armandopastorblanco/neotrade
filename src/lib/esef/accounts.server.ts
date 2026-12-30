import { z } from "zod";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { AnnualYear } from "@/lib/annual-figures";
import { EsefUnavailable, readEsefAccounts, type EsefAccounts } from "@/lib/esef/esef.server";

const DAY = 86_400_000;
const KEEP_DAYS = 90;

const amount = z.number().nullable();
const yearsSchema: z.ZodType<AnnualYear[]> = z.array(
  z.object({
    end: z.string(),
    revenue: amount,
    netIncome: amount,
    equity: amount,
    debt: amount,
    cash: amount,
    operatingIncome: amount,
    depreciation: amount,
    dividends: amount,
    shares: amount,
  }),
);

/**
 * Accounts of a company, read again on the site every 90 days only: the reports are heavy, they
 * change once a year, and the site is often unreachable. Everyone shares them, as they are public.
 */
export async function loadAccounts(lei: string): Promise<EsefAccounts | null> {
  const { data: row, error } = await supabaseAdmin
    .from("annual_accounts")
    .select("*")
    .eq("lei", lei)
    .maybeSingle();
  if (error) throw error;
  const years = yearsSchema.safeParse(row?.years);
  const saved =
    row && years.success ? { currency: row.currency, years: years.data, url: row.url } : null;
  if (saved && Date.parse(row?.read_again_at ?? "") > Date.now())
    return { ...saved, complete: true };

  let accounts: EsefAccounts | null;
  try {
    accounts = await readEsefAccounts(lei);
  } catch (failure) {
    // Official accounts a little old are still better than another source.
    if (failure instanceof EsefUnavailable && saved) return { ...saved, complete: false };
    throw failure;
  }
  if (!accounts) return null;
  const now = Date.now();
  const { error: saveError } = await supabaseAdmin.from("annual_accounts").upsert({
    lei,
    currency: accounts.currency,
    years: accounts.years.map((y) => ({ ...y })),
    url: accounts.url,
    read_at: new Date(now).toISOString(),
    read_again_at: new Date(now + (accounts.complete ? KEEP_DAYS : 1) * DAY).toISOString(),
  });
  if (saveError) throw saveError;
  return accounts;
}
