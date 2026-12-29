import { NumberField } from "@/components/fields";
import { useNumberText } from "@/hooks/use-number-text";
import { useI18n } from "@/lib/i18n";
import { parseDecimal } from "@/lib/trading";

/** "-1,5" too: a growth limit can be negative. */
function parseSigned(text: string, lang: Parameters<typeof parseDecimal>[1]): number | null {
  const negative = /^\s*[-−]/.test(text);
  const value = parseDecimal(text.replace(/^\s*[-−]/, ""), lang);
  return value === null ? null : negative ? -value : value;
}

/** Number field that owns its text and reports the number, or NaN while it is not one. */
export function NumberSetting({
  initial,
  onValue,
  ...field
}: {
  initial: number;
  onValue: (value: number) => void;
} & Omit<React.ComponentProps<typeof NumberField>, "value" | "onChange">) {
  const { lang } = useI18n();
  const [text, setText] = useNumberText(initial);
  return (
    <NumberField
      {...field}
      value={text}
      onChange={(next) => {
        setText(next);
        onValue(parseSigned(next, lang) ?? Number.NaN);
      }}
    />
  );
}
