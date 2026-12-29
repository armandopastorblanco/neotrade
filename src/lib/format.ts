export function formatMoney(value: number, currency: string, signed = false): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(value);
}

export function formatPrice(value: number): string {
  const digits = value !== 0 && Math.abs(value) < 1 ? 4 : 2;
  return new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatNumber(value: number, maximumFractionDigits = 2): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits }).format(value);
}

export function formatPercent(value: number, signed = false): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "percent",
    maximumFractionDigits: 1,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(value / 100);
}

/** A number as the user would type it in a field. */
export function toInput(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return new Intl.NumberFormat("fr-FR", { useGrouping: false, maximumFractionDigits: 8 }).format(
    value,
  );
}

/** Today in the user's own time zone, as YYYY-MM-DD. */
export function todayISO(): string {
  return new Date().toLocaleDateString("sv-SE");
}

export function formatDate(iso: string): string {
  if (iso === todayISO()) return "Aujourd'hui";
  return new Date(`${iso}T00:00:00`).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    ...(iso.slice(0, 4) === todayISO().slice(0, 4) ? {} : { year: "numeric" as const }),
  });
}
