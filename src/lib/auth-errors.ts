const MESSAGES: Record<string, string> = {
  invalid_credentials: "E-mail ou mot de passe incorrect.",
  email_not_confirmed: "Confirmez d'abord votre adresse avec le lien reçu par e-mail.",
  user_already_exists: "Un compte existe déjà avec cet e-mail. Connectez-vous.",
  email_exists: "Un compte existe déjà avec cet e-mail. Connectez-vous.",
  weak_password: "Ce mot de passe est trop faible. Choisissez-en un plus long.",
  same_password: "Choisissez un mot de passe différent de l'ancien.",
  signup_disabled: "Les inscriptions sont fermées pour le moment.",
  email_address_invalid: "Cette adresse e-mail n'est pas valide.",
  over_email_send_rate_limit: "Trop d'e-mails envoyés. Patientez avant de réessayer.",
  over_request_rate_limit: "Trop de tentatives. Patientez avant de réessayer.",
};

export function authErrorMessage(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  return MESSAGES[code] ?? "La demande n'a pas abouti. Réessayez dans un instant.";
}
