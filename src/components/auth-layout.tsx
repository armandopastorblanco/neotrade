import type { ReactNode } from "react";

import { Brand } from "@/components/brand";
import { LanguageSelect } from "@/components/language-select";
import { PriceLadder } from "@/components/price-ladder";
import { useI18n } from "@/lib/i18n";

export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  const { m } = useI18n();
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="hidden flex-col justify-between border-r bg-sidebar p-12 lg:flex">
        <Brand className="text-xl" />
        <div className="max-w-md">
          <p className="mb-10 text-4xl leading-tight font-bold tracking-tight text-balance">
            {m.auth.tagline}
          </p>
          <PriceLadder
            currency="EUR"
            levels={{ entry_price: 100, stop_price: 92, target_price: 124 }}
          />
        </div>
        <span aria-hidden="true" />
      </aside>
      <main className="relative mx-auto flex w-full max-w-md flex-col px-5 pt-8 pb-12 lg:justify-center lg:px-8">
        <div className="mb-10 flex items-center justify-between lg:fixed lg:top-6 lg:right-6 lg:mb-0">
          <Brand className="lg:hidden" />
          <LanguageSelect />
        </div>
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{title}</h1>
        {children}
      </main>
    </div>
  );
}
