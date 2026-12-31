import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { TextField } from "@/components/fields";
import { Button } from "@/components/ui/button";
import { appSettingsQuery, saveSheetTemplate } from "@/lib/data";
import { getMessages, useI18n } from "@/lib/i18n";

const SHEET =
  /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,100})(?:[/?#]|$)/;

/** The administrator's Google Sheet template, offered to everyone in the Import tab. */
export function TemplateSetting() {
  const { m } = useI18n();
  const t = m.importer.template;
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery(appSettingsQuery);
  const [text, setText] = useState(data.sheetTemplateUrl ?? "");
  const [isWrong, setIsWrong] = useState(false);
  const save = useMutation({
    mutationFn: saveSheetTemplate,
    onSuccess: async (_, url) => {
      await queryClient.invalidateQueries({ queryKey: appSettingsQuery.queryKey });
      setText(url ?? "");
      const texts = getMessages().importer.template;
      toast.success(url ? texts.saved : texts.cleared);
    },
    onError: () => toast.error(getMessages().importer.template.failed),
  });
  return (
    <section className="mt-10">
      <h2 className="mb-4 text-lg font-semibold">{t.title}</h2>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const id = SHEET.exec(text.trim())?.[1];
          const isEmpty = !text.trim();
          setIsWrong(!isEmpty && !id);
          // Whatever link was pasted, the button opens Google's "make a copy" page.
          if (isEmpty) save.mutate(null);
          else if (id) save.mutate(`https://docs.google.com/spreadsheets/d/${id}/copy`);
        }}
      >
        <TextField
          label={t.label}
          type="url"
          inputMode="url"
          autoComplete="off"
          maxLength={500}
          value={text}
          onChange={(next) => {
            setText(next);
            setIsWrong(false);
          }}
          hint={t.hint}
          error={isWrong ? t.invalid : undefined}
        />
        <Button
          type="submit"
          variant="outline"
          className="mt-3"
          disabled={save.isPending || text.trim() === (data.sheetTemplateUrl ?? "")}
        >
          {save.isPending ? m.common.saving : m.common.save}
        </Button>
      </form>
    </section>
  );
}
