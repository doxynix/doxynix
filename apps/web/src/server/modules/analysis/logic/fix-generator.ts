import { generateBranchName } from "@doxynix/shared";
import * as diff from "diff";
import { groupBy, uniq } from "es-toolkit";

import { getActiveModels, SAFETY_SETTINGS } from "@/server/core/ai/ai-constants";
import { appLogger } from "@/server/core/app-logger";
import type { OctokitInstance } from "@/server/core/github/github-client";
import { callWithFallback } from "@/server/utils/call";

import { analysisCodeFixerSystem } from "../ai/prompts/code-fixer/generated";
import { buildCodeFixerSystemPrompt, buildCodeFixerUserPrompt } from "../ai/prompts-refactored";
import type { FindingForFix, GeneratedDiff } from "./pr.types";
import { applySurgicalEditBlock } from "./surgical-edit";

type FixedFileContent = {
  filePath: string;
  newContent: string;
};

type FixRecommendation = {
  branch: string;
  description: string;
  diffs: GeneratedDiff[];
  estimatedImpact: number;
  fixedFiles: FixedFileContent[];
  title: string;
};

type FindingInput = {
  file: string;
  line: number;
  suggestion?: string;
  type: string;
};

const FILE_TAG_REGEX = /<file\s+path\s*=\s*["']([^"']+)["']\s*>([\S\s]*?)<\/file>/gi;

class FixGenerator {
  static async generateDiffsFromContentPublic(
    originalContents: Record<string, string>,
    fixedFiles: FixedFileContent[],
  ): Promise<GeneratedDiff[]> {
    const diffs: GeneratedDiff[] = [];

    for (const file of fixedFiles) {
      const original = originalContents[file.filePath] ?? "";
      const newContent = file.newContent;

      if (original === newContent) {
        diffs.push({
          additions: 0,
          deletions: 0,
          filePath: file.filePath,
          patch: "",
        });
        continue;
      }

      const patchText = diff.createTwoFilesPatch(
        file.filePath,
        file.filePath,
        original,
        newContent,
        "Original",
        "AI Fixed",
      );

      let additions = 0;
      let deletions = 0;

      const lines = patchText.split("\n");
      for (let i = 4; i < lines.length; i++) {
        const line = lines[i];
        if (line == null) {
          continue;
        }
        if (line.startsWith("+") && !line.startsWith("+++")) {
          additions++;
        } else if (line.startsWith("-") && !line.startsWith("---")) {
          deletions++;
        }
      }

      diffs.push({
        additions,
        deletions,
        filePath: file.filePath,
        patch: patchText,
      });

      await new Promise((resolve) => setImmediate(resolve));
    }

    return diffs;
  }

  static generateFixRecommendations(
    findings: FindingInput[],
    _fileContents: Record<string, string>,
  ): FixRecommendation[] {
    const findingsByType = groupBy(findings, (f) => f.type);

    return Object.entries(findingsByType)
      .map(([type, typeFindings]) => {
        if (typeFindings.length === 0) {
          return null;
        }

        const config = FixGenerator.getFixConfig(type, typeFindings.length);
        const affectedFiles = uniq(typeFindings.map((f) => f.file));

        const fixedFiles: FixedFileContent[] = affectedFiles.map((filePath) => ({
          filePath,
          newContent: "",
        }));

        const diffs: GeneratedDiff[] = affectedFiles.map((filePath) => ({
          additions: 0,
          deletions: 0,
          filePath,
          patch: "",
        }));

        return {
          branch: generateBranchName(),
          description: config.description,
          diffs,
          estimatedImpact: config.estimatedImpact,
          fixedFiles,
          title: config.title,
        };
      })
      .filter((fix): fix is FixRecommendation => fix !== null);
  }

  private static getFixConfig(type: string, count: number) {
    const map: Record<string, { description: string; estimatedImpact: number; title: string }> = {
      complexity: {
        description: `Refactors ${count} complex function(s)`,
        estimatedImpact: 40,
        title: "Reduce Complexity",
      },
      performance: {
        description: `Improves performance in ${count} location(s)`,
        estimatedImpact: 60,
        title: "Optimize Performance",
      },
      security: {
        description: `Addresses ${count} security vulnerability(ies) found during analysis`,
        estimatedImpact: 85,
        title: "Fix Security Issues",
      },
      style: {
        description: `Applies consistent code style to ${count} file(s)`,
        estimatedImpact: 20,
        title: "Code Style & Formatting",
      },
    };

    return (
      map[type] ?? {
        description: `Automated fixes for ${count} ${type} findings`,
        estimatedImpact: 30,
        title: `Fix ${type} issues`,
      }
    );
  }
}

export class FixService {
  private static applySearchReplace(original: string, response: string, filePath: string): string {
    const blockRegex =
      /<{7} (SEARCH|ORIGINAL)\r?\n([\S\s]*?)\r?\n={7}\r?\n([\S\s]*?)\r?\n>{7} (REPLACE|UPDATED)/g;

    const usesCrlf = original.includes("\r\n");
    let fileContent = original.replaceAll("\r\n", "\n");
    let match: RegExpExecArray | null = null;

    blockRegex.lastIndex = 0;
    while ((match = blockRegex.exec(response)) !== null) {
      const searchBlock = match[2];
      const replaceBlock = match[3];

      if (searchBlock == null || replaceBlock == null) {
        continue;
      }

      const normalizedSearch = searchBlock.replaceAll("\r\n", "\n");
      const normalizedReplace = replaceBlock.replaceAll("\r\n", "\n");

      const { content, kind, similarity } = applySurgicalEditBlock({
        fileContent,
        replaceBlock: normalizedReplace,
        searchBlock: normalizedSearch,
      });

      if (kind === "fuzzy") {
        appLogger.info({
          filePath,
          msg: `Fuzzy search-replace applied successfully (similarity score: ${Math.round(similarity * 100)}%)`,
        });
      } else if (kind === "none") {
        appLogger.error({
          failedSearchBlock: searchBlock.slice(0, 250),
          filePath,
          msg: "Surgical block match failed. Search content did not match any section.",
        });
      }

      fileContent = content;
    }

    return usesCrlf ? fileContent.replaceAll("\n", "\r\n") : fileContent;
  }

