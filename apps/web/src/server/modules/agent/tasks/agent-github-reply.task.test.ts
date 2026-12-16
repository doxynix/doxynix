import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  buildToolProfile: vi.fn(),
  callWithFallback: vi.fn(),
  findInstallation: vi.fn(),
  getActiveModels: vi.fn(),
  getInstallationClient: vi.fn(),
  getWorkspaceEntitlement: vi.fn(),
  octokit: {
    rest: {
      issues: { createComment: vi.fn(), listComments: vi.fn() },
      pulls: {
        createReplyForReviewComment: vi.fn(),
        getReviewComment: vi.fn(),
        listReviewComments: vi.fn(),
      },
      reactions: {
        createForIssueComment: vi.fn(),
        createForPullRequestReviewComment: vi.fn(),
        deleteForIssueComment: vi.fn(),
        deleteForPullRequestComment: vi.fn(),
      },
      repos: { getCollaboratorPermissionLevel: vi.fn() },
    },
  },
}));

vi.mock("@trigger.dev/sdk", () => ({
  queue: (config: unknown) => config,
  task: (config: unknown) => config,
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));

vi.mock("@/server/core/db", () => ({
  prisma: { githubInstallation: { findFirst: mocks.findInstallation } },
}));

vi.mock("@/server/core/entitlements", () => ({
  getWorkspaceEntitlement: mocks.getWorkspaceEntitlement,
}));

vi.mock("@/server/core/ai/ai-constants", () => ({
  getActiveModels: mocks.getActiveModels,
}));

vi.mock("@/server/core/github/github-client", () => ({
  getInstallationClient: mocks.getInstallationClient,
}));

vi.mock("@/server/domain/ai/ai-tools", () => ({
  buildRepositoryToolProfile: mocks.buildToolProfile,
}));

vi.mock("@/server/utils/call", () => ({ callWithFallback: mocks.callWithFallback }));

import { GITHUB_AGENT_SYSTEM_PROMPT } from "../agent.prompts";
import { agentGithubReplyTask } from "./agent-github-reply.task";

const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";
const COMMENT_ID = 991;
const PR_NUMBER = 7;
const AGENT_MODELS = [{ id: "agent-model", provider: "google" }];
const TOOL_PROFILE = {
  searchCode: { description: "search" },
  triggerRepositoryAnalysis: { description: "analyze" },
};
const READ_ONLY_RULE = "The comment author does not have write access.";

type Payload = {
  branch: string;
  commentBody: string;
  commentId: number;
  commentType: "issue" | "review";
  owner: string;
  prNumber: number;
  repoId: string;
  repoName: string;
  userId: string;
  userLogin: string;
  workspaceId: string;
};

type TaskDefinition = {
  id: string;
  maxDuration: number;
  retry: { maxAttempts: number };
  run: (payload: Payload) => Promise<unknown>;
};

const TASK = agentGithubReplyTask as unknown as TaskDefinition;

const payload = (overrides: Partial<Payload> = {}): Payload => ({
  branch: "main",
  commentBody: "@doxynix why is this big?",
  commentId: COMMENT_ID,
  commentType: "issue",
  owner: "ivan",
  prNumber: PR_NUMBER,
  repoId: REPO_ID,
  repoName: "doxynix",
  userId: USER_ID,
  userLogin: "ivan",
  workspaceId: WORKSPACE_ID,
  ...overrides,
});

const ENTITLED = { aiTokensPerMonth: null, hasAccess: true, usedTokens: 0 };

type CallArgs = {
  attemptMetadata: Record<string, unknown>;
  models: unknown[];
  outputSchema: null;
  prompt: string;
  stepCount: number;
  stream: boolean;
  system: string;
  taskType: string;
  tools: unknown;
};

function callArgs(): CallArgs {
  return mocks.callWithFallback.mock.calls[0]![0] as CallArgs;
}

function loggedMessage(level: "error" | "warn"): unknown {
  return mocks.appLogger[level].mock.calls.map(
    (call: unknown[]) => (call[0] as { msg?: unknown } | undefined)?.msg,
  );
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.getActiveModels.mockResolvedValue({ AGENT: AGENT_MODELS });
  mocks.getWorkspaceEntitlement.mockResolvedValue(ENTITLED);
  mocks.findInstallation.mockResolvedValue({ id: "654321" });
  mocks.getInstallationClient.mockReturnValue(mocks.octokit);
  mocks.buildToolProfile.mockImplementation(() => ({ ...TOOL_PROFILE }));
  mocks.callWithFallback.mockResolvedValue("Use a Map for the lookup.");
  mocks.octokit.rest.repos.getCollaboratorPermissionLevel.mockResolvedValue({
    data: { permission: "write" },
  });

  mocks.octokit.rest.reactions.createForIssueComment.mockResolvedValue({ data: { id: 42 } });
  mocks.octokit.rest.reactions.createForPullRequestReviewComment.mockResolvedValue({
    data: { id: 43 },
  });
  mocks.octokit.rest.reactions.deleteForIssueComment.mockResolvedValue({});
  mocks.octokit.rest.reactions.deleteForPullRequestComment.mockResolvedValue({});
  mocks.octokit.rest.issues.createComment.mockResolvedValue({ data: { id: 1 } });
  mocks.octokit.rest.issues.listComments.mockResolvedValue({
    data: [{ body: "please take a look", user: { login: "ivan" } }],
  });
  mocks.octokit.rest.pulls.createReplyForReviewComment.mockResolvedValue({ data: { id: 2 } });
  mocks.octokit.rest.pulls.getReviewComment.mockResolvedValue({
    data: {
      created_at: "2026-01-01T00:00:04Z",
      diff_hunk: "@@ -1 +1 @@\n-const a = 1;\n+const a = 2;",
      id: 502,
      in_reply_to_id: 500,
      line: 12,
      path: "src/a.ts",
      user: { login: "ivan" },
    },
  });
  mocks.octokit.rest.pulls.listReviewComments.mockResolvedValue({
    data: [
      {
        body: "unrelated thread",
        created_at: "2026-01-01T00:00:03Z",
        id: 900,
        user: { login: "bob" },
      },
      {
        body: "answer",
        created_at: "2026-01-01T00:00:02Z",
        id: 501,
        in_reply_to_id: 500,
        user: { login: "ivan" },
      },
      { body: "root", created_at: "2026-01-01T00:00:01Z", id: 500, user: { login: "ivan" } },
      {
        body: "@doxynix why is this big?",
        created_at: "2026-01-01T00:00:04Z",
        id: 502,
        in_reply_to_id: 500,
        user: { login: "ivan" },
      },
    ],
  });
});

