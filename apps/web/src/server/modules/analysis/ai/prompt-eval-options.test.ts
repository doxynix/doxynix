import { describe, expect, it } from "vitest";

import { SAFETY_SETTINGS } from "@/server/core/ai/ai-constants";

import { buildEvalRequestOptions } from "./prompt-eval-options";

describe("buildEvalRequestOptions", () => {
  it("merges Google safety settings with low reasoning options and omits temperature", () => {
    const options = buildEvalRequestOptions({
      id: "gemini-3.5-flash-lite",
      provider: "google",
    });

    expect(options.providerOptions).toEqual({
      google: {
        safetySettings: SAFETY_SETTINGS,
        thinkingConfig: { thinkingLevel: "low" },
      },
    });
    expect(options).not.toHaveProperty("temperature");
  });

  it("uses OpenAI reasoning options with a deterministic temperature", () => {
    const options = buildEvalRequestOptions({ id: "gpt-6-astra", provider: "openai" });

    expect(options.providerOptions).toEqual({
      openai: { reasoningEffort: "low", textVerbosity: "medium" },
    });
    expect(options.temperature).toBe(0);
  });

  it("uses Anthropic adaptive reasoning options with a deterministic temperature", () => {
    const options = buildEvalRequestOptions({
      id: "claude-sonnet-5-5",
      provider: "anthropic",
    });

    expect(options.providerOptions).toEqual({
      anthropic: { effort: "low", thinking: { type: "adaptive" } },
    });
    expect(options.temperature).toBe(0);
  });
});
