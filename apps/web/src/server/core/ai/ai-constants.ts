import type { GoogleLanguageModelOptions } from "@ai-sdk/google";
import { get } from "@vercel/global-config";
import * as z from "zod";

import { appLogger } from "@/server/core/app-logger";

import type { ModelRef } from "./model-profile";
import { groq } from "./openai";

export { groq };

const AI_MODEL_ROLES = [
  "AGENT",
  "ARCHITECT",
  "CARTOGRAPHER",
  "FALLBACK",
  "POWERFUL",
  "SENTINEL",
  "WRITER",
] as const;

type AIModelRole = (typeof AI_MODEL_ROLES)[number];

export const DEFAULT_AI_MODELS: Record<AIModelRole, ModelRef[]> = {
  AGENT: [{ id: "gemini-3.5-flash-lite", provider: "google" }],
  ARCHITECT: [{ id: "gemini-3.5-flash-lite", provider: "google" }],
  CARTOGRAPHER: [{ id: "gemini-3.5-flash-lite", provider: "google" }],
  FALLBACK: [{ id: "gemini-3.5-flash-lite", provider: "google" }],
  POWERFUL: [{ id: "gemini-3.5-flash-lite", provider: "google" }],
  SENTINEL: [{ id: "gemini-3.5-flash-lite", provider: "google" }],
  WRITER: [{ id: "gemini-3.5-flash-lite", provider: "google" }],
};

const roleSchema = z.enum(AI_MODEL_ROLES);

const aiModelsSchema = z.record(
  roleSchema,
  z.array(
    z.object({
      id: z.string().min(1),
      provider: z.enum(["anthropic", "google", "openai"]),
    }),
  ),
);

const legacyAiModelsSchema = z.record(roleSchema, z.array(z.string().min(1)));

function normalizeModels(value: unknown): Record<AIModelRole, ModelRef[]> | null {
  const parsed = aiModelsSchema.safeParse(value);
  if (parsed.success) {
    return parsed.data;
  }

  const legacy = legacyAiModelsSchema.safeParse(value);
  if (!legacy.success) {
    return null;
  }

  return Object.fromEntries(
    Object.entries(legacy.data).map(([role, ids]) => [
      role,
      ids.map((id) => ({ id, provider: "google" as const })),
    ]),
  ) as Record<AIModelRole, ModelRef[]>;
}

// Falls back to the static map when Edge Config is missing or fails schema validation.
export async function getActiveModels(): Promise<Record<AIModelRole, ModelRef[]>> {
  try {
    const remoteConfig = await get("AI_MODELS_CONFIG");

    if (remoteConfig == null) {
      return DEFAULT_AI_MODELS;
    }

    const normalized = normalizeModels(remoteConfig);
    if (normalized != null) {
      return normalized;
    }

    const parsed = aiModelsSchema.safeParse(remoteConfig);
    appLogger.error({
      error: parsed.error,
      msg: "Dynamic AI_MODELS config from Edge Config has invalid format. Falling back to static default.",
    });
  } catch (error) {
    appLogger.warn({
      error,
      msg: "Vercel Edge Config is unavailable. Operating on static AI_MODELS fallback.",
    });
  }

  return DEFAULT_AI_MODELS;
}

type GoogleSafetySetting = NonNullable<GoogleLanguageModelOptions["safetySettings"]>[number];

export const SAFETY_SETTINGS: GoogleSafetySetting[] = [
  { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_CIVIC_INTEGRITY", threshold: "BLOCK_NONE" },
];
