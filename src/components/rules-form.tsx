import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { NumberSetting } from "@/components/number-setting";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { saveScanSettings, scanSettingsQuery } from "@/lib/data";
import { formatNumber } from "@/lib/format";
import { getMessages, useI18n } from "@/lib/i18n";
import type { RuleSettings } from "@/lib/scan/rules";

type Key = keyof RuleSettings;
/** Same limits as the database. The keys whose name ends in "days" are whole numbers. */
const LIMITS: Record<Key, [min: number, max: number]> = {
  atr_multiple: [0.1, 20],
  volume_threshold: [0.1, 20],
  reward_multiple: [0.1, 20],
  min_reward_risk: [0, 20],
  earnings_days: [0, 90],
  long_average_days: [20, 500],
  short_average_days: [5, 500],
  pullback_days: [1, 100],
  pullback_percent: [0, 50],
  breakout_days: [5, 1000],
  volume_days: [5, 500],
  atr_days: [2, 100],
};
const MAIN: Key[] = [
  "atr_multiple",
  "volume_threshold",
  "reward_multiple",
  "min_reward_risk",
  "earnings_days",
];
const MORE = (Object.keys(LIMITS) as Key[]).filter((key) => !MAIN.includes(key));

export function RulesForm() {
  const { m } = useI18n();
  const { data: saved } = useSuspenseQuery(scanSettingsQuery);
  const queryClient = useQueryClient();
  const [values, setValues] = useState(saved);
  const [checked, setChecked] = useState(false);
  const [open, setOpen] = useState(false);

  const save = useMutation({
    mutationFn: saveScanSettings,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: scanSettingsQuery.queryKey });
      toast.success(getMessages().settings.saved);
    },
    onError: () => toast.error(getMessages().settings.failed),
  });

  function problem(key: Key): string | undefined {
    const value = values[key];
    const [min, max] = LIMITS[key];
    if (!(value >= min && value <= max))
      return m.rules.between(formatNumber(min), formatNumber(max));
    return key.endsWith("days") && !Number.isInteger(value) ? m.rules.whole : undefined;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (MORE.some(problem)) setOpen(true);
    if (![...MAIN, ...MORE].some(problem)) save.mutate(values);
  }

  const field = (key: Key) => (
    <NumberSetting
      key={key}
      label={m.rules[key]}
      initial={saved[key]}
      onValue={(value) => setValues((v) => ({ ...v, [key]: value }))}
      error={checked ? problem(key) : undefined}
      {...(key === "pullback_percent" && { suffix: "%" })}
    />
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {MAIN.map(field)}
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" className="group -ml-3 px-3">
            {m.rules.more}
            <ChevronDown className="transition-transform group-data-[state=open]:rotate-180" />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-5 pt-3">{MORE.map(field)}</CollapsibleContent>
      </Collapsible>
      <Button type="submit" className="w-full md:w-auto" disabled={save.isPending}>
        {save.isPending ? m.common.saving : m.common.save}
      </Button>
    </form>
  );
}
