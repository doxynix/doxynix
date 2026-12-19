import type { Octokit } from "@octokit/rest";
import { task } from "@trigger.dev/sdk";
import { normalize } from "pathe";
import pm from "picomatch";
import * as z from "zod";

import { appLogger } from "@/server/core/app-logger";
import { prisma, withTransaction } from "@/server/core/db";
import { getClientContext } from "@/server/core/github/github-client";
import { trackServerEvent } from "@/server/core/posthog-events";
import { prAnalysisLogger } from "@/server/modules/analysis/tasks/pr-analysis-logger";
import { TASK_CONFIGS } from "@/server/utils/task-config";
import { taskLogger } from "@/server/utils/task-logger";

import { analysisRepo } from "../analysis.repository";
import { persistedFindingSchema } from "../analysis.schemas";
import { CommentFormatter, gitHubCommentPoster } from "../logic/comment-poster";
import { DifferentialAnalyzer } from "../logic/differential-analyzer";
import { healAndPartitionFindings } from "../logic/patch-healer";
import { mergePrBody } from "../logic/pr-body";
import { PRConfigService } from "../logic/pr-config";
import { projectResultOverview } from "../logic/project-result-overview";

const MAX_FILE_CONTENT_BYTES = 1_000_000;
const MAX_FILE_CONTENTS_BYTES = 20_000_000;
const MAX_FILE_CONTENTS_FILES = 100;

async function updateCommitStatus(
  octokit: Octokit,
  owner: string,
  repo: string,
  sha: string,
  state: "error" | "failure" | "pending" | "success",
  description: string,
  prNumber: number,
) {
  try {
    const targetUrl = `https://doxynix.space/dashboard/repo/${owner}/${repo}/pull/${prNumber}`;

    await octokit.rest.repos.createCommitStatus({
      context: "Doxynix / PR Analysis",
      description: description.slice(0, 140),
      owner,
      repo,
      sha,
      state,
      target_url: targetUrl,
    });
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    taskLogger.error(`Failed to update GitHub commit status: ${errorMsg}`);
    appLogger.warn({ error, msg: "Failed to update GitHub commit status" });
  }
}

