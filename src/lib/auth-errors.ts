import type { Messages } from "@/lib/i18n";

export type AuthErrorKey = keyof Messages["authErrors"];

const KEYS: Record<string, AuthErrorKey> = {
  invalid_credentials: "credentials",
  email_not_confirmed: "unconfirmed",
  user_already_exists: "exists",
  email_exists: "exists",
  weak_password: "weakPassword",
  same_password: "samePassword",
  signup_disabled: "closed",
  email_address_invalid: "invalidEmail",
  over_email_send_rate_limit: "tooManyEmails",
  over_request_rate_limit: "tooManyTries",
};

export function authErrorKey(error: unknown): AuthErrorKey {
  const code =
    typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  return KEYS[code] ?? "unknown";
}
