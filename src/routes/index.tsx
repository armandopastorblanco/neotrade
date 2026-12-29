import { createFileRoute, redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";
import { pageMeta } from "@/lib/page-meta";

// Email and social sign-in both return here, so this page only sends people on.
export const Route = createFileRoute("/")({
  ssr: false,
  head: () => pageMeta("home"),
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    throw redirect({ to: data.user ? "/tableau-de-bord" : "/auth", replace: true });
  },
});
