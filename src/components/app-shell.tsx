import { Link } from "@tanstack/react-router";
import { Calculator, Eye, LayoutDashboard, NotebookPen, Settings, Target } from "lucide-react";
import type { ReactNode } from "react";

import { Brand } from "@/components/brand";

const TABS = [
  { to: "/tableau-de-bord", label: "Tableau de bord", short: "Tableau", icon: LayoutDashboard },
  { to: "/opportunites", label: "Opportunités", short: "Opportunités", icon: Target },
  { to: "/watchlist", label: "Watchlist", short: "Watchlist", icon: Eye },
  { to: "/journal", label: "Journal", short: "Journal", icon: NotebookPen },
  { to: "/calculateur", label: "Calculateur", short: "Calculateur", icon: Calculator },
] as const;

const sideLink =
  "flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring data-[status=active]:bg-sidebar-accent data-[status=active]:text-foreground data-[status=active]:[&_svg]:text-primary";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh md:pl-60">
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r bg-sidebar p-4 md:flex">
        <Link to="/tableau-de-bord" className="mb-8 px-3 pt-2" aria-label="NeoTrade, accueil">
          <Brand />
        </Link>
        <nav aria-label="Navigation principale" className="flex flex-1 flex-col gap-1">
          {TABS.map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} className={sideLink}>
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </Link>
          ))}
        </nav>
        <Link to="/reglages" className={sideLink}>
          <Settings className="size-5" aria-hidden="true" />
          Réglages
        </Link>
      </aside>

      <div className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 md:hidden">
        <Link to="/tableau-de-bord" aria-label="NeoTrade, accueil">
          <Brand />
        </Link>
        <Link
          to="/reglages"
          aria-label="Réglages"
          className="-mr-2 flex size-11 items-center justify-center rounded-md text-muted-foreground data-[status=active]:text-primary"
        >
          <Settings className="size-5" aria-hidden="true" />
        </Link>
      </div>

      <main className="mx-auto max-w-6xl px-4 pt-3 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-8 md:pt-10 md:pb-16">
        {children}
      </main>

      <nav
        aria-label="Navigation principale"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {TABS.map(({ to, label, short, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            aria-label={label}
            className="relative flex h-16 min-w-0 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium text-muted-foreground before:absolute before:inset-x-4 before:top-0 before:h-0.5 before:rounded-b-full data-[status=active]:text-foreground data-[status=active]:before:bg-primary data-[status=active]:[&_svg]:text-primary"
          >
            <Icon className="size-5" aria-hidden="true" />
            {short}
          </Link>
        ))}
      </nav>
    </div>
  );
}
