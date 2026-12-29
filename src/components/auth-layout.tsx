import type { ReactNode } from "react";

import { Brand } from "@/components/brand";
import { PriceLadder } from "@/components/price-ladder";

export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="hidden flex-col justify-between border-r bg-sidebar p-12 lg:flex">
        <Brand className="text-xl" />
        <div className="max-w-md">
          <p className="mb-10 text-4xl leading-tight font-bold tracking-tight text-balance">
            Une entrée, un stop, un objectif. Avant chaque trade.
          </p>
          <PriceLadder levels={{ entry_price: 100, stop_price: 92, target_price: 124 }} />
        </div>
        <span aria-hidden="true" />
      </aside>
      <main className="mx-auto flex w-full max-w-md flex-col px-5 pt-8 pb-12 lg:justify-center lg:px-8">
        <Brand className="mb-10 lg:hidden" />
        <h1 className="mb-6 text-3xl font-bold tracking-tight">{title}</h1>
        {children}
      </main>
    </div>
  );
}
