import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { AuthLayout } from "@/components/auth-layout";
import { TextField } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { authErrorMessage } from "@/lib/auth-errors";
import { pageMeta } from "@/lib/page-meta";
import { openedFromRecoveryLink } from "@/lib/recovery-link";

export const Route = createFileRoute("/reset-password")({
  head: () => {
    const page = pageMeta("Nouveau mot de passe", "Choisissez un nouveau mot de passe NeoTrade.");
    return { meta: [...page.meta, { name: "robots", content: "noindex" }] };
  },
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [state, setState] = useState<"checking" | "ready" | "expired">("checking");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setState(openedFromRecoveryLink && data.session ? "ready" : "expired");
    });
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) {
      setError("Le mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      setError(authErrorMessage(error));
      return;
    }
    toast.success("Mot de passe modifié");
    await navigate({ to: "/tableau-de-bord", replace: true });
  }

  return (
    <AuthLayout title="Nouveau mot de passe">
      {state === "checking" && <p role="status">Vérification du lien…</p>}
      {state === "expired" && (
        <>
          <p>Ce lien n'est plus valable. Demandez-en un nouveau depuis la page de connexion.</p>
          <Button asChild className="mt-6 self-start">
            <Link to="/auth">Aller à la connexion</Link>
          </Button>
        </>
      )}
      {state === "ready" && (
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
          <TextField
            label="Nouveau mot de passe"
            type="password"
            autoComplete="new-password"
            hint="Au moins 8 caractères."
            value={password}
            onChange={(v) => {
              setPassword(v);
              setError(undefined);
            }}
            error={error}
          />
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Un instant…" : "Enregistrer"}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
