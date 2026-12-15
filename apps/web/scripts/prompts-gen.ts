import { join } from "pathe";

import { runPromptsGen } from "./prompts-gen-lib";

const ROOT = join(import.meta.dirname, "..");
const CHECK = process.argv.includes("--check");

async function main(): Promise<void> {
  const result = await runPromptsGen({ mode: CHECK ? "check" : "write", root: ROOT });

  for (const path of result.stale) {
    console.error(`stale: ${path}`);
  }
  for (const path of result.orphans) {
    console.error(`orphan: ${path}`);
  }
  for (const path of result.written) {
    console.info(`wrote: ${path}`);
  }
  for (const path of result.removed) {
    console.info(`removed orphan: ${path}`);
  }

  if (result.exitCode !== 0) {
    console.error(`Run "bun --filter @doxynix/web prompts:gen" and commit the generated files.`);
    process.exit(result.exitCode);
  }
}

await main();
