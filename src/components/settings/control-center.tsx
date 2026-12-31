import { useMutation, useQueryClient, useSuspenseQueries } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BellRing,
  ChartNoAxesColumn,
  Globe,
  HandCoins,
  RotateCcw,
  Scale,
  Shield,
  Signal,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FieldError } from "@/components/fields";
import { NumberSetting } from "@/components/number-setting";
import { GridFields, gridIsValid } from "@/components/settings/grid-fields";
import { PreviewDialog } from "@/components/settings/preview-dialog";
import { PushDevice } from "@/components/settings/push-device";
import { CollapsibleGroup, Section, SliderField, SwitchRow } from "@/components/settings/section";
import { Stars } from "@/components/stars";
import { Accordion } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  chartKey,
  holdingsQuery,
  isAdminQuery,
  opportunitiesQuery,
  salesQuery,
  saveSettings,
  settingsQuery,
  universeQuery,
} from "@/lib/data";
import { formatNumber, formatPercent } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import {
  applyProfile,
  changedFields,
  CHANNELS,
  EXCHANGE_CODES,
  HOURS,
  isWhole,
  LIMITS,
  preferencesSchema,
  PROFILES,
  resetPreferences,
  SCAN_TYPES,
  toggled,
  type NumberKey,
  type Preferences,
} from "@/lib/preferences";
import { SALE_KINDS, type SaleKind } from "@/lib/sales";
import { checkSalesNow } from "@/lib/sales.functions";
import { EXCHANGES } from "@/lib/scan/exchanges";
import { SECTORS } from "@/lib/sectors";
import { CURRENCIES } from "@/lib/trading";
import { cn } from "@/lib/utils";

const ADVANCED: NumberKey[] = [
  "earnings_days",
  "long_average_days",
  "short_average_days",
  "pullback_days",
  "pullback_percent",
  "breakout_days",
  "volume_days",
  "atr_days",
];
const FIELDS: Record<string, (keyof Preferences)[]> = {
  risk: [
    "capital",
    "calculator_capital",
    "risk_percent",
    "max_open_positions",
    "max_sector_percent",
  ],
  reward: ["min_reward_risk", "reward_multiple", "atr_multiple"],
  markets: [
    "scan_exchanges",
    "preselection_min_price",
    "preselection_us_liquidity",
    "preselection_europe_liquidity",
    "preselection_distance_percent",
    "preselection_us_limit",
    "preselection_europe_limit",
  ],
  signals: ["volume_threshold", "min_market_cap", ...ADVANCED],
  sales: [
    "trailing_atr_multiple",
    "sell_valuation_stars",
    "sell_gain_percent",
    "sell_weight_percent",
    "sell_star_drop",
    "sell_min_stars",
    "analysis_rsi_threshold",
    "analysis_extension_percent",
  ],
  fundamental: ["min_stars", "fundamental_grid"],
  notifications: ["max_daily_alerts"],
};
/** Each sell signal, with its switch and its own limits. */
const SALE_FIELDS: Record<SaleKind, { on: SaleSwitch; limits: NumberKey[] }> = {
  stop: { on: "sell_stop_enabled", limits: ["trailing_atr_multiple"] },
  target: { on: "sell_target_enabled", limits: [] },
  trend: { on: "sell_trend_enabled", limits: [] },
  valuation: {
    on: "sell_valuation_enabled",
    limits: ["sell_valuation_stars", "sell_gain_percent"],
  },
  weight: { on: "sell_weight_enabled", limits: ["sell_weight_percent"] },
  fundamentals: { on: "sell_fundamentals_enabled", limits: ["sell_star_drop", "sell_min_stars"] },
};
type SaleSwitch = Extract<keyof Preferences, `sell_${string}_enabled`>;
const REGIONS = [
  { label: "us", codes: EXCHANGE_CODES.filter((c) => EXCHANGES[c]?.currency === "USD") },
  { label: "europe", codes: EXCHANGE_CODES.filter((c) => EXCHANGES[c]?.currency === "EUR") },
] as const;

/** Fields the form cannot save as they are. */
function invalidFields(draft: Preferences): Set<PropertyKey> {
  const parsed = preferencesSchema.safeParse(draft);
  const fields = new Set(parsed.success ? [] : parsed.error.issues.map((i) => i.path[0] ?? ""));
  if (!gridIsValid(draft.fundamental_grid)) fields.add("fundamental_grid");
  return fields;
}

