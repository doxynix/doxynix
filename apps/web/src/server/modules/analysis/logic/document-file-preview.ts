import type * as z from "zod";

import { getActiveModels } from "@/server/core/ai/ai-constants";
import { wrapUntrusted } from "@/server/core/ai/untrusted-content";
import { buildRepositoryToolProfile } from "@/server/domain/ai/ai-tools";
import { callWithFallback } from "@/server/utils/call";
import { CodeOptimizer } from "@/server/utils/optimizers";

import { analysisCodeDocSystem } from "../ai/prompts/code-doc/generated";
import { buildCodeDocSystemPrompt } from "../ai/prompts-refactored";
import type { DocumentFilePreviewResult } from "../analysis.schemas";
import { DocumentFilePreviewSchema } from "../analysis.schemas";
import {
  buildContextPromptGuidance,
  buildContextSection,
  buildDocumentFallback,
  describeContextQualifier,
  getNonActionableReason,
  isBinaryLikeContent,
} from "../analysis.utils";
import type { FileActionRequest } from "../services/file-actions.service";
import { applyDocumentSurgicalEdit } from "./document-surgical-edit";

// Lives outside the file-actions service on purpose: it needs the AI tool profile, which reaches the tRPC server
export async function runDocumentFilePreview(
  userId: string,
  input: FileActionRequest,
): Promise<DocumentFilePreviewResult> {
  const rawContent = input.content.trim();
  const reference = { analysisId: input.analysisId, commitSha: input.commitSha };

  if (rawContent.length === 0) {
    return buildDocumentFallback(
      input.path,
      `The file is empty, so there is nothing useful to document yet. ${describeContextQualifier(input.nodeContext)}`,
      reference,
    );
  }

  if (isBinaryLikeContent(input.content)) {
    return buildDocumentFallback(
      input.path,
      `The file looks binary or non-textual, so documentation preview is not available. ${describeContextQualifier(input.nodeContext)}`,
      reference,
    );
  }

  const nonActionableReason = getNonActionableReason(input.path, input.content, input.nodeContext);
  if (nonActionableReason != null) {
    return buildDocumentFallback(input.path, nonActionableReason, reference);
  }

  const cleanedCode = await CodeOptimizer.cleanForTool(input.content);
  const contextSection = buildContextSection(input);
  const contextGuidance = buildContextPromptGuidance(input.nodeContext);

  const systemPrompt = [
    buildCodeDocSystemPrompt(input.language),
    "\n[CONTEXT HANDLING GUIDANCE]",
    contextGuidance,
  ].join("\n");

  const userPrompt = [
    wrapUntrusted("untrusted_target_file", cleanedCode, { path: input.path }),
    contextSection,
  ]
    .filter(Boolean)
    .join("\n");

  const activeModels = await getActiveModels();

  const result = await callWithFallback<z.infer<typeof DocumentFilePreviewSchema>>({
    attemptMetadata: {
      filePath: input.path,
      operation: "document-file-preview",
      repoId: input.repoId,
    },
    models: activeModels.WRITER,
    outputSchema: DocumentFilePreviewSchema,
    prompt: userPrompt,
    promptMetadata: {
      hash: analysisCodeDocSystem.hash,
      id: analysisCodeDocSystem.id,
      version: analysisCodeDocSystem.version,
    },
    system: systemPrompt,
    taskType: "creative",
    tools: buildRepositoryToolProfile(
      "file_action",
      userId,
      input.workspaceId,
      input.repoId,
      input.branch,
    ),
  });

  let documentedCode = input.content;

  if (Array.isArray(result.edits)) {
    for (const edit of result.edits) {
      if (edit.search && edit.replace) {
        documentedCode = applyDocumentSurgicalEdit({
          filePath: input.path,
          original: documentedCode,
          replace: edit.replace,
          search: edit.search,
        });
      }
    }
  }

  return {
    ...reference,
    confidence: result.confidence,
    documentation: documentedCode,
    edits: result.edits,
    path: input.path,
    summary: result.summary,
  };
}
