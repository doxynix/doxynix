import * as languages from "linguist-languages";

const DEFAULT_LANGUAGE_COLOR = "#cccccc";

type LinguistInfo = {
  readonly color?: string;
  readonly extensions?: readonly string[];
};

const languageByExtension = new Map<string, { color: null | string; name: string }>();
const languageColors = new Map<string, null | string>();

const languageData = languages as Record<string, LinguistInfo | undefined>;

// The dataset has no canonical winner when several languages claim one extension, and iteration order
// picks exotic registrants (`.md` → GCC Machine Description, `.rs` → RenderScript, `.php` → Hack).
// These are the extensions Doxynix renders, mapped to the language its analyzers treat them as.
const EXTENSION_LANGUAGE_OVERRIDES: Record<string, string> = {
  ".html": "HTML",
  ".m": "Objective-C",
  ".markdown": "Markdown",
  ".md": "Markdown",
  ".php": "PHP",
  ".rs": "Rust",
  ".txt": "Text",
  ".yaml": "YAML",
  ".yml": "YAML",
};

for (const [name, info] of Object.entries(languageData)) {
  if (info == null || typeof info !== "object" || !("extensions" in info)) {
    continue;
  }

  languageColors.set(name, info.color ?? null);

  for (const ext of info.extensions ?? []) {
    const normalized = ext.toLowerCase();
    if (!languageByExtension.has(normalized)) {
      languageByExtension.set(normalized, {
        color: info.color ?? null,
        name,
      });
    }
  }
}

for (const [extension, name] of Object.entries(EXTENSION_LANGUAGE_OVERRIDES)) {
  languageByExtension.set(extension, {
    color: languageColors.get(name) ?? null,
    name,
  });
}

const knownLanguageExtensions = Array.from(
  new Set(
    Object.values(languageData)
      .filter(
        (info): info is LinguistInfo =>
          info != null && typeof info === "object" && "extensions" in info,
      )
      .flatMap((language) => language.extensions ?? []),
  ),
);

function normalizeExtension(value: string) {
  return value.startsWith(".") ? value.toLowerCase() : `.${value.toLowerCase()}`;
}

function findLanguageByExtension(extension: string) {
  const normalizedExtension = normalizeExtension(extension);
  return languageByExtension.get(normalizedExtension) ?? null;
}

export function getKnownLanguageExtensions() {
  return [...knownLanguageExtensions];
}

export function getLanguageColor(languageOrExtension: null | string): string {
  if (languageOrExtension == null || languageOrExtension === "") {
    return DEFAULT_LANGUAGE_COLOR;
  }

  const normalized = languageOrExtension.toLowerCase().trim();

  for (const [name, info] of Object.entries(languageData)) {
    if (info == null || typeof info !== "object") {
      continue;
    }
    if (name.toLowerCase() === normalized) {
      return info.color ?? DEFAULT_LANGUAGE_COLOR;
    }
  }

  return findLanguageByExtension(normalized)?.color ?? DEFAULT_LANGUAGE_COLOR;
}

export function normalizeLanguageName(extension: string): string {
  return findLanguageByExtension(extension)?.name ?? extension.replace(/^\./u, "").toUpperCase();
}
