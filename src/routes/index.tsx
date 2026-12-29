import { createFileRoute, redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";

const description =
  "Suivez vos opportunités, votre watchlist et votre journal de trading, et calculez la taille de chaque position.";

// Email and social sign-in both return here, so this page only sends people on.
export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "NeoTrade, suivi de trading" },
      { name: "description", content: description },
      { property: "og:title", content: "NeoTrade, suivi de trading" },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    throw redirect({ to: data.user ? "/tableau-de-bord" : "/auth", replace: true });
  },
});
