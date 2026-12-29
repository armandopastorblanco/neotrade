import { getMessages, type Messages } from "@/lib/i18n";

export function pageMeta(page: keyof Messages["meta"]) {
  const { title, description } = getMessages().meta[page];
  const full = `${title} | NeoTrade`;
  return {
    meta: [
      { title: full },
      { name: "description", content: description },
      { property: "og:title", content: full },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  };
}
