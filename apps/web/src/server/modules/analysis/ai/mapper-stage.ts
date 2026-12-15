import { getActiveModels, SAFETY_SETTINGS } from "@/server/core/ai/ai-constants";
import { isSchemaMismatchError } from "@/server/core/ai/schema-mismatch";
import { appLogger } from "@/server/core/app-logger";
import { buildRepositoryToolProfile } from "@/server/domain/ai/ai-tools";
import { callWithFallback } from "@/server/utils/call";

import {
  normalizeProjectMapOutput,
  projectMapGenerationSchema,
} from "../engine/core/ai-result-normalize";
import type { ProjectMap } from "../engine/core/analysis-result.schemas";
import type { RepositoryEvidence } from "../engine/core/discovery.types";
import type { RepoMetrics } from "../engine/core/metrics.types";
import { buildMapperSkeleton } from "../logic/mapper-skeleton";
import { analysisMapperSystem } from "./prompts/mapper/generated";
import { buildMapperSystemPrompt, buildMapperUserPrompt } from "./prompts-refactored";

export async function executeMapperPhase(
  validFiles: { content: string; path: string }[],
  hardMetrics: RepoMetrics,
  evidence: RepositoryEvidence,
  analysisId: string,
  userId: string,
  workspaceId: string,
  repoId: string,
  branch: string,
): Promise<ProjectMap> {
  const MAX_MAPPER_CHARS = 1_500_000;
  const mapContext = buildMapperSkeleton(validFiles, hardMetrics, evidence).slice(
    0,
    MAX_MAPPER_CHARS,
  );

  const activeModels = await getActiveModels();

  try {
    const raw = await callWithFallback<unknown>({
      attemptMetadata: { analysisId, phase: "mapper" },
      models: activeModels.CARTOGRAPHER,
      outputSchema: projectMapGenerationSchema,
      prompt: buildMapperUserPrompt(mapContext),
      promptMetadata: {
        hash: analysisMapperSystem.hash,
        id: analysisMapperSystem.id,
        version: analysisMapperSystem.version,
      },
      providerOptions: {
        google: {
          safetySettings: SAFETY_SETTINGS,
        },
      },
      system: buildMapperSystemPrompt(),
      taskType: "reasoning",
      tools: buildRepositoryToolProfile("mapper", userId, workspaceId, repoId, branch),
    });

    const projectMap = normalizeProjectMapOutput(raw);

    appLogger.debug({
      analysisId,
      msg: "Project map generated",
      projectMap: projectMap,
      projectMapSummary: Object.keys(projectMap.modules).length,
    });

    return projectMap;
  } catch (error) {
    if (isSchemaMismatchError(error)) {
      appLogger.warn({
        analysisId,
        error,
        msg: "Mapper schema mismatch; using skeleton fallback",
      });
      return normalizeProjectMapOutput({
        modules: hardMetrics.documentationInput?.architecture.modules.map((module) => ({
          path: module.path,
          responsibility: module.categories.join(", ") || "Core module",
          type: module.categories[0] ?? "module",
        })),
        overview: "Topology inferred from static analysis after mapper schema mismatch.",
      });
    }

    appLogger.warn({
      analysisId,
      error,
      msg: "Mapper stage failed",
    });
    throw error;
  }
}
