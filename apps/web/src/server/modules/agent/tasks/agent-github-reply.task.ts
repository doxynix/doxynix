import type { NextRequest } from "next/server";
import { task } from "@trigger.dev/sdk";
import { dedent, escape } from "es-toolkit";

import { getActiveModels } from "@/server/core/ai/ai-constants";
import { stripModelControlTokens } from "@/server/core/ai/control-token-sanitizer";
import { wrapUntrusted } from "@/server/core/ai/untrusted-content";
import { appLogger } from "@/server/core/app-logger";
import { prisma } from "@/server/core/db";
import { getWorkspaceEntitlement } from "@/server/core/entitlements";
import { getInstallationClient } from "@/server/core/github/github-client";
import { buildRepositoryToolProfile } from "@/server/domain/ai/ai-tools";
import type { GithubMentionReply } from "@/server/domain/github-mention-reply";
import { callWithFallback } from "@/server/utils/call";
import { buildRequestStore, requestContext } from "@/server/utils/request-context";
import { TASK_CONFIGS } from "@/server/utils/task-config";

import { GITHUB_AGENT_SYSTEM_PROMPT } from "../agent.prompts";
import { agentGithubSystem } from "../prompts/generated";

export const agentGithubReplyTask = task({
  id: "agent-github-reply",
  ...TASK_CONFIGS.agentGithubReply,
  run: async (payload: GithubMentionReply) => {
    appLogger.info({
      commentId: payload.commentId,
      msg: "github_agent_reply_task_started",
      prNumber: payload.prNumber,
      repo: `${payload.owner}/${payload.repoName}`,
    });

    const activeModels = await getActiveModels();

    const entitlement = await getWorkspaceEntitlement(prisma, payload.workspaceId);

    if (entitlement == null || !entitlement.hasAccess) {
      appLogger.warn({
        msg: "github_agent_reply_skipped_no_access",
        repo: `${payload.owner}/${payload.repoName}`,
        workspaceId: payload.workspaceId,
      });

      return;
    }

    if (
      entitlement.aiTokensPerMonth != null &&
      entitlement.usedTokens >= entitlement.aiTokensPerMonth
    ) {
      appLogger.warn({
        msg: "github_agent_reply_skipped_quota_exhausted",
        repo: `${payload.owner}/${payload.repoName}`,
        workspaceId: payload.workspaceId,
      });

      return;
    }

    const installation = await prisma.githubInstallation.findFirst({
      where: {
        accountLogin: payload.owner,
        isSuspended: false,
        userId: payload.userId,
      },
    });

    if (installation == null) {
      throw new Error(`GitHub App installation not found or suspended for owner: ${payload.owner}`);
    }

    const botOctokit = getInstallationClient(Number(installation.id));

    let canTriggerAnalysis = false;

    if (typeof payload.userLogin === "string" && payload.userLogin.length > 0) {
      try {
        const { data: permission } = await botOctokit.rest.repos.getCollaboratorPermissionLevel({
          owner: payload.owner,
          repo: payload.repoName,
          username: payload.userLogin,
        });
        canTriggerAnalysis = permission.permission === "admin" || permission.permission === "write";
      } catch (error) {
        appLogger.warn({ error, msg: "github_agent_permission_lookup_failed" });
      }
    }

    let reactionId: number | undefined;

    try {
      if (payload.commentType === "issue") {
        const { data: reaction } = await botOctokit.rest.reactions.createForIssueComment({
          comment_id: payload.commentId,
          content: "eyes",
          owner: payload.owner,
          repo: payload.repoName,
        });
        reactionId = reaction.id;
      } else {
        const { data: reaction } =
          await botOctokit.rest.reactions.createForPullRequestReviewComment({
            comment_id: payload.commentId,
            content: "eyes",
            owner: payload.owner,
            repo: payload.repoName,
          });
        reactionId = reaction.id;
      }
    } catch (error) {
      appLogger.warn({ error, msg: "Failed to add initial 'eyes' reaction to comment" });
    }

    let filePathContext: string | undefined;
    let lineContext: number | undefined;
    let diffHunkContext: string | undefined;
    let threadContext = "";

    try {
      if (payload.commentType === "review") {
        const { data: targetComment } = await botOctokit.rest.pulls.getReviewComment({
          comment_id: payload.commentId,
          owner: payload.owner,
          repo: payload.repoName,
        });

        filePathContext = targetComment.path;
        lineContext = targetComment.line ?? undefined;
        diffHunkContext = targetComment.diff_hunk;

        const { data: allPrComments } = await botOctokit.rest.pulls.listReviewComments({
          owner: payload.owner,
          pull_number: payload.prNumber,
          repo: payload.repoName,
        });

        const threadRootId = targetComment.in_reply_to_id ?? targetComment.id;

        const threadComments = allPrComments
          .filter((c) => c.id === threadRootId || c.in_reply_to_id === threadRootId)
          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

        threadContext = threadComments.map((c) => `${c.user.login}: "${c.body}"`).join("\n");
      } else {
        const { data: issueComments } = await botOctokit.rest.issues.listComments({
          issue_number: payload.prNumber,
          owner: payload.owner,
          per_page: 30,
          repo: payload.repoName,
        });

        threadContext = issueComments
          .map((c) => `${c.user?.login ?? "unknown"}: "${c.body}"`)
          .join("\n");
      }
    } catch (error) {
      appLogger.error({ err: error, msg: "Failed to assemble rich GitHub conversation context" });
    }

    threadContext = stripModelControlTokens(threadContext);
    filePathContext =
      filePathContext == null ? undefined : stripModelControlTokens(filePathContext);
    diffHunkContext =
      diffHunkContext == null ? undefined : stripModelControlTokens(diffHunkContext);

    // No HTTP context here, and a synthetic NextRequest would fabricate a host, so an empty-header cast is the least-wrong option.
    const taskRequest = { headers: new Headers() } as unknown as NextRequest;

    const store = buildRequestStore({
      method: "task",
      path: "/task/agent-github-reply",
      req: taskRequest,
      requestId: `reply-${payload.commentId}`,
      userId: payload.userId,
      workspaceId: payload.workspaceId,
    });

    const latestComment = stripModelControlTokens(
      payload.commentBody.replaceAll(/@doxynix/gi, "").trim(),
    );

    return requestContext.run(store, async () => {
      const prompt = dedent`
        An authenticated user has mentioned you in a GitHub Pull Request comment thread.
        PR Number: ${payload.prNumber}

        ${filePathContext != null ? `[SPATIAL CONTEXT]\nTarget File: [[${escape(filePathContext)}]]\nTarget Line: ${lineContext ?? "unknown"}` : ""}
        ${diffHunkContext != null ? wrapUntrusted("untrusted_diff_hunk", diffHunkContext) : ""}

        ${threadContext ? wrapUntrusted("untrusted_github_thread", threadContext) : ""}

        User's Latest Comment:
        ${wrapUntrusted("untrusted_github_comment", latestComment)}

        Analyze their request and the provided conversation history.
        Use the available repository tools to investigate the repository if needed.
        Write a high-density, professional technical response in Markdown.
        Always preserve a helpful, objective, and action-oriented tone.
        ${canTriggerAnalysis ? "" : "The comment author does not have write access. Do not start analyses or imply that you changed anything. Answer from read-only tools."}
      `;

      const tools = buildRepositoryToolProfile(
        "github_agent",
        payload.userId,
        payload.workspaceId,
        payload.repoId,
        payload.branch,
      );

      if (!canTriggerAnalysis) {
        delete tools.triggerRepositoryAnalysis;
      }

      const result = await callWithFallback<unknown>({
        attemptMetadata: { operation: "agent-github-reply", workspaceId: payload.workspaceId },
        models: activeModels.AGENT,
        outputSchema: null,
        prompt,
        promptMetadata: {
          hash: agentGithubSystem.hash,
          id: agentGithubSystem.id,
          version: agentGithubSystem.version,
        },
        stepCount: 10,
        stream: false,
        system: GITHUB_AGENT_SYSTEM_PROMPT,
        taskType: "creative",
        tools,
      });

      const replyBody = typeof result === "string" ? result : JSON.stringify(result, null, 2);

      if (payload.commentType === "review") {
        await botOctokit.rest.pulls.createReplyForReviewComment({
          body: `> **@Doxynix**\n\n${replyBody}`,
          comment_id: payload.commentId,
          owner: payload.owner,
          pull_number: payload.prNumber,
          repo: payload.repoName,
        });
      } else {
        await botOctokit.rest.issues.createComment({
          body: `> **@Doxynix**\n\n${replyBody}`,
          issue_number: payload.prNumber,
          owner: payload.owner,
          repo: payload.repoName,
        });
      }

      if (reactionId != null) {
        try {
          if (payload.commentType === "issue") {
            await botOctokit.rest.reactions.deleteForIssueComment({
              comment_id: payload.commentId,
              owner: payload.owner,
              reaction_id: reactionId,
              repo: payload.repoName,
            });
          } else {
            await botOctokit.rest.reactions.deleteForPullRequestComment({
              comment_id: payload.commentId,
              owner: payload.owner,
              reaction_id: reactionId,
              repo: payload.repoName,
            });
          }
        } catch (error) {
          appLogger.warn({ error, msg: "Failed to delete initial 'eyes' reaction from comment" });
        }
      }

      try {
        if (payload.commentType === "issue") {
          await botOctokit.rest.reactions.createForIssueComment({
            comment_id: payload.commentId,
            content: "rocket",
            owner: payload.owner,
            repo: payload.repoName,
          });
        } else {
          await botOctokit.rest.reactions.createForPullRequestReviewComment({
            comment_id: payload.commentId,
            content: "rocket",
            owner: payload.owner,
            repo: payload.repoName,
          });
        }
      } catch (error) {
        appLogger.warn({ error, msg: "Failed to add final 'rocket' reaction to comment" });
      }

      return { success: true };
    });
  },
});
