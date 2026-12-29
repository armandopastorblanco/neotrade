import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Languages } from "lucide-react";
import { toast } from "sonner";

import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { saveLanguage } from "@/lib/data";
import { getMessages, isLang, LANGUAGES, setLang, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function LanguageSelect({
  full = false,
  className,
}: {
  full?: boolean;
  className?: string;
}) {
  const { lang, m } = useI18n();
  const queryClient = useQueryClient();
  const router = useRouter();
  const name = LANGUAGES.find((l) => l.value === lang)?.label ?? lang;

  function change(value: string) {
    if (!isLang(value)) return;
    setLang(value);
    void router.invalidate(); // Page titles follow the language.
    saveLanguage(queryClient, value).catch(() =>
      toast.error(getMessages().errors.languageNotSaved),
    );
  }

  return (
    <Select value={lang} onValueChange={change}>
      <SelectTrigger
        aria-label={`${m.common.language} : ${name}`}
        className={cn("gap-2 text-sm font-medium", !full && "w-auto", className)}
      >
        <div className="flex items-center gap-2">
          <Languages className="size-5 text-muted-foreground" aria-hidden="true" />
          {full ? name : lang.toUpperCase()}
        </div>
      </SelectTrigger>
      <SelectContent align="end">
        {LANGUAGES.map((l) => (
          <SelectItem key={l.value} value={l.value} lang={l.value}>
            {l.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
