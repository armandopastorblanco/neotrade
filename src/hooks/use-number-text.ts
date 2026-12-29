import { useState } from "react";

import { toInput } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { parseDecimal } from "@/lib/trading";

/**
 * Text of a number field. "1,234" is 1.234 in French but 1234 in English, so the text is
 * rewritten when the language changes and the value stays the same.
 */
export function useNumberText(initial: number | null) {
  const { lang } = useI18n();
  const [state, setState] = useState(() => ({ text: toInput(initial), lang }));
  let text = state.text;
  if (state.lang !== lang) {
    const value = parseDecimal(state.text, state.lang);
    text = value === null ? state.text : toInput(value);
    setState({ text, lang });
  }
  return [text, (next: string) => setState({ text: next, lang })] as const;
}
