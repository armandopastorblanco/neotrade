import { useId, type ReactNode } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  hint?: ReactNode;
  suffix?: string;
  className?: string;
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="text-sm text-loss">
      {children}
    </p>
  );
}

export function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  suffix,
  className,
  ...input
}: FieldProps & Omit<React.ComponentProps<"input">, keyof FieldProps>) {
  const id = useId();
  return (
    <div className={cn("space-y-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-help` : undefined}
          className={cn(suffix && "pr-12", error && "border-loss")}
          {...input}
        />
        {suffix && (
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
      {error ? (
        <FieldError id={`${id}-help`}>{error}</FieldError>
      ) : (
        hint && (
          <p id={`${id}-help`} className="text-sm text-muted-foreground">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

/** Free text with a numeric keypad, so that "1 250,50" is accepted. */
export function NumberField(props: React.ComponentProps<typeof TextField>) {
  return <TextField inputMode="decimal" autoComplete="off" {...props} />;
}

export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  error,
  wrap = false,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  error?: string | undefined;
  wrap?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm leading-none font-medium">{label}</legend>
      <div className={cn("flex gap-2", wrap && "flex-wrap")}>
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              "flex h-11 cursor-pointer items-center justify-center rounded-md border border-input px-3 text-sm font-medium transition-colors has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-background md:h-10",
              !wrap && "flex-1",
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.label}
          </label>
        ))}
      </div>
      {error && <FieldError>{error}</FieldError>}
    </fieldset>
  );
}