describe("agent-github-reply task definition", () => {
  it("runs as a single-attempt task so a retry cannot post the reply twice", () => {
    expect(TASK.id).toBe("agent-github-reply");
    expect(TASK.retry.maxAttempts).toBe(1);
    expect(TASK.maxDuration).toBe(600);
  });
});

describe("skip guards", () => {
  it("stops before GitHub when the workspace has no entitlement", async () => {
    // breaks when: an unpaid workspace still reaches the model and the comment thread.
    mocks.getWorkspaceEntitlement.mockResolvedValue(null);

    await expect(TASK.run(payload())).resolves.toBeUndefined();

    expect(mocks.findInstallation).not.toHaveBeenCalled();
    expect(mocks.getInstallationClient).not.toHaveBeenCalled();
    expect(mocks.callWithFallback).not.toHaveBeenCalled();
    expect(loggedMessage("warn")).toContain("github_agent_reply_skipped_no_access");
  });

  it("stops when the entitlement exists but access was revoked", async () => {
    mocks.getWorkspaceEntitlement.mockResolvedValue({ ...ENTITLED, hasAccess: false });

    await expect(TASK.run(payload())).resolves.toBeUndefined();

    expect(mocks.callWithFallback).not.toHaveBeenCalled();
    expect(loggedMessage("warn")).toContain("github_agent_reply_skipped_no_access");
  });

  it("stops once the workspace spent its whole monthly token quota", async () => {
    mocks.getWorkspaceEntitlement.mockResolvedValue({
      aiTokensPerMonth: 1000,
      hasAccess: true,
      usedTokens: 1000,
    });

    await expect(TASK.run(payload())).resolves.toBeUndefined();

    expect(mocks.callWithFallback).not.toHaveBeenCalled();
    expect(loggedMessage("warn")).toContain("github_agent_reply_skipped_quota_exhausted");
  });

  it("still answers one token below the quota", async () => {
    mocks.getWorkspaceEntitlement.mockResolvedValue({
      aiTokensPerMonth: 1000,
      hasAccess: true,
      usedTokens: 999,
    });

    await TASK.run(payload());

    expect(mocks.callWithFallback).toHaveBeenCalledTimes(1);
    expect(loggedMessage("warn")).not.toContain("github_agent_reply_skipped_quota_exhausted");
  });

  it("treats a null token limit as unlimited", async () => {
    mocks.getWorkspaceEntitlement.mockResolvedValue({
      aiTokensPerMonth: null,
      hasAccess: true,
      usedTokens: 5_000_000,
    });

    await TASK.run(payload());

    expect(mocks.callWithFallback).toHaveBeenCalledTimes(1);
  });
});

