import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const findMany = vi.fn();

  return {
    analysisGate: vi.fn(),
    appLogger: {
      debug: vi.fn(),
      error: vi.fn(),
      flush: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
    },
    createPRAnalysis: vi.fn(),
    findMany,
    getByRepoAndPRNumber: vi.fn(),
    getConfig: vi.fn(),
    getWorkspaceEntitlement: vi.fn(),
    hasPlanFeature: vi.fn(),
    prisma: { repo: { findMany } },
    recordAnalysisUsage: vi.fn(),
    releaseAnalysisUsage: vi.fn(),
    trigger: vi.fn(),
    updatePRAnalysis: vi.fn(),
  };
});

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/server/core/entitlements", () => ({
  analysisGate: mocks.analysisGate,
  getWorkspaceEntitlement: mocks.getWorkspaceEntitlement,
  hasPlanFeature: mocks.hasPlanFeature,
}));
vi.mock("@/server/core/usage/usage", () => ({
  recordAnalysisUsage: mocks.recordAnalysisUsage,
  releaseAnalysisUsage: mocks.releaseAnalysisUsage,
}));
vi.mock("@/server/modules/analysis/logic/pr-config", () => ({
  PRConfigService: { getConfig: mocks.getConfig },
}));
vi.mock("../analysis.repository", () => ({
  analysisRepo: {
    createPRAnalysis: mocks.createPRAnalysis,
    getByRepoAndPRNumber: mocks.getByRepoAndPRNumber,
    updatePRAnalysis: mocks.updatePRAnalysis,
  },
}));
vi.mock("../tasks/analyze-pr.task", () => ({ analyzePrTask: { trigger: mocks.trigger } }));

import type { PullRequestPayload } from "@/server/core/github/github-webhook.types";

import { handlePullRequestEvent } from "./pr-webhook-handler";

const BASE_SHA = "base-sha-1";
const CREATED_ID = "pr-analysis-created";
const EXISTING_ID = "pr-analysis-existing";
const HEAD_SHA = "head-sha-1";
const OWNER = "ivan";
const PR_NUMBER = 42;
const REPO_ID = "repo-1";
const REPO_NAME = "doxynix";
const WORKSPACE_ID = "workspace-1";

type PayloadOptions = {
  action?: string;
  baseSha?: string;
  draft?: boolean;
  headSha?: string;
  userType?: string;
};

function makePayload(options: PayloadOptions = {}): PullRequestPayload {
  const {
    action = "opened",
    baseSha = BASE_SHA,
    draft = false,
    headSha = HEAD_SHA,
    userType = "User",
  } = options;

  return {
    action,
    pull_request: {
      base: { sha: baseSha },
      draft,
      head: { sha: headSha },
      number: PR_NUMBER,
      user: { login: "octocat", type: userType },
    },
    repository: { id: 9001, name: REPO_NAME, owner: { login: OWNER } },
  } as unknown as PullRequestPayload;
}

function entitlementFor(workspaceId: string) {
  return { planCode: "PRO", workspaceId };
}

beforeEach(() => {
  vi.clearAllMocks();

  mocks.findMany.mockResolvedValue([{ id: REPO_ID, workspaceId: WORKSPACE_ID }]);
  mocks.getWorkspaceEntitlement.mockImplementation(async (_db: unknown, workspaceId: string) =>
    entitlementFor(workspaceId),
  );
  mocks.analysisGate.mockReturnValue({ allowed: true, reason: null });
  mocks.hasPlanFeature.mockReturnValue(true);
  mocks.getConfig.mockResolvedValue({ enabled: true });
  mocks.getByRepoAndPRNumber.mockResolvedValue(null);
  mocks.createPRAnalysis.mockResolvedValue({ id: CREATED_ID });
  mocks.updatePRAnalysis.mockResolvedValue({ id: EXISTING_ID });
  mocks.recordAnalysisUsage.mockResolvedValue(undefined);
  mocks.releaseAnalysisUsage.mockResolvedValue(undefined);
  mocks.trigger.mockResolvedValue(undefined);
});

