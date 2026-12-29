import type { RuleSettings, Signal } from "@/lib/scan/rules";

type Texts = Record<"fr" | "en" | "es", string>;
const LOCALES: Texts = { fr: "fr-FR", en: "en-GB", es: "es-ES" };

export const SIGNAL_HORIZON: Texts = { fr: "Long terme", en: "Long term", es: "Largo plazo" };

/** Two lines of figures behind a signal, stored in the three languages of the app. */
export function signalThesis(signal: Signal, r: RuleSettings): Texts {
  const write = (lang: keyof Texts) => {
    const n = (value: number, digits = 2) =>
      new Intl.NumberFormat(LOCALES[lang], {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(value);
    const { facts } = signal;
    const close = n(signal.entry_price);
    const short = n(facts.shortAverage);
    const long = n(facts.longAverage);
    const [a, b] = [r.short_average_days, r.long_average_days];
    if (signal.type === "repli") {
      return {
        fr: `Repli vers la MM${a} (${short}), puis clôture au-dessus du plus haut de la veille à ${close}. MM${b} à ${long}.`,
        en: `Pullback to the ${a}-day average (${short}), then a close above the previous day's high at ${close}. ${b}-day average at ${long}.`,
        es: `Retroceso hacia la media de ${a} días (${short}) y cierre sobre el máximo de la víspera en ${close}. Media de ${b} días en ${long}.`,
      }[lang];
    }
    const [high, volume] = [n(facts.previousHigh), n(facts.volumeRatio, 1)];
    return {
      fr: `Clôture à ${close}, au-dessus du plus haut des ${r.breakout_days} séances précédentes (${high}). Volume à ${volume} fois la moyenne.`,
      en: `Close at ${close}, above the high of the previous ${r.breakout_days} sessions (${high}). Volume at ${volume} times the average.`,
      es: `Cierre en ${close}, sobre el máximo de las ${r.breakout_days} sesiones anteriores (${high}). Volumen de ${volume} veces la media.`,
    }[lang];
  };
  return { fr: write("fr"), en: write("en"), es: write("es") };
}
