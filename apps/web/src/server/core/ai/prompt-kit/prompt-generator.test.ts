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

    expect(generated).toBeDefined();
    expect(generated?.content).toContain("Shared rule.");
    expect(generated?.content).toContain("Use {{name}}.");
    expect(generated?.content).toContain("export function renderTestPrompt");
    expect(generated?.content).toContain('variables: ["name"]');
  });

  it("rejects duplicate ids", () => {
    const one = source({ body: "a", path: "/repo/a/system.md" });
    const two = source({ body: "b", path: "/repo/b/system.md" });

    expect(() => generatePromptModules([one, two])).toThrow("duplicate prompt id");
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
