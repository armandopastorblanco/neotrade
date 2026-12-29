import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FieldError } from "@/components/fields";
import { NumberSetting } from "@/components/number-setting";
import { Button } from "@/components/ui/button";
import { gridQuery, saveGrid } from "@/lib/data";
import {
  BETTER,
  CRITERIA,
  DEFAULT_GRID,
  limitsInOrder,
  MIN_RATED,
  UNITS,
  type Criterion,
  type Grid,
} from "@/lib/fundamentals";
import { getMessages, useI18n } from "@/lib/i18n";

export function GridForm() {
  const { m } = useI18n();
  const texts = m.fundamentals.grid;
  const { data: saved } = useSuspenseQuery(gridQuery);
  const queryClient = useQueryClient();
  /** The version changes when the defaults come back, so that the fields show them. */
  const [form, setForm] = useState({ grid: saved, version: 0 });
  const [checked, setChecked] = useState(false);
  const { grid, version } = form;

  const save = useMutation({
    mutationFn: saveGrid,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: gridQuery.queryKey }),
        queryClient.invalidateQueries({ queryKey: ["fundamental-report"] }),
      ]);
      toast.success(getMessages().fundamentals.grid.saved);
    },
    onError: () => toast.error(getMessages().settings.failed),
  });

  const badLimits = (c: Criterion) =>
    grid[c].limits.some(Number.isNaN) || !limitsInOrder(c, grid[c].limits);
  const badWeight = (c: Criterion) => !(grid[c].weight >= 0 && grid[c].weight <= 10);
  const tooFew = CRITERIA.filter((c) => grid[c].weight > 0).length < MIN_RATED;

  const change = (c: Criterion, next: Partial<Grid[Criterion]>) =>
    setForm((f) => ({ ...f, grid: { ...f.grid, [c]: { ...f.grid[c], ...next } } }));

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (!tooFew && !CRITERIA.some((c) => badLimits(c) || badWeight(c))) save.mutate(grid);
  }

  return (
    <form onSubmit={submit} noValidate>
      <div className="divide-y border-y" key={version}>
        {CRITERIA.map((c) => (
          <fieldset key={c} className="py-5">
            <legend className="float-left mb-3 w-full">
              <span className="block font-semibold">{m.fundamentals.criteria[c]}</span>
              <span className="block text-sm text-muted-foreground">
                {m.fundamentals.measures[c]}
              </span>
            </legend>
            <div className="clear-both grid grid-cols-2 gap-4 sm:grid-cols-3">
              {grid[c].limits.map((limit, i) => (
                <NumberSetting
                  key={i}
                  label={BETTER[c] === "low" ? texts.below(5 - i) : texts.above(5 - i)}
                  suffix={UNITS[c]}
                  inputMode={c === "growth" ? "text" : "decimal"}
                  initial={limit}
                  onValue={(value) =>
                    change(c, {
                      limits: grid[c].limits.map((v, n) =>
                        n === i ? value : v,
                      ) as Grid[Criterion]["limits"],
                    })
                  }
                />
              ))}
              <NumberSetting
                label={texts.weight}
                initial={grid[c].weight}
                onValue={(weight) => change(c, { weight })}
                error={checked && badWeight(c) ? texts.badWeight : undefined}
              />
            </div>
            {checked && badLimits(c) && (
              <div className="mt-3">
                <FieldError>{texts.order}</FieldError>
              </div>
            )}
          </fieldset>
        ))}
      </div>
      {checked && tooFew && (
        <div className="mt-4">
          <FieldError>{texts.noWeight}</FieldError>
        </div>
      )}
      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? m.common.saving : m.common.save}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => setForm({ grid: DEFAULT_GRID, version: version + 1 })}
        >
          {texts.reset}
        </Button>
      </div>
    </form>
  );
}
