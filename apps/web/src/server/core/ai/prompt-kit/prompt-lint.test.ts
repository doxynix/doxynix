import { describe, expect, it } from "vitest";

import { lintPromptBody } from "./prompt-lint";

describe("lintPromptBody", () => {
  it("accepts a clean prompt", () => {
    expect(lintPromptBody("test.prompt", "# ROLE\nUse {{path}}.", ["path"])).toEqual([]);
  });

  it("rejects model control tokens", () => {
    expect(lintPromptBody("test.prompt", "<|think|> be nice", [])).toContain(
      "model-specific control token",
    );
  });

  it("rejects model names", () => {
    expect(lintPromptBody("test.prompt", "Optimized for Gemma 4", [])).toContain(
      "model name in prompt body",
    );
    expect(lintPromptBody("test.prompt", "Use Claude here", [])).toContain(
      "model name in prompt body",
    );
  });

  it("rejects unfinished markers", () => {
    expect(lintPromptBody("test.prompt", "TODO: write this", [])).toContain("unfinished marker");
  });

  it("rejects undeclared and missing variables", () => {
    expect(lintPromptBody("test.prompt", "Use {{path}}", [])).toContain(
      'variable "path" is not declared',
    );
    expect(lintPromptBody("test.prompt", "No variables", ["path"])).toContain(
      'declared variable "path" is not used',
    );
  });

  it("rejects unresolved variable syntax", () => {
    expect(lintPromptBody("test.prompt", "Use {{ bad-name }}.", [])).toContain(
      "unresolved variable syntax in test.prompt",
    );
  });

  it("rejects an oversized prompt", () => {
    expect(lintPromptBody("test.prompt", "x".repeat(24_001), [])).toContain(
      "prompt exceeds 24000 characters",
    );
  });
});
