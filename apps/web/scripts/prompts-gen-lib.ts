import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";

import fg from "fast-glob";
import { dirname, normalize } from "pathe";

import { generatePromptModules } from "../src/server/core/ai/prompt-kit/prompt-generator";
import { readPromptFile } from "../src/server/core/ai/prompt-kit/prompt-parse";

export const SOURCE_GLOB = "src/server/**/prompts/**/*.md";
export const GENERATED_GLOB = "src/server/**/prompts/**/generated.ts";

export type PromptsGenMode = "check" | "write";

export type PromptsGenResult = {
  exitCode: 0 | 1;
  orphans: string[];
  removed: string[];
  stale: string[];
  written: string[];
};

export async function runPromptsGen({
  mode,
  root,
}: {
  mode: PromptsGenMode;
  root: string;
}): Promise<PromptsGenResult> {
  const paths = await fg(SOURCE_GLOB, { absolute: true, cwd: root });
  paths.sort();
  const sources = await Promise.all(paths.map((path) => readPromptFile(path)));
  const modules = generatePromptModules(sources);
  const expected = new Set(modules.map((item) => normalize(item.filePath)));
  const existingGenerated = await fg(GENERATED_GLOB, { absolute: true, cwd: root });
  existingGenerated.sort();
  const orphans = existingGenerated.filter((path) => !expected.has(normalize(path)));

  if (mode === "check") {
    const stale: string[] = [];

    for (const generated of modules) {
      const existing = await readFile(generated.filePath, "utf8").catch(() => null);

      if (existing !== generated.content) {
        stale.push(generated.filePath);
      }
    }

    return {
      exitCode: stale.length > 0 || orphans.length > 0 ? 1 : 0,
      orphans,
      removed: [],
      stale,
      written: [],
    };
  }

  const written: string[] = [];
  for (const generated of modules) {
    await mkdir(dirname(generated.filePath), { recursive: true });
    await writeFile(generated.filePath, generated.content, "utf8");
    written.push(generated.filePath);
  }

  const removed: string[] = [];
  for (const orphan of orphans) {
    await unlink(orphan);
    removed.push(orphan);
  }

  return { exitCode: 0, orphans, removed, stale: [], written };
}