describe("installation lookup", () => {
  it("fails the run when the owner has no active installation", async () => {
    mocks.findInstallation.mockResolvedValue(null);

    await expect(TASK.run(payload())).rejects.toThrow(
      "GitHub App installation not found or suspended for owner: ivan",
    );

    expect(mocks.findInstallation).toHaveBeenCalledWith({
      where: { accountLogin: "ivan", isSuspended: false, userId: USER_ID },
    });
    expect(mocks.callWithFallback).not.toHaveBeenCalled();
  });

  it("authenticates the bot with a numeric installation id", async () => {
    await TASK.run(payload());

    expect(mocks.getInstallationClient).toHaveBeenCalledWith(654_321);
  });
});

describe("comment author permission", () => {
  it("removes analysis triggering for a read-only commenter", async () => {
    // breaks when: a read-only commenter can still reach triggerRepositoryAnalysis
    mocks.octokit.rest.repos.getCollaboratorPermissionLevel.mockResolvedValue({
      data: { permission: "read" },
    });

    await TASK.run(payload());

    expect(mocks.octokit.rest.repos.getCollaboratorPermissionLevel).toHaveBeenCalledWith({
      owner: "ivan",
      repo: "doxynix",
      username: "ivan",
    });

    const args = callArgs();
    expect(args.tools).toEqual({ searchCode: { description: "search" } });
    expect(args.prompt).toContain(READ_ONLY_RULE);
  });

  it("keeps analysis triggering for a write collaborator", async () => {
    mocks.octokit.rest.repos.getCollaboratorPermissionLevel.mockResolvedValue({
      data: { permission: "write" },
    });

    await TASK.run(payload());

    const args = callArgs();
    expect(args.tools).toEqual(TOOL_PROFILE);
    expect(args.prompt).not.toContain(READ_ONLY_RULE);
  });

  it("keeps analysis triggering for an admin collaborator", async () => {
    mocks.octokit.rest.repos.getCollaboratorPermissionLevel.mockResolvedValue({
      data: { permission: "admin" },
    });

    await TASK.run(payload());

    expect(callArgs().tools).toEqual(TOOL_PROFILE);
  });

  it("falls back to read-only when the permission lookup fails", async () => {
    mocks.octokit.rest.repos.getCollaboratorPermissionLevel.mockRejectedValue(new Error("403"));

    await TASK.run(payload());

    const args = callArgs();
    expect(args.tools).not.toHaveProperty("triggerRepositoryAnalysis");
    expect(args.prompt).toContain(READ_ONLY_RULE);
    expect(loggedMessage("warn")).toContain("github_agent_permission_lookup_failed");
  });

  it("skips the lookup and stays read-only when the author login is missing", async () => {
    await TASK.run(payload({ userLogin: "" }));

    const args = callArgs();
    expect(mocks.octokit.rest.repos.getCollaboratorPermissionLevel).not.toHaveBeenCalled();
    expect(args.tools).not.toHaveProperty("triggerRepositoryAnalysis");
    expect(args.prompt).toContain(READ_ONLY_RULE);
  });

  it("skips the lookup when the author login is not a non-empty string", async () => {
    await TASK.run(payload({ userLogin: undefined as unknown as string }));

    const args = callArgs();
    expect(mocks.octokit.rest.repos.getCollaboratorPermissionLevel).not.toHaveBeenCalled();
    expect(args.tools).not.toHaveProperty("triggerRepositoryAnalysis");
    expect(args.prompt).toContain(READ_ONLY_RULE);
  });
});

