import { describe, expect, it } from "vitest";

import { definePrompt } from "./prompt-runtime";

describe("definePrompt", () => {
  it("renders declared variables", () => {
    const prompt = definePrompt<{ name: string }>({
      hash: "abc",
      id: "test.prompt",
      template: "Hello {{name}}",
      variables: ["name"],
      version: "1.0.0",
    });

    expect(prompt.render({ name: "Ada" })).toBe("Hello Ada");
  });
});
