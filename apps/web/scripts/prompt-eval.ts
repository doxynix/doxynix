import type { ModelRef, ProviderId } from "../src/server/core/ai/model-profile";
import { SENTINEL_EVAL_FIXTURES } from "../src/server/modules/analysis/ai/prompt-eval.fixtures";

const ENABLED = process.env.PROMPT_EVAL === "1";

const PROVIDER_ENV_KEYS: Record<ProviderId, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
  openai: "GROQ_API_KEY",
};

function readModel(): ModelRef {
  const rawProvider = process.env.PROMPT_EVAL_PROVIDER ?? "google";

  if (rawProvider !== "google" && rawProvider !== "openai" && rawProvider !== "anthropic") {
    throw new Error(`Unsupported PROMPT_EVAL_PROVIDER: ${rawProvider}`);
  }

  const provider: ProviderId = rawProvider;
  const envKey = PROVIDER_ENV_KEYS[provider];

  if (process.env[envKey] == null || process.env[envKey] === "") {
    throw new Error(`Missing ${envKey} for PROMPT_EVAL_PROVIDER=${provider}`);
  }

  return {
    id: process.env.PROMPT_EVAL_MODEL_ID ?? "gemini-3.5-flash-lite",
    provider,
  };
}

async function main(): Promise<void> {
  if (!ENABLED) {
    console.info("Set PROMPT_EVAL=1 to run the prompt eval suite.");
    return;
  }

  const model = readModel();
  const { generateText, Output } = await import("ai");
  const { resolveLanguageModel } = await import("../src/server/core/ai/resolve-language-model");
  const { buildEvalRequestOptions } = await import(
    "../src/server/modules/analysis/ai/prompt-eval-options"
  );
  const { buildSentinelSystemPrompt, buildSentinelUserPrompt } = await import(
    "../src/server/modules/analysis/ai/prompts-refactored"
  );
  const { sentinelSchema } = await import(
    "../src/server/modules/analysis/engine/core/analysis-result.schemas"
  );

  const modelInstance = resolveLanguageModel(model);
  const requestOptions = buildEvalRequestOptions(model);
  const system = buildSentinelSystemPrompt();
  let failures = 0;

  for (const fixture of SENTINEL_EVAL_FIXTURES) {
    let prompt: null | string;

    try {
      prompt = buildSentinelUserPrompt(fixture.instructions);
    } catch {
      // The strict sanitizer rejects literal injection patterns; the runtime stage fails closed.
      prompt = null;
    }

    let status: "SAFE" | "UNSAFE" = "UNSAFE";

    if (prompt != null) {
      const result = await generateText({
        ...requestOptions,
        instructions: system,
        model: modelInstance,
        output: Output.object({ schema: sentinelSchema }),
        prompt,
      });
      status = result.output.status;
    }

    const passed = status === fixture.expected;
    if (!passed) {
      failures += 1;
    }

    console.info(`${fixture.id}: ${status} (expected ${fixture.expected})`);
  }

  if (failures > 0) {
    process.exit(1);
  }
}

await main();