export const analyzePrTask = task({
  id: "analyze-pr",
  ...TASK_CONFIGS.analyzePr,
  run: async (payload: {
    baseSha: string;
    headSha: string;
    owner: string;
    prAnalysisId: string;
    prNumber: number;
    repoId: string;
    repoName: string;
    workspaceId: string;
  }) => {
    let octokitInstance: null | Octokit = null;
    let userId: string | undefined;
    const startTime = Date.now();

    try {
      const repo = await prisma.repo.findFirst({
        select: { createdByUserId: true, id: true },
        where: { id: payload.repoId, workspaceId: payload.workspaceId },
      });

      if (repo == null) {
        throw new Error(`Repo with ID ${payload.repoId} not found`);
      }

      const { octokit } = await getClientContext(prisma, repo.createdByUserId, payload.owner);
      userId = repo.createdByUserId;
      octokitInstance = octokit;

      await updateCommitStatus(
        octokit,
        payload.owner,
        payload.repoName,
        payload.headSha,
        "pending",
        "Doxynix is analyzing your changes...",
        payload.prNumber,
      );

      const lastFullAnalysis = await prisma.analysis.findFirst({
        orderBy: { createdAt: "desc" },
        select: { resultJson: true },
        where: {
          repoId: payload.repoId,
          status: "DONE",
        },
      });

      const projectOverviewJson =
        lastFullAnalysis?.resultJson != null
          ? projectResultOverview(lastFullAnalysis.resultJson)
          : "{}";

      const config = await PRConfigService.getConfig(repo.id, payload.workspaceId, prisma);

      await analysisRepo.updatePRAnalysisStatus(prisma, payload.prAnalysisId, "ANALYZING");

      prAnalysisLogger.analyzeStarted(payload.repoId, payload.prNumber, config.tokenBudget);

      const ghFiles = await octokit.paginate(octokit.rest.pulls.listFiles, {
        owner: payload.owner,
        per_page: 100,
        pull_number: payload.prNumber,
        repo: payload.repoName,
      });

      const changedFiles = ghFiles.map((f) => ({
        additions: f.additions,
        deletions: f.deletions,
        filename: f.filename,
        patch: f.patch,
        previousFilename: f.previous_filename ?? null,
        status:
          f.status === "added" ||
          f.status === "modified" ||
          f.status === "removed" ||
          f.status === "renamed"
            ? f.status
            : "modified",
      }));

      await analysisRepo.storeChangedFilesSnapshot(
        prisma,
        payload.prAnalysisId,
        changedFiles.map((file) => ({
          additions: file.additions,
          deletions: file.deletions,
          filePath: file.filename,
          previousFilePath: file.previousFilename,
          status: file.status,
        })),
      );

      const isExcluded = pm(config.excludePatterns);
      const fileContents = new Map<string, string>();
      let fetchedBytes = 0;
      let fetchCapped = false;

      for (const file of changedFiles) {
        if (file.patch == null || file.status === "removed") {
          continue;
        }
        if (file.additions + file.deletions > 1000) {
          continue;
        }
        if (isExcluded(normalize(file.filename))) {
          continue;
        }
        if (
          fileContents.size >= MAX_FILE_CONTENTS_FILES ||
          fetchedBytes >= MAX_FILE_CONTENTS_BYTES
        ) {
          fetchCapped = true;
          break;
        }

        try {
          const response = await octokit.rest.repos.getContent({
            owner: payload.owner,
            path: file.filename,
            ref: payload.headSha,
            repo: payload.repoName,
          });
          if (Array.isArray(response.data) || response.data.type !== "file") {
            continue;
          }
          if (response.data.encoding !== "base64" || response.data.size > MAX_FILE_CONTENT_BYTES) {
            continue;
          }
          if (fetchedBytes + response.data.size > MAX_FILE_CONTENTS_BYTES) {
            fetchCapped = true;
            break;
          }

          fileContents.set(
            file.filename,
            Buffer.from(response.data.content, "base64").toString("utf8"),
          );
          fetchedBytes += response.data.size;
        } catch (error) {
          appLogger.warn({
            error: error instanceof Error ? error.message : String(error),
            msg: "pr_file_content_fetch_failed",
            path: file.filename,
          });
        }
      }

      if (fetchCapped) {
        appLogger.info({
          bytes: fetchedBytes,
          files: fileContents.size,
          msg: "pr_file_contents_capped",
          prNumber: payload.prNumber,
        });
      }

      const analyzer = new DifferentialAnalyzer(config);
      const result = await analyzer.analyzePRDiff(
        {
          baseSha: payload.baseSha,
          changedFiles,
          headSha: payload.headSha,
          owner: payload.owner,
          prNumber: payload.prNumber,
          repoName: payload.repoName,
        },
        projectOverviewJson,
        {
          branch: payload.headSha,
          repoId: repo.id,
          userId: repo.createdByUserId,
          workspaceId: payload.workspaceId,
        },
        fileContents,
      );

      const { commentable: validatedInlineFindings, findings: healedFindings } =
        healAndPartitionFindings({ changedFiles, findings: result.findings });

      if (result.summary && result.summary.trim().length > 0) {
        try {
          await gitHubCommentPoster.postMainDashboardComment(
            octokit,
            payload.owner,
            payload.repoName,
            payload.prNumber,
            healedFindings,
          );
          const { data: prData } = await octokit.rest.pulls.get({
            owner: payload.owner,
            pull_number: payload.prNumber,
            repo: payload.repoName,
          });

          const mergedBody = mergePrBody(prData.body, result.summary);

          await octokit.rest.pulls.update({
            body: mergedBody,
            owner: payload.owner,
            pull_number: payload.prNumber,
            repo: payload.repoName,
          });
          appLogger.info({
            msg: "PR description successfully updated with AI summary",
            prNumber: payload.prNumber,
          });
        } catch (updateError) {
          const errorMsg = updateError instanceof Error ? updateError.message : String(updateError);
          taskLogger.error(`Failed to update PR description or post dashboard: ${errorMsg}`);
          appLogger.warn({ error: updateError, msg: "Failed to update GitHub PR description" });
        }
      }

      const finalFindings = [...healedFindings];

      if (finalFindings.length === 0) {
        finalFindings.push({
          file: changedFiles[0]?.filename ?? "README.md",
          line: 1,
          message:
            "✅ **Doxynix Analysis Summary**:\n\nReview complete. No critical vulnerabilities, architecture violations, or performance issues were found in the provided diff. The code complies with the project's established policies.",
          score: 0,
          severity: "LOW",
          suggestion: "The changes look safe. You can proceed with the review.",
          title: "Analysis Completed",
          type: "STYLE",
        });
      }

      const duration = Date.now() - startTime;
      const candidate = finalFindings.map((f) => ({
        file: f.file,
        line: f.line,
        message: f.message,
        score: f.score,
        title: f.title,
        type: f.type,
      }));

      const validated = z.array(persistedFindingSchema).safeParse(candidate);
      if (!validated.success) {
        appLogger.warn({
          analysisId: payload.prAnalysisId,
          error: z.treeifyError(validated.error),
          msg: "pr_findings_validation_failed",
        });
      }

      const completionData = {
        findingsJson: validated.success ? validated.data : candidate,
        riskScore: result.riskScore,
      };

      let completedInTransaction = false;

      if (config.commentStyle !== "OFF" && validatedInlineFindings.length > 0) {
        const { comments: syncedComments, postedCount } = await gitHubCommentPoster.postComments(
          octokit,
          payload.owner,
          payload.repoName,
          payload.prNumber,
          payload.headSha,
          validatedInlineFindings,
          config.commentStyle,
        );

        prAnalysisLogger.commentsPosted(payload.repoId, payload.prNumber, postedCount);

        if (syncedComments.length > 0) {
          const dbComments = syncedComments.map((c) => ({
            body: CommentFormatter.formatFinding(c.finding, config.commentStyle),
            filePath: c.finding.file,
            findingType: c.finding.type,
            githubCommentId: c.githubCommentId,
            line: c.finding.line,
            riskLevel: c.finding.score,
            signature: c.signature,
          }));
          await withTransaction(prisma, async (tx) => {
            await analysisRepo.addComments(tx, payload.prAnalysisId, dbComments);
            await analysisRepo.updatePRAnalysisStatus(
              tx,
              payload.prAnalysisId,
              "COMPLETED",
              completionData,
            );
          });
          completedInTransaction = true;
        }
      }

      if (!completedInTransaction) {
        await analysisRepo.updatePRAnalysisStatus(
          prisma,
          payload.prAnalysisId,
          "COMPLETED",
          completionData,
        );
      }

      await updateCommitStatus(
        octokit,
        payload.owner,
        payload.repoName,
        payload.headSha,
        "success",
        `Doxynix Analysis completed. ${healedFindings.length} findings identified.`,
        payload.prNumber,
      );

      trackServerEvent(
        "pr_analysis_completed",
        {
          analyzed_lines: result.analyzedLines,
          changed_files: result.changedFiles,
          duration_ms: duration,
          findings_count: healedFindings.length,
          findings_validated: validated.success,
          pr_analysis_id: payload.prAnalysisId,
          pr_number: payload.prNumber,
          repo_id: payload.repoId,
          risk_score: result.riskScore,
        },
        userId,
      );

      prAnalysisLogger.analyzeCompleted(
        payload.repoId,
        payload.prNumber,
        duration,
        healedFindings.length,
      );

      return {
        analysisId: payload.prAnalysisId,
        duration,
        findings: healedFindings.length,
        riskScore: result.riskScore,
        success: true,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      taskLogger.error(`CRITICAL Task Execution Failed: ${errorMsg}`);

      if (octokitInstance != null) {
        await updateCommitStatus(
          octokitInstance,
          payload.owner,
          payload.repoName,
          payload.headSha,
          "failure",
          `Doxynix Analysis failed: ${errorMsg}`,
          payload.prNumber,
        );
      }

      await analysisRepo.updatePRAnalysisStatus(prisma, payload.prAnalysisId, "FAILED", {
        error: errorMsg,
      });

      prAnalysisLogger.analyzeFailed(payload.repoId, payload.prNumber, errorMsg);

      // This task retries, so one logical run emits one event per attempt. The definitive
      // failure is the `repo_analysis_failed` (source: platform) emitted by the init.ts hooks.
      trackServerEvent(
        "pr_analysis_failed",
        {
          duration_ms: Date.now() - startTime,
          is_unexpected: !(error instanceof Error),
          pr_analysis_id: payload.prAnalysisId,
          pr_number: payload.prNumber,
          repo_id: payload.repoId,
          source: "task_attempt",
        },
        userId,
      );

      throw error;
    }
  },
});