export function ControlCenter() {
  const { m } = useI18n();
  const c = m.control;
  const [{ data: settings }, { data: universe }, { data: isAdmin }, { data: held }] =
    useSuspenseQueries({ queries: [settingsQuery, universeQuery, isAdminQuery, holdingsQuery] });
  /** The sync writes the capital, in euros, so nobody types it. */
  const fromPortfolio = held.totalEur !== null;
  const queryClient = useQueryClient();
  /** `round` changes when all values are replaced at once, so that number fields show them. */
  const [form, setForm] = useState<{ base: Preferences; draft: Preferences; round: number }>({
    base: settings,
    draft: settings,
    round: 0,
  });
  const [checked, setChecked] = useState(false);
  const [opened, setOpened] = useState<string[]>(["risk"]);
  const [previewing, setPreviewing] = useState(false);
  const checkSales = useServerFn(checkSalesNow);
  const { base, draft, round } = form;
  const changes = changedFields(base, draft);
  const invalid = invalidFields(draft);
  const profile = PROFILES.find((p) => changedFields(applyProfile(draft, p), draft).length === 0);

  const set = (next: Partial<Preferences>) =>
    setForm((f) => ({ ...f, draft: { ...f.draft, ...next } }));
  const replace = (next: Preferences) => {
    setForm((f) => ({ ...f, draft: next, round: f.round + 1 }));
    setChecked(false);
  };

  const save = useMutation({
    mutationFn: saveSettings,
    onSuccess: async (_, { before, after }) => {
      const saved = await queryClient.fetchQuery({ ...settingsQuery, staleTime: 0 });
      setForm((f) => ({ base: saved, draft: saved, round: f.round + 1 }));
      setPreviewing(false);
      toast.success(getMessages().settings.saved);
      queryClient.removeQueries({ queryKey: chartKey });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: opportunitiesQuery.queryKey }),
        queryClient.invalidateQueries({ queryKey: ["fundamental-report"] }),
      ]);
      const movesSales = changedFields(before, after).some(
        (key) =>
          key.startsWith("sell_") ||
          key === "trailing_atr_multiple" ||
          key === "atr_days" ||
          key === "long_average_days",
      );
      if (!movesSales || !held.syncedAt) return;
      try {
        await checkSales();
        await Promise.all(
          [salesQuery.queryKey, holdingsQuery.queryKey].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
      } catch (error) {
        console.error(error); // The settings are saved, and the next morning checks again.
      }
    },
    onError: () => toast.error(getMessages().settings.failed),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (invalid.size === 0) {
      setPreviewing(true);
      return;
    }
    setChecked(true);
    const wrong = Object.keys(FIELDS).filter((s) => FIELDS[s]?.some((key) => invalid.has(key)));
    setOpened((list) => [...new Set([...list, ...wrong])]);
    toast.error(c.fixErrors);
  }

  const number = (key: NumberKey, extra: { suffix?: string; hint?: string } = {}) => {
    const [min, max] = LIMITS[key];
    const wrong = checked && invalid.has(key);
    const between = m.rules.between(formatNumber(min), formatNumber(max));
    const inRange = draft[key] >= min && draft[key] <= max;
    return (
      <NumberSetting
        key={`${key}-${round}`}
        label={m.rules[key as keyof typeof m.rules] as string}
        initial={draft[key]}
        onValue={(value) => set({ [key]: value })}
        error={wrong ? (isWhole(key) && inRange ? m.rules.whole : between) : undefined}
        {...extra}
      />
    );
  };

  const section = (value: keyof typeof FIELDS & string, summary: string) => ({
    value,
    invalid: checked && (FIELDS[value] ?? []).some((key) => invalid.has(key)),
    summary,
  });
  const shown = (value: number) => (Number.isNaN(value) ? "…" : formatNumber(value));
  const countIn = (codes: string[]) => universe.filter((s) => codes.includes(s.exchange)).length;
  const markets = [
    ...REGIONS.filter((r) => r.codes.some((code) => draft.scan_exchanges.includes(code))).map(
      (r) => c[r.label],
    ),
    ...(draft.scan_crypto ? [c.crypto] : []),
  ];
  const signals = [
    ...(draft.pullback_enabled ? [c.pullback] : []),
    ...(draft.breakout_enabled ? [c.breakout] : []),
  ].map((name, i) => (i === 0 ? name : name.toLowerCase()));
  const channels = CHANNELS.filter(
    (channel) => (channel !== "email" || isAdmin) && draft.notification_channels.includes(channel),
  );
  const channelHints = { app: c.appHint, email: c.emailHint, push: c.pushHint };
  // The slider goes from "none" to 1 star, then by half stars.
  const starStep = draft.min_stars === 0 ? 0 : draft.min_stars * 2 - 1;

  return (
    <form onSubmit={submit} noValidate>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">{c.profiles}</legend>
        <div className="grid grid-cols-3 gap-2">
          {PROFILES.map((name) => (
            <Button
              key={name}
              type="button"
              variant={profile === name ? "default" : "outline"}
              aria-pressed={profile === name}
              className="h-11 min-w-0 px-2"
              onClick={() => replace(applyProfile(draft, name))}
            >
              {c.profile[name]}
            </Button>
          ))}
        </div>
      </fieldset>
      <div className="mt-3 mb-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <p className="text-sm text-muted-foreground">{c.profileNote}</p>
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          onClick={() => replace(resetPreferences(draft))}
        >
          <RotateCcw /> {c.reset}
        </Button>
      </div>

      <Accordion type="multiple" value={opened} onValueChange={setOpened} className="border-t">
        <Section
          icon={Shield}
          title={c.risk}
          {...section(
            "risk",
            c.riskSummary(
              formatPercent(draft.risk_percent),
              Number.isNaN(draft.max_open_positions) ? 0 : draft.max_open_positions,
            ),
          )}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <NumberSetting
              key={round}
              label={fromPortfolio ? m.settings.capitalNow : m.settings.capital}
              suffix={draft.currency}
              initial={draft.capital || null}
              emptyValue={0}
              onValue={(capital) => set({ capital })}
              error={checked && invalid.has("capital") ? m.settings.capitalError : undefined}
              hint={fromPortfolio ? m.settings.capitalFromPortfolio : m.settings.capitalHint}
              disabled={fromPortfolio}
            />
            <div className="space-y-2">
              <Label htmlFor="devise">{m.settings.currency}</Label>
              <Select
                value={draft.currency}
                onValueChange={(currency) => set({ currency })}
                disabled={fromPortfolio}
              >
                <SelectTrigger id="devise">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {m.settings.currencies[code]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {number("calculator_capital", {
              suffix: draft.currency,
              hint: m.settings.calculatorCapitalHint,
            })}
          </div>
          <SliderField
            label={m.settings.risk}
            hint={m.settings.riskHint}
            shown={formatPercent(draft.risk_percent)}
            valueText={formatPercent(draft.risk_percent)}
            value={draft.risk_percent}
            min={0.25}
            max={2}
            step={0.25}
            onChange={(risk_percent) => set({ risk_percent })}
          />
          <div>
            <div className="grid gap-4 sm:grid-cols-2">
              {number("max_open_positions")}
              {number("max_sector_percent", { suffix: "%" })}
            </div>
            <p className="mt-2 text-sm text-muted-foreground">{c.limitsHint}</p>
          </div>
        </Section>

        <Section
          icon={Scale}
          title={c.reward}
          {...section(
            "reward",
            c.rewardSummary(shown(draft.min_reward_risk), shown(draft.atr_multiple)),
          )}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {number("min_reward_risk")}
            {number("reward_multiple")}
            {number("atr_multiple")}
          </div>
          {draft.min_reward_risk > draft.reward_multiple && (
            <FieldError>{c.ratioTooHigh}</FieldError>
          )}
        </Section>

        <Section
          icon={Globe}
          title={c.markets}
          {...section("markets", markets.join(", ") || c.noMarket)}
        >
          <div className="divide-y">
            {REGIONS.map((region) => (
              <div key={region.label} className="py-2 first:pt-0">
                <SwitchRow
                  label={c[region.label]}
                  hint={c.stockCount(countIn([...region.codes]))}
                  checked={region.codes.some((code) => draft.scan_exchanges.includes(code))}
                  onChange={(on) =>
                    set({
                      scan_exchanges: toggled(
                        EXCHANGE_CODES,
                        draft.scan_exchanges,
                        [...region.codes],
                        on,
                      ),
                    })
                  }
                />
                {region.codes.map((code) => (
                  <SwitchRow
                    key={code}
                    nested
                    label={EXCHANGES[code]?.label ?? code}
                    hint={c.stockCount(countIn([code]))}
                    checked={draft.scan_exchanges.includes(code)}
                    onChange={(on) =>
                      set({
                        scan_exchanges: toggled(EXCHANGE_CODES, draft.scan_exchanges, [code], on),
                      })
                    }
                  />
                ))}
              </div>
            ))}
            <div className="pt-2">
              <SwitchRow
                label={c.crypto}
                hint={c.cryptoHint}
                checked={draft.scan_crypto}
                onChange={(scan_crypto) => set({ scan_crypto })}
              />
            </div>
          </div>
          <div className="space-y-3 border-t pt-4">
            <h3 className="font-semibold">{m.preselection.title}</h3>
            <p className="text-xs text-muted-foreground">{m.preselection.hint}</p>
            <SwitchRow
              label={m.preselection.us}
              checked={draft.preselection_us}
              onChange={(preselection_us) => set({ preselection_us })}
            />
            <SwitchRow
              label={m.preselection.europe}
              checked={draft.preselection_europe}
              onChange={(preselection_europe) => set({ preselection_europe })}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  "preselection_min_price",
                  "preselection_us_liquidity",
                  "preselection_europe_liquidity",
                  "preselection_distance_percent",
                  "preselection_us_limit",
                  "preselection_europe_limit",
                ] as const
              ).map((key) => number(key))}
            </div>
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">{c.assetTypes}</legend>
            {SCAN_TYPES.map((type) => {
              const count = universe.filter((s) => s.asset_type === type).length;
              return (
                <SwitchRow
                  key={type}
                  nested
                  label={type === "action" ? c.stocks : c.etfs}
                  hint={type === "etf" && count === 0 ? c.etfHint : c.stockCount(count)}
                  checked={draft.scan_asset_types.includes(type)}
                  onChange={(on) =>
                    set({
                      scan_asset_types: toggled(SCAN_TYPES, draft.scan_asset_types, [type], on),
                    })
                  }
                />
              );
            })}
          </fieldset>
          <fieldset>
            <legend className="text-sm font-medium">{c.sectors}</legend>
            <p className="mt-0.5 mb-3 text-sm text-muted-foreground">{c.sectorsHint}</p>
            <div className="flex flex-wrap gap-2">
              {SECTORS.map((sector) => (
                <label
                  key={sector}
                  className="flex h-11 cursor-pointer items-center rounded-md border border-input px-3 text-sm font-medium transition-colors has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-background md:h-10"
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={draft.excluded_sectors.includes(sector)}
                    onChange={(e) =>
                      set({
                        excluded_sectors: toggled(
                          SECTORS,
                          draft.excluded_sectors,
                          [sector],
                          e.target.checked,
                        ),
                      })
                    }
                  />
                  {m.sectors[sector]}
                </label>
              ))}
            </div>
          </fieldset>
        </Section>

        <Section
          icon={Signal}
          title={c.signals}
          {...section("signals", signals.join(", ") || c.noSignal)}
        >
          <div className="space-y-1">
            <SwitchRow
              label={c.pullback}
              hint={c.pullbackHint}
              checked={draft.pullback_enabled}
              onChange={(pullback_enabled) => set({ pullback_enabled })}
            />
            <SwitchRow
              label={c.breakout}
              hint={c.breakoutHint}
              checked={draft.breakout_enabled}
              onChange={(breakout_enabled) => set({ breakout_enabled })}
            />
            <SwitchRow
              label={c.indexFilter}
              hint={c.indexFilterHint}
              checked={draft.index_filter}
              onChange={(index_filter) => set({ index_filter })}
            />
          </div>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {number("volume_threshold")}
            {number("min_market_cap", { suffix: c.marketCapUnit, hint: c.marketCapHint })}
          </div>
          <CollapsibleGroup
            label={m.rules.more}
            forceOpen={checked && ADVANCED.some((key) => invalid.has(key))}
          >
            <div className="grid items-end gap-4 sm:grid-cols-2">
              {ADVANCED.map((key) =>
                number(key, key === "pullback_percent" ? { suffix: "%" } : {}),
              )}
            </div>
          </CollapsibleGroup>
        </Section>

        <Section
          icon={HandCoins}
          title={c.sales}
          {...section(
            "sales",
            c.salesCount(SALE_KINDS.filter((kind) => draft[SALE_FIELDS[kind].on]).length),
          )}
        >
          <div role="group" aria-label={c.salesSignals} className="divide-y">
            {SALE_KINDS.map((kind) => {
              const { on, limits } = SALE_FIELDS[kind];
              return (
                <div key={kind} className="space-y-3 py-4 first:pt-0 last:pb-0">
                  <SwitchRow
                    label={m.sales.signal[kind]}
                    hint={c.saleHints[kind]}
                    checked={draft[on]}
                    onChange={(value) => set({ [on]: value })}
                  />
                  {limits.length > 0 && (
                    <div className="grid items-end gap-4 sm:grid-cols-2">
                      {limits.map((key) =>
                        number(key, key.endsWith("_percent") ? { suffix: "%" } : {}),
                      )}
                    </div>
                  )}
                  {kind === "stop" && (
                    <p className="max-w-prose text-sm text-muted-foreground">{c.salesHint}</p>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-4 grid items-end gap-4 border-t pt-4 sm:grid-cols-2">
            {number("analysis_rsi_threshold")}
            {number("analysis_extension_percent", { suffix: "%" })}
          </div>
        </Section>

        <Section
          icon={ChartNoAxesColumn}
          title={c.fundamental}
          {...section(
            "fundamental",
            draft.min_stars > 0 ? c.starsSummary(formatNumber(draft.min_stars)) : c.noStarsSummary,
          )}
        >
          <SliderField
            label={c.minStars}
            hint={c.minStarsHint}
            shown={
              draft.min_stars > 0 ? (
                <Stars value={draft.min_stars} className="text-base" />
              ) : (
                c.noMinStars
              )
            }
            valueText={
              draft.min_stars > 0
                ? m.fundamentals.outOf(formatNumber(draft.min_stars))
                : c.noMinStars
            }
            value={starStep}
            min={0}
            max={9}
            step={1}
            onChange={(step) => set({ min_stars: step === 0 ? 0 : (step + 1) / 2 })}
          />
          <GridFields
            key={round}
            grid={draft.fundamental_grid}
            onChange={(fundamental_grid) => set({ fundamental_grid })}
            checked={checked}
          />
        </Section>

        <Section
          icon={BellRing}
          title={c.notifications}
          {...section(
            "notifications",
            channels.length > 0
              ? c.notificationsSummary(
                  channels.map((channel) => c.channel[channel]).join(", "),
                  c.hourLabel(draft.notification_hour),
                )
              : c.noChannel,
          )}
        >
          <fieldset>
            <legend className="mb-1 text-sm font-medium">{c.channels}</legend>
            {CHANNELS.filter((channel) => channel !== "email" || isAdmin).map((channel) => (
              <SwitchRow
                key={channel}
                nested
                label={c.channel[channel]}
                hint={channelHints[channel]}
                checked={draft.notification_channels.includes(channel)}
                onChange={(on) =>
                  set({
                    notification_channels: toggled(
                      CHANNELS,
                      draft.notification_channels,
                      [channel],
                      on,
                    ),
                  })
                }
              />
            ))}
            {draft.notification_channels.includes("push") && (
              <div className="mt-2 pl-4">
                <PushDevice />
              </div>
            )}
          </fieldset>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="heure">{c.hour}</Label>
              <Select
                value={String(draft.notification_hour)}
                onValueChange={(hour) => set({ notification_hour: Number(hour) })}
              >
                <SelectTrigger id="heure">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {HOURS.map((hour) => (
                    <SelectItem key={hour} value={String(hour)}>
                      {c.hourLabel(hour)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-sm text-muted-foreground">{c.hourHint}</p>
            </div>
            {number("max_daily_alerts")}
          </div>
        </Section>
      </Accordion>

      <div
        className={cn(
          "sticky bottom-0 z-30 -mx-4 grid gap-3 border-t bg-background px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:grid-cols-[1fr_auto] sm:items-center md:mx-0 md:px-0",
          changes.length === 0 && "hidden",
        )}
      >
        <p className="text-sm font-medium" role="status">
          {c.changes(changes.length)}
        </p>
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <Button type="button" variant="outline" onClick={() => replace(base)}>
            {c.discard}
          </Button>
          <Button type="submit">{c.seePreview}</Button>
        </div>
      </div>

      <PreviewDialog
        draft={draft}
        version={settings.version}
        open={previewing}
        saving={save.isPending}
        onClose={() => setPreviewing(false)}
        onSave={() => save.mutate({ before: base, after: draft })}
      />
    </form>
  );
}
