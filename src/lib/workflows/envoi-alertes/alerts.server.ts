import { notifyOwner } from "@lovable.dev/email-js";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { alertText } from "@/lib/alert-text";
import { parisNow } from "@/lib/format";
import { isLang } from "@/lib/i18n";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { fr } from "@/lib/i18n/fr";
import { readPreferences } from "@/lib/preferences";
import { sendPush } from "@/lib/push.server";
import { activeSales } from "@/lib/sales";
import { sectorOf, type Sector } from "@/lib/sectors";
import {
  capitalOf,
  computeAlerts,
  journalHoldings,
  limitAlerts,
  type AssetType,
  type Direction,
  type OpportunityStatus,
  type SignalType,
} from "@/lib/trading";

const MESSAGES = { fr, en, es };

/** People who chose this hour and at least one channel outside the app. */
export async function peopleToAlert(now: string): Promise<{ day: string; userIds: string[] }> {
  const { day, hour } = parisNow(new Date(now));
  const { data, error } = await supabaseAdmin
    .from("settings")
    .select("user_id")
    .eq("notification_hour", hour)
    .overlaps("notification_channels", ["email", "push"])
    .order("user_id")
    .limit(500);
  if (error) throw error;
  return { day, userIds: data.map((row) => row.user_id) };
}

export async function sendAlerts(
  userId: string,
  day: string,
  { sales = false } = {},
): Promise<{ alerts: number; email: boolean; devices: number }> {
  const [
    row,
    roles,
    opportunities,
    statuses,
    watchlist,
    trades,
    companies,
    devices,
    portfolio,
    positions,
    awaited,
    cards,
  ] = await Promise.all([
    supabaseAdmin.from("settings").select("*").eq("user_id", userId).single(),
    supabaseAdmin.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin"),
    supabaseAdmin
      .from("opportunities")
      .select("*")
      .eq("user_id", userId)
      .eq("published_on", day)
      .is("closed_on", null)
      .limit(1000),
    supabaseAdmin
      .from("opportunity_statuses")
      .select("opportunity_id, status")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1000),
    supabaseAdmin.from("watchlist").select("symbol, asset_type").eq("user_id", userId),
    supabaseAdmin
      .from("trades")
      .select("*")
      .eq("user_id", userId)
      .order("opened_on", { ascending: false })
      .limit(1000),
    supabaseAdmin
      .from("market_data")
      .select("symbol, industry")
      .not("industry", "is", null)
      .limit(1000),
    supabaseAdmin
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .eq("user_id", userId)
      .limit(20),
    supabaseAdmin
      .from("portfolio_sync")
      .select("synced_at, total_eur")
      .eq("user_id", userId)
      .maybeSingle(),
    supabaseAdmin
      .from("portfolio_positions")
      .select("sector, value_eur")
      .eq("user_id", userId)
      .limit(1000),
    supabaseAdmin
      .from("signal_alerts")
      .select("symbol, exchange")
      .eq("user_id", userId)
      .limit(1000),
    supabaseAdmin
      .from("sell_cards")
      .select("id, name, published_on, signals, answered_kinds")
      .eq("user_id", userId)
      .limit(1000),
  ]);
  for (const { error } of [
    row,
    roles,
    opportunities,
    statuses,
    watchlist,
    trades,
    companies,
    devices,
    portfolio,
    positions,
    awaited,
    cards,
  ])
    if (error) throw error;
  if (!row.data) throw new Error("These settings no longer exist.");

  const preferences = readPreferences(row.data);
  const lang = isLang(row.data.language) ? row.data.language : "fr";
  const m = MESSAGES[lang];
  const statusOf = new Map(statuses.data?.map((s) => [s.opportunity_id, s.status]));
  const signals = (opportunities.data ?? []).map((o) => ({
    ...o,
    asset_type: o.asset_type as AssetType,
    direction: o.direction as Direction,
    signal_type: o.signal_type as SignalType | null,
    status: (statusOf.get(o.id) ?? "nouvelle") as OpportunityStatus,
  }));
  const journal = (trades.data ?? []).map((t) => ({ ...t, direction: t.direction as Direction }));
  const syncedAt = portfolio.data?.synced_at;
  const total = portfolio.data?.total_eur ?? null;
  const capital = capitalOf(journal, preferences.capital, total !== null).now;
  const sectors = Object.fromEntries(
    (companies.data ?? []).flatMap((c) => {
      const sector = sectorOf(c.industry);
      return sector ? [[c.symbol, sector]] : [];
    }),
  );
  // Same choice as the dashboard: the real positions once a portfolio is imported.
  const holdings = syncedAt
    ? (positions.data ?? []).map((p) => ({
        sector: p.sector as Sector | null,
        share: total && p.value_eur !== null ? (p.value_eur / total) * 100 : null,
        date: syncedAt.slice(0, 10),
      }))
    : journalHoldings(journal, sectors, capital);
  // Nothing is sent on Sunday and Monday, so Tuesday's message covers both, Monday's sync included.
  const isTuesday = new Date(day).getUTCDay() === 2;
  const from = isTuesday
    ? new Date(Date.parse(day) - 2 * 86_400_000).toISOString().slice(0, 10)
    : day;
  const all = computeAlerts({
    opportunities: signals,
    watchlist: (watchlist.data ?? []).map((w) => ({
      ...w,
      asset_type: w.asset_type as AssetType,
    })),
    awaited: awaited.data ?? [],
    sales: sales ? activeSales(cards.data ?? []) : [],
    trades: journal,
    capital,
    riskPercent: preferences.risk_percent,
    maxPositions: preferences.max_open_positions,
    maxSectorPercent: preferences.max_sector_percent,
    holdings,
  })
    .filter((alert) => alert.date >= from && alert.date <= day)
    .map((alert) => ({ ...alert, date: day }));
  const limits = { max: preferences.max_daily_alerts, hour: preferences.notification_hour };
  const alerts = limitAlerts(all, limits, { day, hour: 24 });
  const result = { alerts: alerts.length, email: false, devices: 0 };
  if (alerts.length === 0) return result;
  const texts = alerts.map((alert) => alertText(alert, signals, m, lang));

  if (preferences.notification_channels.includes("push")) {
    const message = {
      title: m.alerts.digest(alerts.length),
      body: texts.map((t) => t.title).join("\n"),
      url: "/tableau-de-bord",
    };
    for (const device of devices.data ?? []) {
      // One device out of reach must not keep the others, or the e-mail, from being served.
      const sent = await sendPush(device, message).catch((error: unknown) => {
        console.error("A device could not be reached", error);
        return false;
      });
      if (sent) result.devices += 1;
    }
  }

  // This e-mail always goes to the project's owner, so nobody else's alerts may use it.
  if (preferences.notification_channels.includes("email") && roles.data?.length) {
    const sent = await notifyOwner(
      {
        subject: `NeoTrade : ${m.alerts.digest(alerts.length)}`,
        text: texts.map((t) => `${t.title}\n${t.detail}`).join("\n\n"),
      },
      { apiKey: process.env["LOVABLE_API_KEY"], idempotencyKey: `alertes-${userId}-${day}` },
    );
    result.email = sent.sent;
  }
  return result;
}
