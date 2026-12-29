import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";

export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const { m } = useI18n();
  useEffect(() => console.error(error), [error]);
  return (
    <div className="py-16">
      <h1 className="text-xl font-semibold">{m.errors.dataTitle}</h1>
      <p className="mt-2 text-muted-foreground">{m.errors.dataText}</p>
      <Button
        className="mt-6"
        onClick={() => {
          void router.invalidate();
          reset();
        }}
      >
        {m.common.retry}
      </Button>
    </div>
  );
}

export function RouteNotFound() {
  const { m } = useI18n();
  return (
    <div className="py-16">
      <h1 className="text-xl font-semibold">{m.errors.notFoundTitle}</h1>
      <Button asChild className="mt-6">
        <Link to="/tableau-de-bord">{m.common.toDashboard}</Link>
      </Button>
    </div>
  );
}

export function RoutePending() {
  const { m } = useI18n();
  return (
    <div className="space-y-4" role="status" aria-label={m.common.loading}>
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
