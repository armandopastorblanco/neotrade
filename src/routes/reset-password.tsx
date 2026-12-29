import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { AuthLayout } from "@/components/auth-layout";
import { TextField } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { authErrorKey, type AuthErrorKey } from "@/lib/auth-errors";
import { getMessages, useI18n } from "@/lib/i18n";
import { pageMeta } from "@/lib/page-meta";
import { openedFromRecoveryLink } from "@/lib/recovery-link";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => {
    const page = pageMeta("resetPassword");
    return { meta: [...page.meta, { name: "robots", content: "noindex" }] };
  },
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { m } = useI18n();
  const navigate = useNavigate();
  const [state, setState] = useState<"checking" | "ready" | "expired">("checking");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<AuthErrorKey>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setState(openedFromRecoveryLink && data.session ? "ready" : "expired");
    });
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) {
      setError("shortPassword");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) {
      setError(authErrorKey(error));
      return;
    }
    toast.success(getMessages().auth.passwordChanged);
    await navigate({ to: "/tableau-de-bord", replace: true });
  }

  return (
    <AuthLayout title={m.meta.resetPassword.title}>
      {state === "checking" && <p role="status">{m.auth.checkingLink}</p>}
      {state === "expired" && (
        <>
          <p>{m.auth.expiredLink}</p>
          <Button asChild className="mt-6 self-start">
            <Link to="/auth">{m.auth.goToSignIn}</Link>
          </Button>
        </>
      )}
      {state === "ready" && (
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
          <TextField
            label={m.auth.newPassword}
            type="password"
            autoComplete="new-password"
            hint={m.auth.passwordHint}
            value={password}
            onChange={(v) => {
              setPassword(v);
              setError(undefined);
            }}
            error={error && m.authErrors[error]}
          />
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? m.common.moment : m.common.save}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
