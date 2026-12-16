import { anthropic } from "@ai-sdk/anthropic";
import { createProviderRegistry, type LanguageModel } from "ai";

import { google } from "./google";
import type { ModelRef } from "./model-profile";
import { groq } from "./openai";

const providers = {
  anthropic,
  google,
  groq,
};

type RegistryProviderId = keyof typeof providers;

const registry = createProviderRegistry(providers);

const providerIds: Record<ModelRef["provider"], RegistryProviderId> = {
  anthropic: "anthropic",
  google: "google",
  openai: "groq",
};

export function resolveLanguageModel(model: ModelRef): LanguageModel {
  return registry.languageModel(`${providerIds[model.provider]}:${model.id}`);
}
