import { Link } from "@tanstack/react-router";
import { Settings } from "lucide-react";
import type { ReactNode } from "react";

import { Brand } from "@/components/brand";
import { LanguageSelect } from "@/components/language-select";
import { MobileMenu } from "@/components/mobile-menu";
import { TABS } from "@/components/nav-items";
import { useI18n } from "@/lib/i18n";

const sideLink =
  "flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring data-[status=active]:bg-sidebar-accent data-[status=active]:text-foreground data-[status=active]:[&_svg]:text-primary";

export function AppShell({ children }: { children: ReactNode }) {
  const { m } = useI18n();
  return (
    <div className="min-h-dvh md:pl-60">
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r bg-sidebar p-4 md:flex">
        <Link to="/tableau-de-bord" className="mb-8 px-3 pt-2" aria-label={m.nav.brandHome}>
          <Brand />
        </Link>
        <nav aria-label={m.nav.main} className="flex flex-1 flex-col gap-1">
          {TABS.map(({ to, label, icon: Icon }) => (
            <Link key={to} to={to} className={sideLink}>
              <Icon className="size-5" aria-hidden="true" />
              {m.nav[label]}
            </Link>
          ))}
        </nav>
        <LanguageSelect full className="mb-2" />
        <Link to="/reglages" className={sideLink}>
          <Settings className="size-5" aria-hidden="true" />
          {m.nav.settings}
        </Link>
      </aside>

      <header className="sticky top-0 z-40 flex items-center justify-between border-b bg-sidebar px-4 pt-[max(0.375rem,env(safe-area-inset-top))] pb-1.5 md:hidden">
        <Link to="/tableau-de-bord" aria-label={m.nav.brandHome}>
          <Brand />
        </Link>
        <MobileMenu />
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] md:px-8 md:pt-10 md:pb-16">
        {children}
      </main>
    </div>
  );
}
