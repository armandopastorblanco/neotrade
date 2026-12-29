import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { useState, type FormEvent } from "react";

import { AuthLayout } from "@/components/auth-layout";
import { FieldError, TextField } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { authErrorMessage } from "@/lib/auth-errors";
import { pageMeta } from "@/lib/page-meta";

export const Route = createFileRoute("/auth")({
  ssr: false,
  head: () => pageMeta("Connexion", "Connectez-vous à votre suivi de trading NeoTrade."),
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (data.user) throw redirect({ to: "/tableau-de-bord", replace: true });
  },
  component: AuthPage,
});

type Mode = "connexion" | "inscription" | "oubli";
const COPY: Record<Mode, { title: string; submit: string }> = {
  connexion: { title: "Connexion", submit: "Se connecter" },
  inscription: { title: "Créer un compte", submit: "Créer mon compte" },
  oubli: { title: "Mot de passe oublié", submit: "Recevoir le lien" },
};

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("connexion");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState<string>();
  const [busy, setBusy] = useState(false);

  function switchTo(next: Mode) {
    setMode(next);
    setError(undefined);
    setSent(undefined);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    const address = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(address)) return setError("Indiquez une adresse e-mail valide.");
    if (mode !== "oubli" && password.length < (mode === "inscription" ? 8 : 1))
      return setError(
        mode === "inscription"
          ? "Le mot de passe doit contenir au moins 8 caractères."
          : "Indiquez votre mot de passe.",
      );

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
        else setSent(`Ouvrez le lien envoyé à ${address} pour confirmer votre compte.`);
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(address, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setSent(
          `Si un compte existe pour ${address}, un lien de réinitialisation vient de partir.`,
        );
      }
    } catch (e) {
      setError(authErrorMessage(e));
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
    if (result.error) return setError("La connexion n'a pas abouti. Réessayez.");
    if (!result.redirected) await navigate({ to: "/tableau-de-bord", replace: true });
    return undefined;
  }

  if (sent)
    return (
      <AuthLayout title="Vérifiez vos e-mails">
        <p role="status">{sent}</p>
        <Button variant="outline" className="mt-6" onClick={() => switchTo("connexion")}>
          Retour à la connexion
        </Button>
      </AuthLayout>
    );

  return (
    <AuthLayout title={COPY[mode].title}>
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
              Continuer avec Google
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void social("lovable")}
              className="gap-2.5 px-3 [&_svg]:size-4.5"
            >
              <LovableMark />
              Continuer avec Lovable
            </Button>
          </div>
          <div className="my-6 flex items-center gap-3 text-sm text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            ou par e-mail
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
        <TextField
          label="E-mail"
          type="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
        />
        {mode !== "oubli" && (
          <TextField
            label="Mot de passe"
            type="password"
            autoComplete={mode === "inscription" ? "new-password" : "current-password"}
            value={password}
            onChange={setPassword}
            {...(mode === "inscription" && { hint: "Au moins 8 caractères." })}
          />
        )}
        {error && (
          <div role="alert">
            <FieldError>{error}</FieldError>
          </div>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Un instant…" : COPY[mode].submit}
        </Button>
      </form>
      <div className="mt-5 flex flex-wrap justify-between gap-x-6">
        {mode === "connexion" ? (
          <>
            <Button variant="link" className="px-0" onClick={() => switchTo("inscription")}>
              Créer un compte
            </Button>
            <Button variant="link" className="px-0" onClick={() => switchTo("oubli")}>
              Mot de passe oublié ?
            </Button>
          </>
        ) : (
          <Button variant="link" className="px-0" onClick={() => switchTo("connexion")}>
            J'ai déjà un compte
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