describe("handlePullRequestEvent", () => {
  it("ignores a pull request opened by a bot", async () => {
    // breaks when: the `pull_request.user?.type === "Bot"` guard is removed
    await handlePullRequestEvent(makePayload({ userType: "Bot" }));

    expect(mocks.findMany).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it("ignores a draft pull request", async () => {
    // breaks when: the `if (pull_request.draft)` guard is removed
    await handlePullRequestEvent(makePayload({ draft: true }));

    expect(mocks.findMany).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it("ignores an action outside the allowed list", async () => {
    // breaks when: "closed" is added to `allowedActions` or the includes check is dropped
    await handlePullRequestEvent(makePayload({ action: "closed" }));

    expect(mocks.findMany).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it("stops when no repo matches the webhook's github id", async () => {
    // breaks when: the `repos.length === 0` guard is removed
    mocks.findMany.mockResolvedValue([]);

    await handlePullRequestEvent(makePayload());

    expect(mocks.findMany).toHaveBeenCalledOnce();
    expect(mocks.findMany).toHaveBeenCalledWith({
      select: { id: true, workspaceId: true },
      where: { githubId: 9001 },
    });
    expect(mocks.getWorkspaceEntitlement).not.toHaveBeenCalled();
    expect(mocks.createPRAnalysis).not.toHaveBeenCalled();
    expect(mocks.recordAnalysisUsage).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it("stops when the workspace gate blocks analysis", async () => {
    // breaks when: the `if (!gate.allowed)` early return is removed
    mocks.analysisGate.mockReturnValue({ allowed: false, reason: "PAYMENT_REQUIRED" });

    await handlePullRequestEvent(makePayload());

    expect(mocks.getConfig).not.toHaveBeenCalled();
    expect(mocks.recordAnalysisUsage).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it("stops when the plan has no prReviews feature", async () => {
    // breaks when: the `hasPlanFeature(entitlement, "prReviews")` early return is removed
    mocks.hasPlanFeature.mockReturnValue(false);

    await handlePullRequestEvent(makePayload());

    expect(mocks.hasPlanFeature).toHaveBeenCalledOnce();
    expect(mocks.hasPlanFeature).toHaveBeenCalledWith(expect.anything(), "prReviews");
    expect(mocks.getConfig).not.toHaveBeenCalled();
    expect(mocks.recordAnalysisUsage).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it("stops when PR analysis is disabled in the repo config", async () => {
    // breaks when: the `if (!config.enabled)` early return is removed
    mocks.getConfig.mockResolvedValue({ enabled: false });

    await handlePullRequestEvent(makePayload());

    expect(mocks.getByRepoAndPRNumber).not.toHaveBeenCalled();
    expect(mocks.recordAnalysisUsage).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it("does not re-analyze an opened PR that already has an analysis", async () => {
    // breaks when: the `existingAnalysis != null && action === "opened"` skip is removed
    mocks.getByRepoAndPRNumber.mockResolvedValue({ id: EXISTING_ID });

    await handlePullRequestEvent(makePayload({ action: "opened" }));

    expect(mocks.createPRAnalysis).not.toHaveBeenCalled();
    expect(mocks.updatePRAnalysis).not.toHaveBeenCalled();
    expect(mocks.recordAnalysisUsage).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it("does not re-analyze a ready-for-review PR that already has an analysis", async () => {
    // breaks when: "ready_for_review" leaves the skip condition or the allowed actions
    mocks.getByRepoAndPRNumber.mockResolvedValue({ id: EXISTING_ID });

    await handlePullRequestEvent(makePayload({ action: "ready_for_review" }));

    expect(mocks.getByRepoAndPRNumber).toHaveBeenCalledOnce();
    expect(mocks.updatePRAnalysis).not.toHaveBeenCalled();
    expect(mocks.recordAnalysisUsage).not.toHaveBeenCalled();
    expect(mocks.trigger).not.toHaveBeenCalled();
  });

  it("creates the analysis, reserves quota and triggers the task for a new opened PR", async () => {
    // breaks when: the created id, the usage key, or any task payload field changes
    await handlePullRequestEvent(makePayload());

    expect(mocks.createPRAnalysis).toHaveBeenCalledOnce();
    expect(mocks.createPRAnalysis).toHaveBeenCalledWith(mocks.prisma, {
      baseSha: BASE_SHA,
      headSha: HEAD_SHA,
      owner: OWNER,
      prNumber: PR_NUMBER,
      repoId: REPO_ID,
      repoName: REPO_NAME,
    });
    expect(mocks.recordAnalysisUsage).toHaveBeenCalledOnce();
    expect(mocks.recordAnalysisUsage).toHaveBeenCalledWith(mocks.prisma, {
      analysisId: CREATED_ID,
      idempotencyKey: "pr-analysis:pr-analysis-created:head-sha-1",
      workspaceId: WORKSPACE_ID,
    });
    expect(mocks.trigger).toHaveBeenCalledOnce();
    expect(mocks.trigger).toHaveBeenCalledWith(
      {
        baseSha: BASE_SHA,
        headSha: HEAD_SHA,
        owner: OWNER,
        prAnalysisId: CREATED_ID,
        prNumber: PR_NUMBER,
        repoId: REPO_ID,
        repoName: REPO_NAME,
        workspaceId: WORKSPACE_ID,
      },
      {
        concurrencyKey: `pr-analysis:${CREATED_ID}`,
        idempotencyKey: `pr-analysis:${CREATED_ID}:${HEAD_SHA}`,
      },
    );
  });

  it("starts an analysis when a PR is reopened", async () => {
    // breaks when: "reopened" is dropped from the allowed actions
    await handlePullRequestEvent(makePayload({ action: "reopened" }));

    expect(mocks.createPRAnalysis).toHaveBeenCalledOnce();
    expect(mocks.trigger).toHaveBeenCalledOnce();
  });

  it("moves the existing analysis to the new commits on synchronize", async () => {
    // breaks when: updatePRAnalysis is skipped, given stale SHAs, or the task gets a new row id
    mocks.getByRepoAndPRNumber.mockResolvedValue({ id: EXISTING_ID });

    await handlePullRequestEvent(
      makePayload({ action: "synchronize", baseSha: "base-sha-2", headSha: "head-sha-2" }),
    );

    expect(mocks.createPRAnalysis).not.toHaveBeenCalled();
    expect(mocks.updatePRAnalysis).toHaveBeenCalledOnce();
    expect(mocks.updatePRAnalysis).toHaveBeenCalledWith(mocks.prisma, EXISTING_ID, {
      baseSha: "base-sha-2",
      headSha: "head-sha-2",
    });
    expect(mocks.trigger).toHaveBeenCalledOnce();
    expect(mocks.trigger).toHaveBeenCalledWith(
      {
        baseSha: "base-sha-2",
        headSha: "head-sha-2",
        owner: OWNER,
        prAnalysisId: EXISTING_ID,
        prNumber: PR_NUMBER,
        repoId: REPO_ID,
        repoName: REPO_NAME,
        workspaceId: WORKSPACE_ID,
      },
      {
        concurrencyKey: `pr-analysis:${EXISTING_ID}`,
        idempotencyKey: `pr-analysis:${EXISTING_ID}:head-sha-2`,
      },
    );
  });

  it("releases the reserved quota and logs the failure when the task trigger rejects", async () => {
    // breaks when: releaseAnalysisUsage or the rethrow after it is removed from the catch block
    mocks.trigger.mockRejectedValue(new Error("trigger failed"));

    await expect(handlePullRequestEvent(makePayload())).resolves.toBeUndefined();

    expect(mocks.releaseAnalysisUsage).toHaveBeenCalledOnce();
    expect(mocks.releaseAnalysisUsage).toHaveBeenCalledWith(mocks.prisma, {
      analysisId: CREATED_ID,
      idempotencyKey: "pr-analysis:pr-analysis-created:head-sha-1",
      workspaceId: WORKSPACE_ID,
    });
    expect(mocks.appLogger.error).toHaveBeenCalledOnce();
    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      error: "trigger failed",
      msg: "pr_webhook_error",
      owner: OWNER,
      prNumber: PR_NUMBER,
      repo: REPO_NAME,
      repoId: REPO_ID,
    });
  });

  it("does not release quota that was never reserved", async () => {
    // breaks when: the `quotaReserved` flag starts true or the `if (quotaReserved)` guard is removed
    mocks.recordAnalysisUsage.mockRejectedValue(new Error("quota denied"));

    await expect(handlePullRequestEvent(makePayload())).resolves.toBeUndefined();

    expect(mocks.trigger).not.toHaveBeenCalled();
    expect(mocks.releaseAnalysisUsage).not.toHaveBeenCalled();
    expect(mocks.appLogger.error).toHaveBeenCalledOnce();
    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      error: "quota denied",
      msg: "pr_webhook_error",
      owner: OWNER,
      prNumber: PR_NUMBER,
      repo: REPO_NAME,
      repoId: REPO_ID,
    });
  });

  it("logs a failed release and still reports the trigger failure", async () => {
    // breaks when: the release `.catch` no longer logs or reports the wrong error/workspace
    const releaseFailure = new Error("release failed");
    mocks.trigger.mockRejectedValue(new Error("trigger failed"));
    mocks.releaseAnalysisUsage.mockRejectedValue(releaseFailure);

    await expect(handlePullRequestEvent(makePayload())).resolves.toBeUndefined();

    expect(mocks.appLogger.error).toHaveBeenCalledTimes(2);
    expect(mocks.appLogger.error).toHaveBeenNthCalledWith(1, {
      error: releaseFailure,
      msg: "PR analysis quota release failed",
      workspaceId: WORKSPACE_ID,
    });
    expect(mocks.appLogger.error).toHaveBeenNthCalledWith(2, {
      error: "trigger failed",
      msg: "pr_webhook_error",
      owner: OWNER,
      prNumber: PR_NUMBER,
      repo: REPO_NAME,
      repoId: REPO_ID,
    });
  });

  it("keeps serving the second repo when the first workspace lookup rejects", async () => {
    // breaks when: a rejected outcome no longer reaches appLogger.error or the allSettled loop
    mocks.findMany.mockResolvedValue([
      { id: "repo-a", workspaceId: "workspace-a" },
      { id: "repo-b", workspaceId: "workspace-b" },
    ]);
    mocks.getWorkspaceEntitlement.mockImplementation((_db: unknown, workspaceId: string) => {
      if (workspaceId === "workspace-a") {
        return Promise.reject(new Error("entitlement unavailable"));
      }

      return Promise.resolve(entitlementFor(workspaceId));
    });

    await handlePullRequestEvent(makePayload());

    expect(mocks.trigger).toHaveBeenCalledOnce();
    expect(mocks.trigger).toHaveBeenCalledWith(
      {
        baseSha: BASE_SHA,
        headSha: HEAD_SHA,
        owner: OWNER,
        prAnalysisId: CREATED_ID,
        prNumber: PR_NUMBER,
        repoId: "repo-b",
        repoName: REPO_NAME,
        workspaceId: "workspace-b",
      },
      {
        concurrencyKey: `pr-analysis:${CREATED_ID}`,
        idempotencyKey: `pr-analysis:${CREATED_ID}:${HEAD_SHA}`,
      },
    );
    expect(mocks.appLogger.error).toHaveBeenCalledOnce();
    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      error: "entitlement unavailable",
      msg: "pr_webhook_error",
      owner: OWNER,
      prNumber: PR_NUMBER,
      repo: REPO_NAME,
      repoId: "repo-a",
    });
  });
});
