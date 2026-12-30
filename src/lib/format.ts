import { getLocale, getMessages } from "@/lib/i18n";

export function formatMoney(value: number, currency: string, signed = false): string {
  return new Intl.NumberFormat(getLocale(), {
    style: "currency",
    currency,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(value);
}

export function formatPrice(value: number, currency?: string): string {
  const digits = value !== 0 && Math.abs(value) < 1 ? 4 : 2;
  return new Intl.NumberFormat(getLocale(), {
    ...(currency && { style: "currency", currency, currencyDisplay: "narrowSymbol" }),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatNumber(value: number, maximumFractionDigits = 2): string {
  return new Intl.NumberFormat(getLocale(), { maximumFractionDigits }).format(value);
}

export function formatPercent(value: number, signed = false): string {
  return new Intl.NumberFormat(getLocale(), {
    style: "percent",
    maximumFractionDigits: 2,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(value / 100);
}

/** A number as the user would type it in a field. */
export function toInput(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return new Intl.NumberFormat(getLocale(), {
    useGrouping: false,
    maximumFractionDigits: 8,
  }).format(value);
}

/** Today in the user's own time zone, as YYYY-MM-DD. */
export function todayISO(): string {
  return new Date().toLocaleDateString("sv-SE");
}

export function formatDate(iso: string): string {
  if (iso === todayISO()) return getMessages().common.today;
  return new Date(`${iso}T00:00:00`).toLocaleDateString(getLocale(), {
    day: "numeric",
    month: "short",
    ...(iso.slice(0, 4) === todayISO().slice(0, 4) ? {} : { year: "numeric" as const }),
  });
}

/** The day itself, even today, for the middle of a sentence. */
export function formatDay(iso: string): string {
  return new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(getLocale(), {
    day: "numeric",
    month: "short",
    ...(iso.slice(0, 4) !== todayISO().slice(0, 4) && { year: "numeric" as const }),
  });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(getLocale(), {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Day and hour in Paris, the clock of the scan and of the alerts. */
export function parisNow(now = new Date()): { day: string; hour: number } {
  const [day = "", time = ""] = now
    .toLocaleString("sv-SE", { timeZone: "Europe/Paris" })
    .split(" ");
  return { day, hour: Number(time.slice(0, 2)) };
}
