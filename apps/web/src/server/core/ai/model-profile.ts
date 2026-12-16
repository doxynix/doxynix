import type { AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import type { GoogleLanguageModelOptions } from "@ai-sdk/google";
import type { OpenAILanguageModelResponsesOptions } from "@ai-sdk/openai";
import type { generateText } from "ai";

export type ProviderId = "anthropic" | "google" | "openai";
export type ReasoningLevel = "high" | "low" | "medium" | "none";

export type ModelRef = {
  id: string;
  provider: ProviderId;
};

export type ProviderOptions = NonNullable<Parameters<typeof generateText>[0]["providerOptions"]>;

export type ModelProfile = {
  id: string;
  provider: ProviderId;
  reasoningOptions: (level: ReasoningLevel) => ProviderOptions;
  supportsTemperature: boolean;
  supportsTopP: boolean;
};

function googleReasoning(level: ReasoningLevel): ProviderOptions {
  return {
    google: {
      thinkingConfig: {
        thinkingLevel: level === "none" ? "minimal" : level,
      },
    } satisfies GoogleLanguageModelOptions,
  };
}

function openAiReasoning(level: ReasoningLevel): ProviderOptions {
  return {
    openai: {
      reasoningEffort: level === "none" ? "minimal" : level,
      textVerbosity: "medium",
    } satisfies OpenAILanguageModelResponsesOptions,
  };
}

function anthropicReasoning(level: ReasoningLevel): ProviderOptions {
  return level === "none"
    ? { anthropic: { thinking: { type: "disabled" } } satisfies AnthropicLanguageModelOptions }
    : {
        anthropic: {
          effort: level,
          thinking: { type: "adaptive" },
        } satisfies AnthropicLanguageModelOptions,
      };
}

export function getModelProfile(model: ModelRef): ModelProfile {
  switch (model.provider) {
    case "google": {
      return {
        id: model.id,
        provider: "google",
        reasoningOptions: googleReasoning,
        supportsTemperature: false,
        supportsTopP: false,
      };
    }
    case "openai": {
      return {
        id: model.id,
        provider: "openai",
        reasoningOptions: openAiReasoning,
        supportsTemperature: true,
        supportsTopP: true,
      };
    }
    case "anthropic": {
      return {
        id: model.id,
        provider: "anthropic",
        reasoningOptions: anthropicReasoning,
        supportsTemperature: true,
        supportsTopP: true,
      };
    }
  }
}
