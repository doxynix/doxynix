import { mkdir, readFile, writeFile } from "node:fs/promises";

import fg from "fast-glob";
import { dirname, join } from "pathe";

import { generatePromptModules } from "../src/server/core/ai/prompt-kit/prompt-generator";
import { readPromptFile } from "../src/server/core/ai/prompt-kit/prompt-parse";

const ROOT = join(import.meta.dirname, "..");
const GLOB = "src/server/**/prompts/**/*.md";
const CHECK = process.argv.includes("--check");

async function main(): Promise<void> {
  const paths = await fg(GLOB, { absolute: true, cwd: ROOT });
  const sources = await Promise.all(paths.map((path) => readPromptFile(path)));
  const modules = generatePromptModules(sources);
  let stale = 0;

  for (const generated of modules) {
    const existing = await readFile(generated.filePath, "utf8").catch(() => null);

    if (CHECK) {
      if (existing !== generated.content) {
        stale += 1;
        console.error(`stale: ${generated.filePath}`);
      }
      continue;
    }

    await mkdir(dirname(generated.filePath), { recursive: true });
    await writeFile(generated.filePath, generated.content, "utf8");
    console.info(`wrote: ${generated.filePath}`);
  }

  if (CHECK && stale > 0) {
    console.error(`Run "bun --filter @doxynix/web prompts:gen" and commit the generated files.`);
    process.exit(1);
  }
}

await main();
