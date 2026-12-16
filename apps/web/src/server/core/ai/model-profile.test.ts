import { describe, expect, it } from "vitest";

import { getModelProfile } from "./model-profile";

describe("getModelProfile", () => {
  it("maps Gemini 3 reasoning to thinkingLevel and disables sampling", () => {
    const profile = getModelProfile({ id: "gemini-3.5-flash-lite", provider: "google" });

    expect(profile.supportsTemperature).toBe(false);
    expect(profile.supportsTopP).toBe(false);
    expect(profile.reasoningOptions("high")).toEqual({
      google: { thinkingConfig: { thinkingLevel: "high" } },
    });
  });

  it("maps Gemini 3 none reasoning to minimal thinkingLevel", () => {
    const profile = getModelProfile({ id: "gemini-3.5-flash-lite", provider: "google" });

    expect(profile.reasoningOptions("none")).toEqual({
      google: { thinkingConfig: { thinkingLevel: "minimal" } },
    });
  });

  it("maps OpenAI reasoning to reasoningEffort", () => {
    const profile = getModelProfile({ id: "gpt-6-astra", provider: "openai" });

    expect(profile.supportsTemperature).toBe(true);
    expect(profile.supportsTopP).toBe(true);
    expect(profile.reasoningOptions("low")).toEqual({
      openai: { reasoningEffort: "low", textVerbosity: "medium" },
    });
  });

  it("maps OpenAI none reasoning to minimal reasoningEffort", () => {
    const profile = getModelProfile({ id: "gpt-6-astra", provider: "openai" });

    expect(profile.reasoningOptions("none")).toEqual({
      openai: { reasoningEffort: "minimal", textVerbosity: "medium" },
    });
  });

  it("maps Anthropic none to disabled thinking", () => {
    const profile = getModelProfile({ id: "claude-sonnet-5-5", provider: "anthropic" });

    expect(profile.supportsTemperature).toBe(true);
    expect(profile.supportsTopP).toBe(true);
    expect(profile.reasoningOptions("none")).toEqual({
      anthropic: { thinking: { type: "disabled" } },
    });
  });

  it("maps Anthropic reasoning levels to adaptive thinking with effort", () => {
    const profile = getModelProfile({ id: "claude-sonnet-5-5", provider: "anthropic" });

    expect(profile.reasoningOptions("medium")).toEqual({
      anthropic: { effort: "medium", thinking: { type: "adaptive" } },
    });
  });
});
