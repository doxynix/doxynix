import { describe, expect, it } from "vitest";

import { hashPrompt } from "./prompt-version";

describe("hashPrompt", () => {
  it("is stable and changes with content", () => {
    expect(hashPrompt("a")).toBe(hashPrompt("a"));
    expect(hashPrompt("a")).not.toBe(hashPrompt("b"));
    expect(hashPrompt("a")).toHaveLength(16);
  });
});
