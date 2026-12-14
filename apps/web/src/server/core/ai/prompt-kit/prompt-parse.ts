import { readFile } from "node:fs/promises";

import { parse as parseYaml } from "yaml";

import { type PromptFrontmatter, PromptFrontmatterSchema } from "./prompt-schema";

export type ParsedPromptFile = {
  body: string;
  frontmatter: PromptFrontmatter;
  path: string;
};

const DELIMITER = "---";

export function parsePromptFile(path: string, source: string): ParsedPromptFile {
  const lines = source.split(/\r?\n/u);

  if (lines[0]?.trim() !== DELIMITER) {
    throw new Error(`${path}: missing opening ---`);
  }

  const closing = lines.findIndex((line, index) => index > 0 && line.trim() === DELIMITER);
  if (closing === -1) {
    throw new Error(`${path}: missing closing ---`);
  }

  let rawFrontmatter: unknown;
  try {
    rawFrontmatter = parseYaml(lines.slice(1, closing).join("\n"));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`${path}: invalid frontmatter\n${detail}`, { cause: error });
  }

  const parsed = PromptFrontmatterSchema.safeParse(rawFrontmatter);
  if (!parsed.success) {
    throw new Error(`${path}: invalid frontmatter\n${parsed.error.message}`);
  }

  const body = lines
    .slice(closing + 1)
    .join("\n")
    .trim();
  if (body.length === 0) {
    throw new Error(`${path}: empty body`);
  }

  return { body, frontmatter: parsed.data, path };
}

export async function readPromptFile(path: string): Promise<ParsedPromptFile> {
  return parsePromptFile(path, await readFile(path, "utf8"));
}
