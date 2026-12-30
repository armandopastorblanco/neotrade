/** Words that say what kind of company it is, not which one. */
const LEGAL_WORDS = new Set(
  (
    "SA SE NV PLC AG SPA AB ASA OYJ KGAA AS SCA SANV GROUP GROEP GROUPE " +
    "AKTIENGESELLSCHAFT NAAMLOZE VENNOOTSCHAP"
  ).split(" "),
);
/** French names can go on after the legal form: "société anonyme pour l'étude et…". */
const LEGAL_FORMS = new Set(["ANONYME", "EUROPEENNE", "EN"]);

/** The words that tell companies apart. An "_" in the name stands for an accented E. */
function distinctWords(name: string): string[] {
  const words = name
    .toUpperCase()
    .replace(/\./g, "") // "S.A." is one word.
    .split(/[^A-Z0-9_]+/)
    .filter(Boolean);
  const plain = words.map((word) => word.replace(/_/g, "E"));
  const form = plain.findIndex(
    (word, i) => i > 0 && word === "SOCIETE" && LEGAL_FORMS.has(plain[i + 1] ?? ""),
  );
  return words.filter((_, i) => (form === -1 || i < form) && !LEGAL_WORDS.has(plain[i] ?? ""));
}

/** Whether two names mean the same company. "ING Bank" is not "ING Groep". */
export function isSameCompany(a: string, b: string): boolean {
  const key = (name: string) =>
    distinctWords(name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")).join(" ");
  return key(a) !== "" && key(a) === key(b);
}

/**
 * Pattern for an API that compares letter by letter: "_" stands for any letter where the name has
 * an accent, since the other side may write it without one.
 */
export function namePattern(name: string): string {
  const words = distinctWords(name.normalize("NFC").replace(/[^\p{ASCII}]/gu, "_"));
  return words.length > 0 ? `${words.join("%")}%` : "";
}