describe("issue comment thread", () => {
  it("answers in the thread under the mention author's identity", async () => {
    const result = await TASK.run(payload());

    expect(mocks.buildToolProfile).toHaveBeenCalledWith(
      "github_agent",
      USER_ID,
      WORKSPACE_ID,
      REPO_ID,
      "main",
    );
    expect(mocks.callWithFallback).toHaveBeenCalledTimes(1);

    const args = callArgs();
    expect(args).toMatchObject({
      attemptMetadata: { operation: "agent-github-reply", workspaceId: WORKSPACE_ID },
      models: AGENT_MODELS,
      outputSchema: null,
      stepCount: 10,
      stream: false,
      system: GITHUB_AGENT_SYSTEM_PROMPT,
      taskType: "creative",
    });
    expect(args.tools).toEqual(TOOL_PROFILE);
    expect(args.prompt).not.toContain(READ_ONLY_RULE);
    expect(args.prompt).toContain("Use the available repository tools to investigate");
    expect(args.prompt).not.toContain("searchCode or readFile");
    expect(args.prompt).toContain(`PR Number: ${PR_NUMBER}`);
    expect(args.prompt).toContain("why is this big?");
    expect(args.prompt).not.toContain("@doxynix");

    expect(mocks.octokit.rest.issues.createComment).toHaveBeenCalledWith({
      body: "> **@Doxynix**\n\nUse a Map for the lookup.",
      issue_number: PR_NUMBER,
      owner: "ivan",
      repo: "doxynix",
    });
    expect(mocks.octokit.rest.pulls.createReplyForReviewComment).not.toHaveBeenCalled();
    expect(result).toStrictEqual({ success: true });
  });

  it("lists the last 30 issue comments and falls back to unknown authors", async () => {
    mocks.octokit.rest.issues.listComments.mockResolvedValue({
      data: [
        { body: "please take a look", user: { login: "ivan" } },
        { body: "orphaned bot comment", user: null },
      ],
    });

    await TASK.run(payload());

    expect(mocks.octokit.rest.issues.listComments).toHaveBeenCalledWith({
      issue_number: PR_NUMBER,
      owner: "ivan",
      per_page: 30,
      repo: "doxynix",
    });
    expect(callArgs().prompt).toContain(
      'ivan: "please take a look"\nunknown: "orphaned bot comment"',
    );
  });

  it("still replies when the conversation history cannot be fetched", async () => {
    mocks.octokit.rest.issues.listComments.mockRejectedValue(new Error("502"));

    await TASK.run(payload());

    expect(loggedMessage("error")).toContain("Failed to assemble rich GitHub conversation context");
    expect(callArgs().prompt).not.toContain("<untrusted_github_thread");
    expect(mocks.octokit.rest.issues.createComment).toHaveBeenCalledTimes(1);
  });

  it("serialises a non-string model answer instead of emitting object coercion", async () => {
    mocks.callWithFallback.mockResolvedValue({ answer: "use a Map" });

    await TASK.run(payload());

    expect(mocks.octokit.rest.issues.createComment).toHaveBeenCalledWith(
      expect.objectContaining({
        body: '> **@Doxynix**\n\n{\n  "answer": "use a Map"\n}',
      }),
    );
  });

  it("strips the mention regardless of case", async () => {
    await TASK.run(payload({ commentBody: "@Doxynix summarize please" }));

    const { prompt } = callArgs();

    expect(prompt).toContain("summarize please");
    expect(prompt).not.toContain("@Doxynix");
  });

  it("strips model control tokens from the comment and the thread history", async () => {
    // breaks when: GitHub-controlled text reaches the prompt with a live control token
    mocks.octokit.rest.issues.listComments.mockResolvedValue({
      data: [{ body: "earlier <|think|>context", user: { login: "ivan" } }],
    });

    await TASK.run(payload({ commentBody: "@doxynix explain<<|think|>|think|> please" }));

    const { prompt } = callArgs();

    expect(prompt).toContain('ivan: "earlier context"');
    expect(prompt).toContain('<untrusted_github_thread trust="none">');
    expect(prompt).toContain("explain please");
    expect(prompt).toContain('<untrusted_github_comment trust="none">');
    expect(prompt).not.toContain("<|think|>");
  });
});

