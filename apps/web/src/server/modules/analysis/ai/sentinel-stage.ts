import { getActiveModels, SAFETY_SETTINGS } from "@/server/core/ai/ai-constants";
import { appLogger } from "@/server/core/app-logger";
import { callWithFallback } from "@/server/utils/call";

import { type SentinelResult, sentinelSchema } from "../engine/core/analysis-result.schemas";
import { analysisSentinelSystem } from "./prompts/sentinel/generated";
import { buildSentinelSystemPrompt, buildSentinelUserPrompt } from "./prompts-refactored";

export async function executeSentinelPhase(
  instructions: string | undefined,
  analysisId: string,
): Promise<"SAFE" | "UNSAFE"> {
  let sentinelStatus: "SAFE" | "UNSAFE" = "SAFE";

  if (instructions != null && instructions.length > 5) {
    let sentinelPrompt: string;

    try {
      sentinelPrompt = buildSentinelUserPrompt(instructions);
    } catch (error) {
      // The sanitizer rejects the exact patterns this phase exists to classify, so fail closed.
      appLogger.warn({
        analysisId,
        error,
        msg: "Sentinel sanitizer rejected the instructions; treating them as unsafe",
      });

      return "UNSAFE";
    }

    try {
      const activeModels = await getActiveModels();

      const sentinelOut = await callWithFallback<SentinelResult>({
        attemptMetadata: { analysisId, phase: "sentinel" },
        models: activeModels.SENTINEL,
        outputSchema: sentinelSchema,
        prompt: sentinelPrompt,
        promptMetadata: {
          hash: analysisSentinelSystem.hash,
          id: analysisSentinelSystem.id,
          version: analysisSentinelSystem.version,
        },
        providerOptions: { google: { safetySettings: SAFETY_SETTINGS } },
        system: buildSentinelSystemPrompt(),
        taskType: "classification",
      });
      sentinelStatus = sentinelOut.status;
    } catch (error) {
      appLogger.warn({ analysisId, error: error, msg: "Sentinel unavailable, defaulting to SAFE" });
      sentinelStatus = "SAFE";
    }
  }

  return sentinelStatus;
}
