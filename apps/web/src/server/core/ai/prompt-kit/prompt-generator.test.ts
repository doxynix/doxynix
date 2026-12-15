import { describe, expect, it } from "vitest";

import { generatePromptModules, toPromptIdentifier } from "./prompt-generator";
import type { ParsedPromptFile } from "./prompt-parse";

function source(
  overrides: Partial<ParsedPromptFile> & Pick<ParsedPromptFile, "body" | "path">,
): ParsedPromptFile {
  return {
    body: overrides.body,
    frontmatter: {
      description: "test",
      id: "test.prompt",
      kind: "prompt",
      lastReviewed: "2026-11-25",
      modelsTested: [],
      owner: "test",
      partials: [],
      tags: [],
      variables: [],
      version: "1.0.0",
      ...overrides.frontmatter,
    },
    path: overrides.path,
  };
}

describe("toPromptIdentifier", () => {
  it("converts dotted ids to camelCase", () => {
    expect(toPromptIdentifier("agent.github-system")).toBe("agentGithubSystem");
    expect(toPromptIdentifier("docs-chat.system")).toBe("docsChatSystem");
  });

  it("prefixes ids that start with a digit", () => {
    expect(toPromptIdentifier("3d.prompt")).toBe("prompt3dPrompt");
  });
});

describe("generatePromptModules", () => {
  it("embeds partials and emits a typed render function", () => {
    const partial = source({
      body: "Shared rule.",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "shared.rule",
        kind: "partial",
      },
      path: "/repo/prompts/_shared/rule.md",
    });
    const prompt = source({
      body: "Use {{name}}.",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "test.prompt",
        partials: ["shared.rule"],
        variables: ["name"],
      },
      path: "/repo/prompts/test/system.md",
    });

    const modules = generatePromptModules([partial, prompt]);
    const generated = modules.find(
      (module) => module.filePath === "/repo/prompts/test/generated.ts",
    );
    const shared = modules.find(
      (module) => module.filePath === "/repo/prompts/_shared/generated.ts",
    );

    expect(generated).toBeDefined();
    expect(shared).toBeDefined();
    expect(generated?.content).toContain("Shared rule.");
    expect(generated?.content).toContain("Use {{name}}.");
    expect(generated?.content).toContain("Excluded from Biome, Oxlint, and cspell.");
    expect(generated?.content).toContain("export function renderTestPrompt");
    expect(generated?.content).toContain('variables: ["name"]');
  });

  it("accepts a declared variable used only by an embedded partial", () => {
    const partial = source({
      body: "Shared {{name}}.",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "shared.rule",
        kind: "partial",
        variables: ["name"],
      },
      path: "/repo/prompts/_shared/rule.md",
    });
    const prompt = source({
      body: "Base rule.",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "test.prompt",
        partials: ["shared.rule"],
        variables: ["name"],
      },
      path: "/repo/prompts/test/system.md",
    });

    const modules = generatePromptModules([partial, prompt]);
    const generated = modules.find(
      (module) => module.filePath === "/repo/prompts/test/generated.ts",
    );

    expect(generated?.content).toContain("Shared {{name}}.");
    expect(generated?.content).toContain("Base rule.");
    expect(generated?.content).toContain('variables: ["name"]');
    expect(generated?.content).toContain("export function renderTestPrompt");
  });

  it("rejects undeclared variables", () => {
    const prompt = source({ body: "Use {{name}}.", path: "/repo/test/system.md" });

    expect(() => generatePromptModules([prompt])).toThrow('variable "name" is not declared');
  });

  it("rejects unused declared variables", () => {
    const prompt = source({
      body: "No variables here.",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "test.prompt",
        variables: ["name"],
      },
      path: "/repo/test/system.md",
    });

    expect(() => generatePromptModules([prompt])).toThrow('declared variable "name" is not used');
  });

  it("rejects a resolved prompt longer than the limit", () => {
    const partial = source({
      body: "x".repeat(12_001),
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "shared.rule",
        kind: "partial",
      },
      path: "/repo/prompts/_shared/rule.md",
    });
    const prompt = source({
      body: "y".repeat(12_001),
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "test.prompt",
        partials: ["shared.rule"],
      },
      path: "/repo/prompts/test/system.md",
    });

    expect(() => generatePromptModules([partial, prompt])).toThrow(
      "prompt exceeds 24000 characters",
    );
  });

  it("rejects unknown partials", () => {
    const prompt = source({
      body: "Base rule.",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "test.prompt",
        partials: ["missing.rule"],
      },
      path: "/repo/test/system.md",
    });

    expect(() => generatePromptModules([prompt])).toThrow('unknown partial "missing.rule"');
  });

  it("rejects references that are not partials", () => {
    const other = source({
      body: "Other prompt.",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "other.prompt",
      },
      path: "/repo/other/system.md",
    });
    const prompt = source({
      body: "Base rule.",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "test.prompt",
        partials: ["other.prompt"],
      },
      path: "/repo/test/system.md",
    });

    expect(() => generatePromptModules([other, prompt])).toThrow('"other.prompt" is not a partial');
  });

  it("rejects duplicate ids", () => {
    const one = source({ body: "a", path: "/repo/a/system.md" });
    const two = source({ body: "b", path: "/repo/b/system.md" });

    expect(() => generatePromptModules([one, two])).toThrow("duplicate prompt id");
  });

  it("rejects identifier collisions within a module", () => {
    const one = source({
      body: "a",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "agent.title",
      },
      path: "/repo/agent/one.md",
    });
    const two = source({
      body: "b",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "agent-title",
      },
      path: "/repo/agent/two.md",
    });

    expect(() => generatePromptModules([one, two])).toThrow(
      'duplicate prompt identifier "agentTitle"',
    );
  });

  it("rejects partial cycles", () => {
    const a = source({
      body: "a",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "a.partial",
        kind: "partial",
        partials: ["b.partial"],
      },
      path: "/repo/a.md",
    });
    const b = source({
      body: "b",
      frontmatter: {
        ...source({ body: "", path: "" }).frontmatter,
        id: "b.partial",
        kind: "partial",
        partials: ["a.partial"],
      },
      path: "/repo/b.md",
    });

    expect(() => generatePromptModules([a, b])).toThrow("partial cycle");
  });
});
