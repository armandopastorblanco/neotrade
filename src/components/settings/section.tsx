import { ChevronDown, type LucideIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** One group of settings. Closed, it still says what is chosen. */
export function Section({
  value,
  icon: Icon,
  title,
  summary,
  invalid,
  children,
}: {
  value: string;
  icon: LucideIcon;
  title: string;
  summary: string;
  invalid: boolean;
  children: ReactNode;
}) {
  return (
    <AccordionItem value={value}>
      <AccordionTrigger className="gap-4 py-4 hover:no-underline">
        <span className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3">
          <Icon className="size-5 text-primary" aria-hidden="true" />
          <span className="text-base font-semibold">{title}</span>
          <span
            className={cn(
              "col-start-2 mt-0.5 text-sm font-normal text-muted-foreground",
              invalid && "text-loss",
            )}
          >
            {summary}
          </span>
        </span>
      </AccordionTrigger>
      {/* Kept in the page while closed, so that a field being typed is not lost. */}
      <AccordionContent forceMount className="space-y-6 pt-2 pb-7 [[data-state=closed]>&]:hidden">
        {children}
      </AccordionContent>
    </AccordionItem>
  );
}

export function SwitchRow({
  label,
  hint,
  checked,
  onChange,
  nested = false,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  nested?: boolean;
}) {
  const id = useId();
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4", nested && "pl-4")}>
      <label htmlFor={id} className="min-w-0 cursor-pointer py-2">
        <span id={`${id}-label`} className={cn("block text-sm", !nested && "font-medium")}>
          {label}
        </span>
        {hint && (
          <span id={`${id}-hint`} className="mt-0.5 block text-sm text-muted-foreground">
            {hint}
          </span>
        )}
      </label>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        aria-labelledby={`${id}-label`}
        {...(hint && { "aria-describedby": `${id}-hint` })}
      />
    </div>
  );
}

export function SliderField({
  label,
  hint,
  shown,
  valueText,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  hint?: string;
  shown: ReactNode;
  valueText: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-4 text-sm">
        <span className="font-medium">{label}</span>
        <span className="font-semibold tabular-nums">{shown}</span>
      </div>
      <Slider
        aria-label={label}
        aria-valuetext={valueText}
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={([next]) => next !== undefined && onChange(next)}
        className="py-2"
      />
      {hint && <p className="mt-2 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Settings few people change, one tap away. */
export function CollapsibleGroup({
  label,
  forceOpen,
  children,
}: {
  label: string;
  forceOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open || forceOpen} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost" className="group -ml-3 px-3">
          {label}
          <ChevronDown className="transition-transform group-data-[state=open]:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent forceMount className="space-y-6 pt-3 data-[state=closed]:hidden">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