describe("review comment thread", () => {
  it("answers inline with the target file, line, diff and thread history", async () => {
    await TASK.run(payload({ commentType: "review" }));

    expect(mocks.octokit.rest.pulls.getReviewComment).toHaveBeenCalledWith({
      comment_id: COMMENT_ID,
      owner: "ivan",
      repo: "doxynix",
    });
    expect(mocks.octokit.rest.pulls.listReviewComments).toHaveBeenCalledWith({
      owner: "ivan",
      pull_number: PR_NUMBER,
      repo: "doxynix",
    });

    const { prompt } = callArgs();
    expect(prompt).toContain("Target File: [[src/a.ts]]");
    expect(prompt).toContain("Target Line: 12");
    expect(prompt).toContain('<untrusted_diff_hunk trust="none">');
    expect(prompt).toContain("@@ -1 +1 @@\n-const a = 1;\n+const a = 2;");
    // Only the root comment and its replies, oldest first: the unrelated thread is dropped.
    expect(prompt).toContain('<untrusted_github_thread trust="none">');
    expect(prompt).toContain('ivan: "root"\nivan: "answer"\nivan: "@doxynix why is this big?"');
    expect(prompt).not.toContain("unrelated thread");

    expect(mocks.octokit.rest.pulls.createReplyForReviewComment).toHaveBeenCalledWith({
      body: "> **@Doxynix**\n\nUse a Map for the lookup.",
      comment_id: COMMENT_ID,
      owner: "ivan",
      pull_number: PR_NUMBER,
      repo: "doxynix",
    });
    expect(mocks.octokit.rest.issues.createComment).not.toHaveBeenCalled();
  });

  it("strips model control tokens from the target path and diff hunk", async () => {
    // breaks when: target path or diff hunk reaches the prompt with a live control token
    mocks.octokit.rest.pulls.getReviewComment.mockResolvedValue({
      data: {
        created_at: "2026-01-01T00:00:04Z",
        diff_hunk: "@@ -1 +1 @@\n-const a <|think|>= 1;\n+const a = 2;",
        id: 502,
        in_reply_to_id: 500,
        line: 12,
        path: "src/<|THINK|>a.ts",
        user: { login: "ivan" },
      },
    });

    await TASK.run(payload({ commentType: "review" }));

    const { prompt } = callArgs();

    expect(prompt).toContain("Target File: [[src/a.ts]]");
    expect(prompt).toContain("-const a = 1;");
    expect(prompt).not.toContain("<|think|>");
    expect(prompt).not.toContain("<|THINK|>");
  });

  it("marks an unknown target line and replies to the thread root itself", async () => {
    mocks.octokit.rest.pulls.getReviewComment.mockResolvedValue({
      data: {
        created_at: "2026-01-01T00:00:01Z",
        diff_hunk: "@@ -1 +1 @@",
        id: 700,
        line: null,
        path: "src/b.ts",
        user: { login: "ivan" },
      },
    });
    mocks.octokit.rest.pulls.listReviewComments.mockResolvedValue({
      data: [
        {
          body: "root question",
          created_at: "2026-01-01T00:00:01Z",
          id: 700,
          user: { login: "ivan" },
        },
        {
          body: "later reply",
          created_at: "2026-01-01T00:00:05Z",
          id: 701,
          in_reply_to_id: 700,
          user: { login: "bob" },
        },
      ],
    });

    await TASK.run(payload({ commentType: "review" }));

    const { prompt } = callArgs();
    expect(prompt).toContain("Target Line: unknown");
    expect(prompt).toContain('ivan: "root question"\nbob: "later reply"');
  });
});

