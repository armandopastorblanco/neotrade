import { Link } from "@tanstack/react-router";
import { Menu, Settings } from "lucide-react";

import { LanguageSelect } from "@/components/language-select";
import { TABS } from "@/components/nav-items";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useI18n } from "@/lib/i18n";

const menuLink =
  "flex h-12 items-center gap-3 rounded-md px-3 font-medium text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring data-[status=active]:bg-sidebar-accent data-[status=active]:text-foreground data-[status=active]:[&_svg]:text-primary";

export function MobileMenu() {
  const { m } = useI18n();
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="-mr-2.5 [&_svg]:size-6"
          aria-label={m.nav.openMenu}
        >
          <Menu aria-hidden="true" />
        </Button>
      </SheetTrigger>
      <SheetContent
        aria-describedby={undefined}
        className="flex w-4/5 max-w-xs flex-col gap-6 overflow-y-auto bg-sidebar p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <SheetTitle className="px-3 leading-11">{m.nav.menu}</SheetTitle>
        <nav aria-label={m.nav.menu} className="flex flex-1 flex-col gap-1">
          {TABS.map(({ to, label, icon: Icon }) => (
            <SheetClose key={to} asChild>
              <Link to={to} className={menuLink}>
                <Icon className="size-5" aria-hidden="true" />
                {m.nav[label]}
              </Link>
            </SheetClose>
          ))}
          <SheetClose asChild>
            <Link to="/reglages" className={menuLink}>
              <Settings className="size-5" aria-hidden="true" />
              {m.nav.settings}
            </Link>
          </SheetClose>
        </nav>
        <LanguageSelect full />
      </SheetContent>
    </Sheet>
  );
}
