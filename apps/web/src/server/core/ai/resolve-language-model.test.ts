import { describe, expect, it } from "vitest";

import { resolveLanguageModel } from "./resolve-language-model";

describe("resolveLanguageModel", () => {
  it.each([
    { id: "gemini-3.5-flash-lite", provider: "google" },
    { id: "gpt-6-astra", provider: "openai" },
    { id: "claude-sonnet-5-5", provider: "anthropic" },
  ] as const)("resolves a $provider model", ({ id, provider }) => {
    const model = resolveLanguageModel({ id, provider });

    expect(model).toMatchObject({ modelId: id });
  });
});