describe("reactions", () => {
  it("marks the issue comment with eyes, then swaps it for a rocket", async () => {
    await TASK.run(payload());

    expect(mocks.octokit.rest.reactions.createForIssueComment.mock.calls).toStrictEqual([
      [{ comment_id: COMMENT_ID, content: "eyes", owner: "ivan", repo: "doxynix" }],
      [{ comment_id: COMMENT_ID, content: "rocket", owner: "ivan", repo: "doxynix" }],
    ]);
    expect(mocks.octokit.rest.reactions.deleteForIssueComment).toHaveBeenCalledWith({
      comment_id: COMMENT_ID,
      owner: "ivan",
      reaction_id: 42,
      repo: "doxynix",
    });
  });

  it("uses the review-comment reaction endpoints for an inline thread", async () => {
    await TASK.run(payload({ commentType: "review" }));

    expect(mocks.octokit.rest.reactions.createForPullRequestReviewComment).toHaveBeenCalledTimes(2);
    expect(mocks.octokit.rest.reactions.deleteForPullRequestComment).toHaveBeenCalledWith({
      comment_id: COMMENT_ID,
      owner: "ivan",
      reaction_id: 43,
      repo: "doxynix",
    });
    expect(mocks.octokit.rest.reactions.createForIssueComment).not.toHaveBeenCalled();
    expect(mocks.octokit.rest.reactions.deleteForIssueComment).not.toHaveBeenCalled();
  });

  it("keeps answering when the eyes reaction is rejected", async () => {
    mocks.octokit.rest.reactions.createForIssueComment.mockRejectedValueOnce(new Error("403"));

    await TASK.run(payload());

    expect(loggedMessage("warn")).toContain("Failed to add initial 'eyes' reaction to comment");
    expect(mocks.octokit.rest.reactions.deleteForIssueComment).not.toHaveBeenCalled();
    expect(mocks.octokit.rest.issues.createComment).toHaveBeenCalledTimes(1);
  });

  it("keeps answering when the eyes reaction cannot be cleaned up", async () => {
    mocks.octokit.rest.reactions.deleteForIssueComment.mockRejectedValue(new Error("404"));

    await expect(TASK.run(payload())).resolves.toStrictEqual({ success: true });

    expect(loggedMessage("warn")).toContain(
      "Failed to delete initial 'eyes' reaction from comment",
    );
    expect(mocks.octokit.rest.reactions.createForIssueComment).toHaveBeenCalledTimes(2);
  });

  it("keeps the delivered reply when the final rocket reaction is rejected", async () => {
    mocks.octokit.rest.reactions.createForIssueComment
      .mockResolvedValueOnce({ data: { id: 42 } })
      .mockRejectedValueOnce(new Error("422"));

    await expect(TASK.run(payload())).resolves.toStrictEqual({ success: true });

    expect(loggedMessage("warn")).toContain("Failed to add final 'rocket' reaction to comment");
    expect(mocks.octokit.rest.reactions.deleteForIssueComment).toHaveBeenCalledTimes(1);
  });
});
