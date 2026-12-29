import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { useState, type FormEvent } from "react";

import { AuthLayout } from "@/components/auth-layout";
import { FieldError, TextField } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { authErrorKey, type AuthErrorKey } from "@/lib/auth-errors";
import { SIGNUPS_OPEN } from "@/lib/config";
import { useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";

export const Route = createFileRoute("/auth")({
  ssr: false,
  head: () => pageMeta("auth"),
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (data.user) throw redirect({ to: "/tableau-de-bord", replace: true });
  },
  component: AuthPage,
});

type Mode = "connexion" | "inscription" | "oubli";

function AuthPage() {
  const navigate = useNavigate();
  const { m } = useI18n();
  const [mode, setMode] = useState<Mode>("connexion");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<AuthErrorKey>();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  function switchTo(next: Mode) {
    setMode(next);
    setError(undefined);
    setSent(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    const address = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(address)) return setError("invalidEmail");
    if (mode !== "oubli" && password.length < (mode === "inscription" ? 8 : 1))
      return setError(mode === "inscription" ? "shortPassword" : "missingPassword");

    setBusy(true);
    try {
      if (mode === "connexion") {
        const { error } = await supabase.auth.signInWithPassword({ email: address, password });
        if (error) throw error;
        await navigate({ to: "/tableau-de-bord", replace: true });
      } else if (mode === "inscription") {
        const { data, error } = await supabase.auth.signUp({
          email: address,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (data.session) await navigate({ to: "/tableau-de-bord", replace: true });
        else setSent(true);
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(address, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setSent(true);
      }
    } catch (e) {
      setError(authErrorKey(e));
    } finally {
      setBusy(false);
    }
    return undefined;
  }

  async function social(provider: "google" | "lovable") {
    setError(undefined);
    const result = await lovable.auth.signInWithOAuth(provider, {
      redirect_uri: window.location.origin,
    });
    if (result.error) return setError("social");
    if (!result.redirected) await navigate({ to: "/tableau-de-bord", replace: true });
    return undefined;
  }

  if (sent)
    return (
      <AuthLayout title={m.auth.checkEmail}>
        <p role="status" className="break-words">
          {mode === "oubli" ? m.auth.resetSent(email.trim()) : m.auth.confirmSent(email.trim())}
        </p>
        <Button variant="outline" className="mt-6" onClick={() => switchTo("connexion")}>
          {m.auth.back}
        </Button>
      </AuthLayout>
    );

  return (
    <AuthLayout title={m.auth.title[mode]}>
      {mode !== "oubli" && (
        <>
          <div className="grid gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => void social("google")}
              className="gap-2.5 border-google-border bg-google px-3 font-google text-google-foreground hover:bg-google hover:text-google-foreground hover:brightness-125 [&_svg]:size-4.5"
            >
              <GoogleLogo />
              {m.auth.google}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void social("lovable")}
              className="gap-2.5 px-3 [&_svg]:size-4.5"
            >
              <LovableMark />
              {m.auth.lovable}
            </Button>
          </div>
          <div className="my-6 flex items-center gap-3 text-sm text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            {m.auth.orEmail}
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
        <TextField
          label={m.auth.email}
          type="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
        />
        {mode !== "oubli" && (
          <TextField
            label={m.auth.password}
            type="password"
            autoComplete={mode === "inscription" ? "new-password" : "current-password"}
            value={password}
            onChange={setPassword}
            {...(mode === "inscription" && { hint: m.auth.passwordHint })}
          />
        )}
        {error && (
          <div role="alert">
            <FieldError>{m.authErrors[error]}</FieldError>
          </div>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? m.common.moment : m.auth.submit[mode]}
        </Button>
      </form>
      <div className="mt-5 flex flex-wrap justify-between gap-x-6">
        {mode === "connexion" ? (
          <>
            {SIGNUPS_OPEN && (
              <Button variant="link" className="px-0" onClick={() => switchTo("inscription")}>
                {m.auth.createAccount}
              </Button>
            )}
            <Button variant="link" className="px-0" onClick={() => switchTo("oubli")}>
              {m.auth.forgot}
            </Button>
          </>
        ) : (
          <Button variant="link" className="px-0" onClick={() => switchTo("connexion")}>
            {mode === "oubli" ? m.auth.back : m.auth.haveAccount}
          </Button>
        )}
      </div>
    </AuthLayout>
  );
}

function GoogleLogo() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}