  private static parseFixedCodeResponse(
    response: string,
    originalContents: Record<string, string>,
  ): Record<string, string> {
    const fixedCode: Record<string, string> = {};

    FILE_TAG_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null = null;

    while ((match = FILE_TAG_REGEX.exec(response)) !== null) {
      const filePath = match[1]?.trim();
      const sAndRBlocks = match[2]?.trim();
      const originalContent = filePath ? originalContents[filePath] : undefined;

      if (filePath && sAndRBlocks && originalContent != null) {
        fixedCode[filePath] = FixService.applySearchReplace(originalContent, sAndRBlocks, filePath);
      }
    }

    return fixedCode;
  }

  async applyFix(
    octokit: OctokitInstance,
    input: {
      branch: string;
      defaultBranch: string;
      fixedFiles: FixedFileContent[];
      fixId: string;
      owner: string;
      repoId: string;
      repoName: string;
      title: string;
    },
  ): Promise<{ prNumber: number; prUrl: string }> {
    const { branch, defaultBranch, fixedFiles, owner, repoName, title } = input;

    appLogger.info({
      branch: input.branch,
      fixId: input.fixId,
      msg: "fix_applying",
      repoId: input.repoId,
    });

    const fileChanges: Record<string, string> = {};
    for (const file of fixedFiles) {
      fileChanges[file.filePath] = file.newContent;
    }

    try {
      const pr = await octokit.createPullRequest({
        base: defaultBranch,
        body: "This PR was automatically generated by Doxynix.",
        changes: [
          {
            commit: title,
            files: fileChanges,
          },
        ],
        head: branch,
        owner,
        repo: repoName,
        title,
        update: true,
      });

      if (pr == null) {
        throw new Error("Failed to create pull request: received null response");
      }

      appLogger.info({
        branch: input.branch,
        fixId: input.fixId,
        msg: "fix_applied",
        prNumber: pr.data.number,
        repoId: input.repoId,
      });

      return {
        prNumber: pr.data.number,
        prUrl: pr.data.html_url,
      };
    } catch (error) {
      appLogger.error({
        branch: input.branch,
        error: error instanceof Error ? error.message : String(error),
        fixId: input.fixId,
        msg: "fix_apply_failed",
        repoId: input.repoId,
      });
      throw error;
    }
  }

  async createFixFromAnalysis(input: {
    fileContents: Record<string, string>;
    findings: FindingForFix[];
    prAnalysisId?: string;
    repoContext: { framework?: string; language: string };
    repoId: string;
  }): Promise<{
    branch: string;
    diffs: GeneratedDiff[];
    estimatedImpact: number;
    fixedFiles: FixedFileContent[];
    title: string;
  }> {
    const recommendations = FixGenerator.generateFixRecommendations(
      input.findings,
      input.fileContents,
    );

    if (recommendations.length === 0) {
      throw new Error("No fix recommendations generated");
    }

    const primary = recommendations[0]!;

    try {
      const systemPrompt = buildCodeFixerSystemPrompt(input.repoContext.language || "English");
      const userPrompt = buildCodeFixerUserPrompt(input.findings, input.fileContents);

      const activeModels = await getActiveModels();

      const aiResponse = await callWithFallback<string>({
        attemptMetadata: {
          operation: "generate-fix",
          prAnalysisId: input.prAnalysisId,
          repoId: String(input.repoId),
        },
        models: activeModels.POWERFUL,
        outputSchema: null,
        prompt: userPrompt,
        promptMetadata: {
          hash: analysisCodeFixerSystem.hash,
          id: analysisCodeFixerSystem.id,
          version: analysisCodeFixerSystem.version,
        },
        providerOptions: {
          google: { safetySettings: SAFETY_SETTINGS },
        },
        stream: false,
        system: systemPrompt,
        taskType: "classification",
      });

      const fixedCodeMap = FixService.parseFixedCodeResponse(aiResponse, input.fileContents);

      const fixedFiles = primary.fixedFiles.map((file) => ({
        filePath: file.filePath,
        newContent: fixedCodeMap[file.filePath] ?? file.newContent,
      }));

      // A SEARCH block that matches nothing returns the original content; that is not a fix.
      const validFixedFiles = fixedFiles.filter(
        (f) => f.newContent.length > 0 && f.newContent !== input.fileContents[f.filePath],
      );

      if (validFixedFiles.length === 0) {
        throw new Error("AI failed to generate any fixed file content");
      }

      const diffs = await FixGenerator.generateDiffsFromContentPublic(
        input.fileContents,
        validFixedFiles,
      );

      appLogger.info({
        branch: primary.branch,
        fixedFileCount: validFixedFiles.length,
        impact: primary.estimatedImpact,
        msg: "fix_generated_from_ai",
        repoId: input.repoId,
        title: primary.title,
      });

      return {
        branch: primary.branch,
        diffs,
        estimatedImpact: primary.estimatedImpact,
        fixedFiles: validFixedFiles,
        title: primary.title,
      };
    } catch (error) {
      appLogger.error({
        error: error instanceof Error ? error.message : String(error),
        msg: "fix_generation_failed",
        prAnalysisId: input.prAnalysisId,
        repoId: input.repoId,
      });
      throw error;
    }
  }
}
