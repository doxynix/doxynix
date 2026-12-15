import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import { dirname, join } from "pathe";
import { afterEach, describe, expect, it } from "vitest";

import { toPromptIdentifier } from "../src/server/core/ai/prompt-kit/prompt-generator";
import { runPromptsGen } from "./prompts-gen-lib";

const roots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "prompts-gen-"));
  roots.push(root);
  return root;
}

function markdown({
  body,
  id = "test.prompt",
  kind = "prompt",
  partials = [],
  variables = [],
}: {
  body: string;
  id?: string;
  kind?: "partial" | "prompt";
  partials?: string[];
  variables?: string[];
}): string {
  return [
    "---",
    `id: ${id}`,
    "version: 1.0.0",
    "description: test",
    "owner: test",
    `kind: ${kind}`,
    `partials: ${JSON.stringify(partials)}`,
    `variables: ${JSON.stringify(variables)}`,
    "lastReviewed: 2026-11-25",
    "---",
    "",
    body,
    "",
  ].join("\n");
}

async function writeSource(root: string, relativePath: string, content: string): Promise<string> {
  const path = join(root, relativePath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, "utf8");
  return path;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

describe("prompt generator identifiers", () => {
  it("is stable for the migrated ids", () => {
    expect(toPromptIdentifier("analysis.sentinel.system")).toBe("analysisSentinelSystem");
    expect(toPromptIdentifier("agent.title")).toBe("agentTitle");
    expect(toPromptIdentifier("docs-chat.system")).toBe("docsChatSystem");
  });
});

describe("runPromptsGen", () => {
  it("writes generated modules and removes orphan generated files", async () => {
    const root = await tempRoot();
    const sourcePath = await writeSource(
      root,
      "src/server/core/ai/prompts/test/system.md",
      markdown({ body: "Use {{name}}.", variables: ["name"] }),
    );
    const orphanPath = await writeSource(
      root,
      "src/server/core/ai/prompts/old/generated.ts",
      "// orphan\n",
    );

    const result = await runPromptsGen({ mode: "write", root });
    const generatedPath = join(dirname(sourcePath), "generated.ts");

    expect(result.exitCode).toBe(0);
    expect(result.written).toEqual([generatedPath]);
    expect(result.removed).toEqual([orphanPath]);
    await expect(readFile(generatedPath, "utf8")).resolves.toContain("export const testPrompt");
    await expect(exists(orphanPath)).resolves.toBe(false);
  });

  it("checks up-to-date generated modules", async () => {
    const root = await tempRoot();
    await writeSource(
      root,
      "src/server/core/ai/prompts/test/system.md",
      markdown({ body: "Base rule." }),
    );

    await runPromptsGen({ mode: "write", root });
    const result = await runPromptsGen({ mode: "check", root });

    expect(result.exitCode).toBe(0);
    expect(result.stale).toEqual([]);
    expect(result.orphans).toEqual([]);
  });

  it("flags missing generated modules in check mode", async () => {
    const root = await tempRoot();
    await writeSource(
      root,
      "src/server/core/ai/prompts/test/system.md",
      markdown({ body: "Base rule." }),
    );

    const result = await runPromptsGen({ mode: "check", root });

    expect(result.exitCode).toBe(1);
    expect(result.stale).toEqual([join(root, "src/server/core/ai/prompts/test/generated.ts")]);
  });

  it("flags stale generated modules in check mode", async () => {
    const root = await tempRoot();
    await writeSource(
      root,
      "src/server/core/ai/prompts/test/system.md",
      markdown({ body: "Base rule." }),
    );
    await runPromptsGen({ mode: "write", root });
    const generatedPath = join(root, "src/server/core/ai/prompts/test/generated.ts");
    await writeFile(generatedPath, "// stale\n", "utf8");

    const result = await runPromptsGen({ mode: "check", root });

    expect(result.exitCode).toBe(1);
    expect(result.stale).toEqual([generatedPath]);
  });

  it("flags orphan generated files in check mode", async () => {
    const root = await tempRoot();
    const orphanPath = await writeSource(
      root,
      "src/server/core/ai/prompts/old/generated.ts",
      "// orphan\n",
    );

    const result = await runPromptsGen({ mode: "check", root });

    expect(result.exitCode).toBe(1);
    expect(result.orphans).toEqual([orphanPath]);
    expect(result.stale).toEqual([]);
  });
});
