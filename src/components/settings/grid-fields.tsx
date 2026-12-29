import { FieldError } from "@/components/fields";
import { NumberSetting } from "@/components/number-setting";
import { CollapsibleGroup } from "@/components/settings/section";
import {
  BETTER,
  CRITERIA,
  limitsInOrder,
  MIN_RATED,
  UNITS,
  type Criterion,
  type Grid,
} from "@/lib/fundamentals";
import { useI18n } from "@/lib/i18n";

const badLimits = (grid: Grid, c: Criterion) =>
  grid[c].limits.some(Number.isNaN) || !limitsInOrder(c, grid[c].limits);
const badWeight = (grid: Grid, c: Criterion) => !(grid[c].weight >= 0 && grid[c].weight <= 10);
const tooFewWeights = (grid: Grid) => CRITERIA.filter((c) => grid[c].weight > 0).length < MIN_RATED;

export const gridIsValid = (grid: Grid) =>
  !tooFewWeights(grid) && !CRITERIA.some((c) => badLimits(grid, c) || badWeight(grid, c));

/** Weight of each criterion, then the limits behind its stars. */
export function GridFields({
  grid,
  onChange,
  checked,
}: {
  grid: Grid;
  onChange: (grid: Grid) => void;
  checked: boolean;
}) {
  const { m } = useI18n();
  const texts = m.fundamentals.grid;
  const change = (c: Criterion, next: Partial<Grid[Criterion]>) =>
    onChange({ ...grid, [c]: { ...grid[c], ...next } });

  return (
    <>
      <fieldset>
        <legend className="mb-3 text-sm font-medium">{m.control.weights}</legend>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {CRITERIA.map((c) => (
            <NumberSetting
              key={c}
              label={m.fundamentals.criteria[c]}
              initial={grid[c].weight}
              onValue={(weight) => change(c, { weight })}
              error={checked && badWeight(grid, c) ? texts.badWeight : undefined}
            />
          ))}
        </div>
        {checked && tooFewWeights(grid) && (
          <div className="mt-3">
            <FieldError>{texts.noWeight}</FieldError>
          </div>
        )}
      </fieldset>
      <CollapsibleGroup
        label={m.control.limits}
        forceOpen={checked && CRITERIA.some((c) => badLimits(grid, c))}
      >
        <p className="text-sm text-muted-foreground">{texts.intro}</p>
        {CRITERIA.map((c) => (
          <fieldset key={c}>
            <legend className="mb-3">
              <span className="block text-sm font-medium">{m.fundamentals.criteria[c]}</span>
              <span className="block text-sm text-muted-foreground">
                {m.fundamentals.measures[c]}
              </span>
            </legend>
            <div className="grid grid-cols-2 gap-4">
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
            </div>
            {checked && badLimits(grid, c) && (
              <div className="mt-3">
                <FieldError>{texts.order}</FieldError>
              </div>
            )}
          </fieldset>
        ))}
      </CollapsibleGroup>
    </>
  );
}
