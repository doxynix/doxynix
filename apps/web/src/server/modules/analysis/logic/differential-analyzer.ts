import { compact, meanBy, sumBy, uniqBy } from "es-toolkit";
import { normalize } from "pathe";
import pm from "picomatch";
import type * as z from "zod";

import { getActiveModels } from "@/server/core/ai/ai-constants";
import { AI_POLICY_CONSTANTS } from "@/server/core/ai/llm-temperature";
import { wrapUntrusted } from "@/server/core/ai/untrusted-content";
import { appLogger } from "@/server/core/app-logger";
import { buildRepositoryToolProfile } from "@/server/domain/ai/ai-tools";
import { extractAddedLinesFromPatch } from "@/server/modules/analysis/logic/git-diff-parser";
import { callWithFallback } from "@/server/utils/call";

import { analysisReviewPrSystem } from "../ai/prompts/review/pr/generated";
import { buildPrReviewSystemPrompt, buildPrReviewUserPrompt } from "../ai/prompts-refactored";
import { PrAiReviewOutputSchema } from "../analysis.schemas";
import { PROJECT_POLICY_RULES } from "../engine/core/project-policy-rules";
import { collectAstSecurityFindings } from "../engine/extractors/security-signals";
import { DECLARATION_TYPES, mapAddedLinesToNodes } from "./diff-node-mapper";
import type { DifferentialAnalysisResult, PRAnalysisConfig, PRFinding } from "./pr.types";

type PRDiffInfo = {
  baseSha: string;
  changedFiles: Array<{
    additions: number;
    changes_start?: number;
    deletions: number;
    filename: string;
    patch?: string;
  }>;
  headSha: string;
  owner: string;
  prNumber: number;
  repoName: string;
};

type PRAnalysisMetadata = {
  branch: string;
  repoId: string;
  userId: string;
  workspaceId: string;
};

export class DifferentialAnalyzer {
  private config: PRAnalysisConfig;
  private readonly isExcluded: (path: string) => boolean;

  constructor(config: PRAnalysisConfig) {
    this.config = config;
    this.isExcluded = pm(config.excludePatterns);
  }

  async analyzePRDiff(
    diffInfo: PRDiffInfo,
    projectOverviewJson: string,
    metadata: PRAnalysisMetadata,
    fileContents: Map<string, string> = new Map(),
  ): Promise<DifferentialAnalysisResult> {
    const startTime = Date.now();
    appLogger.info({
      changedFiles: diffInfo.changedFiles.length,
      focusAreas: this.config.focusAreas,
      msg: "pr_differential_analysis_started",
      owner: diffInfo.owner,
      prNumber: diffInfo.prNumber,
      repoName: diffInfo.repoName,
      tokenBudget: this.config.tokenBudget,
    });

    try {
      const relevantFiles = diffInfo.changedFiles.filter((f) => {
        const normalizedPath = normalize(f.filename);
        if (this.isExcluded(normalizedPath)) {
          return false;
        }
        return f.additions + f.deletions <= 1000;
      });

      appLogger.debug({
        excluded: diffInfo.changedFiles.length - relevantFiles.length,
        msg: "pr_files_filtered",
        relevant: relevantFiles.length,
        total: diffInfo.changedFiles.length,
      });

      if (relevantFiles.length === 0) {
        appLogger.info({ msg: "pr_no_relevant_files", prNumber: diffInfo.prNumber });
        return {
          analyzedLines: 0,
          changedFiles: 0,
          findings: [],
          riskScore: 0,
          summary: "",
          totalDuration: Date.now() - startTime,
        };
      }

      const sentinelFindings = await this.runSentinelPhase(
        relevantFiles,
        diffInfo.prNumber,
        fileContents,
      );

      const mapperFindings = await this.runMapperPhase(
        relevantFiles,
        diffInfo.prNumber,
        fileContents,
      );

      const { findings: aiFindings, summary: aiSummary } = await this.runAiReviewPhase(
        relevantFiles,
        projectOverviewJson,
        metadata,
        diffInfo.prNumber,
      );

      const allFindings = uniqBy(
        [...sentinelFindings, ...mapperFindings, ...aiFindings],
        (f) => `${f.file}:${f.line}:${f.type}:${f.message.slice(0, 30)}`,
      );
      const scoredFindings = this.applyFocusFilters(allFindings);
      const riskScore = this.calculateRiskScore(scoredFindings);

      const duration = Date.now() - startTime;
      appLogger.info({
        duration,
        findings: scoredFindings.length,
        msg: "pr_differential_analysis_completed",
        prNumber: diffInfo.prNumber,
        riskScore,
      });

      return {
        analyzedLines: sumBy(relevantFiles, (f) => f.additions + f.deletions),
        changedFiles: relevantFiles.length,
        findings: scoredFindings,
        riskScore,
        summary: aiSummary,
        totalDuration: duration,
      };
    } catch (error) {
      appLogger.error({
        error: error instanceof Error ? error.message : String(error),
        msg: "pr_differential_analysis_failed",
        prNumber: diffInfo.prNumber,
      });
      throw error;
    }
  }

