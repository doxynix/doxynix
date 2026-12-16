import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { join } from "pathe";
import { describe, expect, it } from "vitest";

const WEB_ROOT = join(import.meta.dirname, "..");
const SCRIPT_PATH = join(WEB_ROOT, "scripts", "prompt-eval.ts");
const OPTIONS_PATH = join(
  WEB_ROOT,
  "src",
  "server",
  "modules",
  "analysis",
  "ai",
  "prompt-eval-options.ts",
);

describe("prompt-eval script", () => {
  it("prints the enable message and exits 0 without PROMPT_EVAL=1", () => {
    const env = { ...process.env };
    delete env.PROMPT_EVAL;

    const result = spawnSync("bun", ["scripts/prompt-eval.ts"], {
      cwd: WEB_ROOT,
      encoding: "utf8",
      env,
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Set PROMPT_EVAL=1 to run the prompt eval suite.");
  });

  it("uses the AI SDK directly without importing callWithFallback or the database layer", () => {
    const source = readFileSync(SCRIPT_PATH, "utf8");
    const optionsSource = readFileSync(OPTIONS_PATH, "utf8");

    expect(source).not.toMatch(/callWithFallback|utils\/call|core\/db/);
    expect(optionsSource).not.toMatch(/callWithFallback|utils\/call|core\/db/);
    expect(source).toContain('await import("ai")');
    expect(source).toContain("resolveLanguageModel");
    expect(source).toContain("buildEvalRequestOptions");
    expect(source).toContain("Output.object({ schema: sentinelSchema })");
  });
});
