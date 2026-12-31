import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { manualMovementSchema } from "@/lib/portfolio/manual";
import { columnMappingSchema } from "@/lib/portfolio/model";
import { MAX_FILE_BYTES } from "@/lib/portfolio/report";

const optionsSchema = z.object({
  mapping: columnMappingSchema.nullable().default(null),
  choices: z.record(z.string().max(64), z.string().uuid().nullable()).default({}),
  link: z.string().max(500).nullable().default(null),
  remap: z.boolean().default(false),
  seen: z.object({ fresh: z.number(), replaced: z.number() }).optional(),
});

/** The file travels beside the options. Without a file or a link, the connected sheet is read. */
function readForm(data: unknown) {
  if (!(data instanceof FormData)) throw new Error("A form is expected.");
  const file = data.get("file");
  const options: unknown = JSON.parse(String(data.get("options") ?? "{}"));
  return {
    file: file instanceof File ? file : null,
    ...optionsSchema.parse(options),
  };
}

async function inputOf({ file, link }: Pick<ReturnType<typeof readForm>, "file" | "link">) {
  // One byte more is enough to refuse it without reading it all.
  if (file) return { bytes: new Uint8Array(await file.slice(0, MAX_FILE_BYTES + 1).arrayBuffer()) };
  return link === null ? { connected: true as const } : { link };
}

/** Says what an import would do. Writes nothing. */
export const previewFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(readForm)
  .handler(async ({ data, context: { userId } }) => {
    const { previewImport } = await import("@/lib/portfolio/import.server");
    return previewImport(userId, await inputOf(data), data);
  });

/** Imports what the owner confirmed. The file is not kept, and the link never comes back. */
export const importFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(readForm)
  .handler(async ({ data, context: { userId } }) => {
    const { confirmImport } = await import("@/lib/portfolio/import.server");
    return confirmImport(userId, await inputOf(data), {
      ...data,
      seen: data.seen ?? { fresh: 0, replaced: 0 },
    });
  });

/** Adds a movement typed by hand, or changes one. */
export const saveMovement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => manualMovementSchema.parse(d))
  .handler(async ({ data, context: { userId } }) => {
    const { saveManual } = await import("@/lib/portfolio/manual.server");
    const { YahooUnavailable } = await import("@/lib/yahoo.server");
    try {
      return await saveManual(userId, data);
    } catch (error) {
      if (error instanceof YahooUnavailable) return { error: "unavailable" as const };
      throw error;
    }
  });

/** Deletes a movement typed by hand. */
export const deleteMovement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data: { id }, context: { userId } }) => {
    const { deleteManual } = await import("@/lib/portfolio/manual.server");
    return deleteManual(userId, id);
  });

/** Deletes everything the caller imported or typed, and the link of their sheet. */
export const deletePortfolio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context: { userId } }): Promise<void> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.rpc("delete_portfolio", { _user_id: userId });
    if (error) throw error;
  });
