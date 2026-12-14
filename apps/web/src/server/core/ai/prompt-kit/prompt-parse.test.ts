import { describe, expect, it } from "vitest";

import { parsePromptFile } from "./prompt-parse";

const VALID = `---
id: docs-chat.system
version: 1.0.0
description: Docs assistant
owner: web-docs
kind: prompt
variables:
  - docsIndex
lastReviewed: 2026-11-25
---

# ROLE
You are the docs assistant.

# OUTPUT
Use {{docsIndex}}.
`;

describe("parsePromptFile", () => {
  it("parses frontmatter and body", () => {
    const parsed = parsePromptFile("system.md", VALID);

    expect(parsed.frontmatter.id).toBe("docs-chat.system");
    expect(parsed.frontmatter.variables).toEqual(["docsIndex"]);
    expect(parsed.body).toContain("You are the docs assistant.");
  });

  it("rejects a missing opening delimiter", () => {
    expect(() => parsePromptFile("x.md", "# ROLE\nbody")).toThrow("missing opening ---");
  });

  it("rejects invalid frontmatter", () => {
    const invalid = VALID.replace("version: 1.0.0", "version: one");
    expect(() => parsePromptFile("x.md", invalid)).toThrow("invalid frontmatter");
  });

  it("rejects malformed YAML frontmatter", () => {
    const invalid = VALID.replace("description: Docs assistant", 'description: "unterminated');
    expect(() => parsePromptFile("x.md", invalid)).toThrow("x.md: invalid frontmatter");
  });

  it("rejects a missing closing delimiter", () => {
    const invalid = VALID.slice(0, VALID.indexOf("---", 3));
    expect(() => parsePromptFile("x.md", `${invalid}still frontmatter`)).toThrow(
      "missing closing ---",
    );
  });

  it("rejects an empty body", () => {
    const invalid = VALID.slice(0, VALID.indexOf("# ROLE"));
    expect(() => parsePromptFile("x.md", invalid)).toThrow("empty body");
  });
});