  private applyFocusFilters(findings: PRFinding[]): PRFinding[] {
    if (this.config.focusAreas.length === 0) {
      return findings;
    }

    // `PRFinding["type"]` and `PRFocusArea` are deliberately different unions — widen, don't erase the check
    return findings.filter((f) => (this.config.focusAreas as string[]).includes(f.type));
  }

  private calculateRiskScore(findings: PRFinding[]): number {
    if (findings.length === 0) {
      return 0;
    }

    const avgSeverity = meanBy(findings, (f) => f.score);
    return Math.min(10, Math.ceil(avgSeverity));
  }

  private createFinding(
    file: string,
    line: number,
    content: string,
    title: string,
    score: number,
    severity: PRFinding["severity"],
    suggestion: string,
    type: PRFinding["type"] = "SECURITY",
  ): PRFinding {
    return {
      codeSnippet: content.trim(),
      file,
      line,
      message: title,
      score,
      severity,
      suggestion,
      title,
      type,
    };
  }

  private mapScoreToSeverity(score: number): PRFinding["severity"] {
    const thresholds = AI_POLICY_CONSTANTS.PR_ANALYSIS.SEVERITY_THRESHOLDS;

    if (score >= thresholds.CRITICAL) {
      return "CRITICAL";
    }
    if (score >= thresholds.HIGH) {
      return "HIGH";
    }
    if (score >= thresholds.MEDIUM) {
      return "MEDIUM";
    }
    return "LOW";
  }

  private async runAiReviewPhase(
    relevantFiles: PRDiffInfo["changedFiles"],
    projectOverviewJson: string,
    metadata: PRAnalysisMetadata,
    prNumber: number,
  ): Promise<{ findings: PRFinding[]; summary: string }> {
    try {
      const diffPayload = relevantFiles
        .map((f) => {
          if (f.patch == null) {
            return null;
          }
          return wrapUntrusted("untrusted_file_patch", f.patch, { path: f.filename });
        })
        .filter(Boolean)
        .join("\n");

      if (diffPayload.trim().length === 0) {
        return { findings: [], summary: "" };
      }

      const activeModels = await getActiveModels();

      const rawResult = await callWithFallback<z.infer<typeof PrAiReviewOutputSchema>>({
        attemptMetadata: { operation: "pr-ai-diff-review", prNumber, repoId: metadata.repoId },
        models: activeModels.POWERFUL,
        outputSchema: PrAiReviewOutputSchema,
        prompt: buildPrReviewUserPrompt({ diffPayload, projectOverviewJson }),
        promptMetadata: {
          hash: analysisReviewPrSystem.hash,
          id: analysisReviewPrSystem.id,
          version: analysisReviewPrSystem.version,
        },
        system: buildPrReviewSystemPrompt("English"),
        taskType: "classification",
        tools: buildRepositoryToolProfile(
          "pr_review",
          metadata.userId,
          metadata.workspaceId,
          metadata.repoId,
          metadata.branch,
        ),
      });

      const mappedFindings: PRFinding[] = rawResult.findings.map((f) => ({
        codeSnippet: f.codeSnippet,
        file: f.file,
        line: f.line,
        message: f.message,
        score: f.score,
        severity: this.mapScoreToSeverity(f.score),
        suggestion: f.suggestion,
        title: f.title,
        type: f.type,
      }));

      return {
        findings: mappedFindings,
        summary: rawResult.summary,
      };
    } catch (error) {
      appLogger.warn({
        error: error instanceof Error ? error.message : String(error),
        msg: "AI Diff Review failed, falling back to local static analysis only",
        prNumber,
      });
      return { findings: [], summary: "" };
    }
  }

