import { SAFETY_SETTINGS } from "@/server/core/ai/ai-constants";
import {
  getModelProfile,
  type ModelRef,
  type ProviderOptions,
} from "@/server/core/ai/model-profile";

const EVAL_REASONING = "low" as const;
const EVAL_TEMPERATURE = 0;

export type EvalRequestOptions = {
  providerOptions: ProviderOptions;
  temperature?: number;
};

export function buildEvalRequestOptions(model: ModelRef): EvalRequestOptions {
  const profile = getModelProfile(model);
  const providerOptions: ProviderOptions = {
    ...profile.reasoningOptions(EVAL_REASONING),
  };

  if (model.provider === "google") {
    providerOptions.google = {
      ...providerOptions.google,
      safetySettings: SAFETY_SETTINGS,
    };
  }

  return {
    providerOptions,
    ...(profile.supportsTemperature ? { temperature: EVAL_TEMPERATURE } : {}),
  };
}
