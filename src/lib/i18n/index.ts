import { useSyncExternalStore } from "react";

import { en } from "./en";
import { es } from "./es";
import { fr, type Messages } from "./fr";

export type Lang = "fr" | "en" | "es";
export type { Messages };

export const LANGUAGES: { value: Lang; label: string }[] = [
  { value: "fr", label: "Français" },
  { value: "en", label: "English" },
  { value: "es", label: "Español" },
];

const DEFAULT_LANG: Lang = "fr";
const MESSAGES: Record<Lang, Messages> = { fr, en, es };
const LOCALES: Record<Lang, string> = { fr: "fr-FR", en: "en-GB", es: "es-ES" };
const STORAGE_KEY = "neotrade-langue";
/** Set when the language is chosen while signed out, until it reaches the account. */
const PENDING_KEY = "neotrade-langue-a-enregistrer";

export function isLang(value: unknown): value is Lang {
  return value === "fr" || value === "en" || value === "es";
}

function read(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null; // Storage can be blocked by the browser: the choice then lasts for the visit.
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // See read().
  }
}

const stored = read(STORAGE_KEY);
// Only the browser ever changes this, so the server always renders the default language.
let current: Lang = isLang(stored) ? stored : DEFAULT_LANG;
const listeners = new Set<() => void>();

export const getLang = () => current;
export const getLocale = () => LOCALES[current];
export const getMessages = () => MESSAGES[current];

export function setLang(lang: Lang) {
  current = lang;
  write(STORAGE_KEY, lang);
  listeners.forEach((notify) => notify());
}

export const markLangPending = (pending: boolean) => write(PENDING_KEY, pending ? "1" : null);
export const isLangPending = () => read(PENDING_KEY) !== null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Current language and texts. Components that format numbers or dates call it too, to follow a change. */
export function useI18n(): { lang: Lang; m: Messages } {
  const lang = useSyncExternalStore(subscribe, getLang, () => DEFAULT_LANG);
  return { lang, m: MESSAGES[lang] };
}