  private async runMapperPhase(
    files: PRDiffInfo["changedFiles"],
    _prNumber: number,
    fileContents: Map<string, string>,
  ): Promise<PRFinding[]> {
    const findings: PRFinding[] = compact(
      files.map((file) => {
        if (file.patch == null) {
          return null;
        }

        const addedLines = file.patch.split("\n").filter((l) => l.startsWith("+")).length;
        const complexityRatio = addedLines / Math.max(file.additions, 1);

        if (complexityRatio > 2 || addedLines > 300) {
          return {
            file: file.filename,
            line: 1,
            message: `File contains ${addedLines} new lines. High density of changes makes review difficult.`,
            score: 5,
            severity: this.mapScoreToSeverity(5),
            suggestion: "Split the changes into several smaller logical modules or PRs.",
            title: "High change complexity",
            type: "PERFORMANCE",
          } satisfies PRFinding;
        }
        return null;
      }),
    );

    for (const file of files) {
      if (file.patch == null) {
        continue;
      }

      const content = fileContents.get(file.filename);
      if (content == null) {
        continue;
      }

      // One finding per changed declaration, not one per added line inside it.
      const seenDeclarations = new Set<string>();
      const sourceLines = content.split("\n");

      try {
        const addedLines = extractAddedLinesFromPatch(file.patch).map((change) => change.lineAfter);
        const nodes = await mapAddedLinesToNodes({ content, path: file.filename }, addedLines);

        for (const node of nodes) {
          if (!DECLARATION_TYPES.has(node.nodeType)) {
            continue;
          }

          const declarationKey = `${node.nodeType}:${node.name ?? node.line}`;
          if (seenDeclarations.has(declarationKey)) {
            continue;
          }
          seenDeclarations.add(declarationKey);

          // A bare identifier as `codeSnippet` makes `healFindingLine` match the first line
          // containing that name, moving the finding off its commentable line.
          const sourceLine = sourceLines[node.line - 1]?.trim() ?? "";

          findings.push(
            this.createFinding(
              file.filename,
              node.line,
              sourceLine.length > 0 ? sourceLine : (node.name ?? node.nodeType),
              `Changed ${node.nodeType.replaceAll("_", " ")}: ${node.name ?? "(anonymous)"}`,
              4,
              "LOW",
              "Review the changed declaration and its callers before merging.",
              "ARCHITECTURE",
            ),
          );
        }
      } catch (error) {
        appLogger.warn({
          error: error instanceof Error ? error.message : String(error),
          msg: "pr_ast_mapping_failed",
          path: file.filename,
        });
      }
    }

    return findings;
  }

  private async runSentinelPhase(
    files: PRDiffInfo["changedFiles"],
    _prNumber: number,
    fileContents: Map<string, string>,
  ): Promise<PRFinding[]> {
    const findings: PRFinding[] = [];
    const astSinkLines = new Map<string, Set<number>>();

    const astScanResults = await Promise.allSettled(
      files.map(async (file) => {
        if (file.patch == null) {
          return [];
        }

        const content = fileContents.get(file.filename);
        if (content == null) {
          return [];
        }

        const addedLines = new Set(
          extractAddedLinesFromPatch(file.patch).map((change) => change.lineAfter),
        );
        const astFindings = await collectAstSecurityFindings({
          content,
          path: file.filename,
        });

        return astFindings.filter((finding) => addedLines.has(finding.line ?? 1));
      }),
    );

    for (const result of astScanResults) {
      if (result.status === "rejected") {
        appLogger.warn({
          error: result.reason instanceof Error ? result.reason.message : String(result.reason),
          msg: "pr_ast_security_scan_failed",
        });
        continue;
      }

      for (const finding of result.value) {
        const line = finding.line ?? 1;
        const claimed = astSinkLines.get(finding.path) ?? new Set<number>();
        claimed.add(line);
        astSinkLines.set(finding.path, claimed);

        findings.push(
          this.createFinding(
            finding.path,
            line,
            finding.message,
            finding.message,
            8,
            "HIGH",
            "Replace the unsafe sink with a safe API or validate the input.",
          ),
        );
      }
    }

    const { SECRETS, SQL_INJECTION, todoPatterns, VULNERABILITIES } = PROJECT_POLICY_RULES.security;

    for (const file of files) {
      if (file.patch == null) {
        continue;
      }

      const addedLines = extractAddedLinesFromPatch(file.patch);

      for (const change of addedLines) {
        const lineContent = change.content;
        const lineNum = change.lineAfter;
        const claimedByAst = astSinkLines.get(file.filename)?.has(lineNum) ?? false;

        for (const { pattern, title } of SECRETS) {
          if (!claimedByAst && pattern.test(lineContent)) {
            findings.push(
              this.createFinding(
                file.filename,
                lineNum,
                lineContent,
                title,
                10,
                "CRITICAL",
                "Remove the secret from the code immediately and revoke it. Use Environment Variables or a Secret Manager.",
              ),
            );
          }
        }

        for (const { pattern, title } of VULNERABILITIES) {
          if (!claimedByAst && pattern.test(lineContent)) {
            findings.push(
              this.createFinding(
                file.filename,
                lineNum,
                lineContent,
                title,
                8,
                "HIGH",
                "Using unsafe functions can lead to RCE or XSS. Use safe alternatives (e.g., parameterized queries).",
              ),
            );
          }
        }

        for (const { pattern, title } of SQL_INJECTION) {
          if (!claimedByAst && pattern.test(lineContent)) {
            findings.push(
              this.createFinding(
                file.filename,
                lineNum,
                lineContent,
                title,
                9,
                "HIGH",
                "Potential SQL injection detected. Use an ORM (Prisma/Drizzle) or Parameterized Queries.",
              ),
            );
          }
        }

        for (const pattern of todoPatterns) {
          if (pattern.test(lineContent)) {
            findings.push(
              this.createFinding(
                file.filename,
                lineNum,
                lineContent,
                "TODO/FIXME marker found",
                2,
                "LOW",
                "Finish the implementation or remove the marker before merging.",
                "STYLE",
              ),
            );
          }
        }
      }
    }
    return findings;
  }
}
