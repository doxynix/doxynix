import { renderDocsChatSystem } from "./prompts/docs-chat/generated";

const DOCS_PLANS = "Hobby, Pro and Team";
const DOCS_SUPPORTED_LANGUAGES = "English and Russian";

export type DocsPageSummary = {
  description?: string;
  title: string;
  url: string;
};

export function buildDocsChatSystemPrompt(pages: DocsPageSummary[]): string {
  const index = pages
    .map((page) => {
      const description = page.description == null ? "" : `: ${page.description}`;

      return `- ${page.url} — ${page.title}${description}`;
    })
    .join("\n");

  return renderDocsChatSystem({
    docsIndex: index,
    plans: DOCS_PLANS,
    supportedLanguages: DOCS_SUPPORTED_LANGUAGES,
  });
}
