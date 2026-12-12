import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

const { trackMock, triggerMock, authMock, runsCancelMock, userBatchMock, autoSyncMock, logMock } =
  vi.hoisted(() => ({
    authMock: vi.fn(),
    autoSyncMock: vi.fn().mockResolvedValue(undefined),
    logMock: { error: vi.fn(), info: vi.fn() },
    runsCancelMock: vi.fn(),
    trackMock: vi.fn(),
    triggerMock: vi.fn(),
    userBatchMock: vi.fn().mockResolvedValue(undefined),
  }));

vi.mock("@/server/core/app-logger", () => ({ appLogger: logMock }));

vi.mock("@/server/core/posthog-events", () => ({
  trackServerEvent: trackMock,
}));

vi.mock("@trigger.dev/sdk", () => ({
  auth: { createPublicToken: authMock },
  runs: { cancel: runsCancelMock },
  tasks: { trigger: triggerMock },
}));

vi.mock("@/server/core/realtime", () => ({
  realtimeService: {
    user: () => ({ publish: vi.fn() }),
    userBatch: userBatchMock,
  },
}));

const scoringMocks = vi.hoisted(() => ({
  buildFinalMetrics: vi.fn(() => ({
    fileCount: 3,
    mostComplexFiles: [],
    totalLoc: 100,
  })),
  buildResultToStore: vi.fn(() => ({ stored: true })),
  calculateDocumentationOutputScore: vi.fn(() => ({ score: 60, snapshot: { docs: 1 } })),
  calculateTeamRoles: vi.fn(() => [{ login: "a" }]),
  computeHealthScore: vi.fn(() => 77),
  computeOnboardingScore: vi.fn(() => 55),
  parseRepoMetrics: vi.fn(() => ({})),
}));

vi.mock("../logic/analysis-scoring", () => ({
  buildFinalMetrics: scoringMocks.buildFinalMetrics,
  buildResultToStore: scoringMocks.buildResultToStore,
  computeHealthScore: scoringMocks.computeHealthScore,
  computeOnboardingScore: scoringMocks.computeOnboardingScore,
}));
vi.mock("../engine/metrics/common-metrics", () => ({
  calculateTeamRoles: scoringMocks.calculateTeamRoles,
}));
vi.mock("../logic/doc-priority", () => ({
  calculateDocumentationOutputScore: scoringMocks.calculateDocumentationOutputScore,
}));
vi.mock("../engine/core/metrics.schemas", async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  parseRepoMetrics: scoringMocks.parseRepoMetrics,
}));
vi.mock("./doc-sync.service", () => ({
  docSyncService: { autoSyncDocsToGithub: autoSyncMock },
}));

vi.mock("@/server/core/entitlements", () => ({
  assertAnalysisAllowed: vi.fn(),
  getWorkspaceEntitlement: vi.fn().mockResolvedValue({ hasAccess: true }),
}));

vi.mock("@/server/core/github/github-api", () => ({
  getBranchHeadSha: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/server/core/usage/usage", () => ({
  recordAnalysisUsage: vi.fn().mockResolvedValue(undefined),
  recordCacheHitUsage: vi.fn().mockResolvedValue(undefined),
  releaseAnalysisUsage: vi.fn().mockResolvedValue(undefined),
}));

const prismaMock = vi.hoisted(() => ({
  $queryRawTyped: vi.fn().mockResolvedValue([]),
  $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(prismaMock)),
  analysis: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  document: { upsert: vi.fn() },
  notification: { create: vi.fn() },
  user: { updateMany: vi.fn() },
}));

vi.mock("@/server/core/db", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;

  return { ...actual, prisma: prismaMock };
});

import { DocType, Status } from "@doxynix/shared";
import type { Repo } from "@prisma/client";

import { AppError } from "@/server/core/api-error";
import { assertAnalysisAllowed, getWorkspaceEntitlement } from "@/server/core/entitlements";
import { getBranchHeadSha } from "@/server/core/github/github-api";
import {
  recordAnalysisUsage,
  recordCacheHitUsage,
  releaseAnalysisUsage,
} from "@/server/core/usage/usage";

import { analysisLatestSelect } from "../analysis-latest.schemas";
import { analysisLifecycleService } from "./analysis-lifecycle.service";

function buildDb(): DbClient {
  return {
    analysis: {
      create: vi.fn().mockResolvedValue({ id: "analysis-1" }),
      update: vi.fn().mockResolvedValue({ id: "analysis-1" }),
    },
    repo: {
      findFirst: vi.fn().mockResolvedValue({
        defaultBranch: "main",
        id: "repo-1",
        name: "demo",
        owner: "acme",
        workspaceId: "workspace-1",
      }),
    },
  } as unknown as DbClient;
}

describe("analysisLifecycleService.analyze analytics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    triggerMock.mockResolvedValue({ id: "handle-1", publicAccessToken: "tok" });
  });

  it("tracks repo_analysis_queued with the analysis id and the caller's user", async () => {
    await analysisLifecycleService.analyze(buildDb(), "user-1", "workspace-1", {
      branch: "main",
      docTypes: ["API", "README"],
      files: ["a.ts", "b.ts"],
      instructions: "be brief",
      language: "en",
      repoId: "repo-1",
    });

    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenCalledWith(
      "repo_analysis_queued",
      {
        analysis_id: "analysis-1",
        doc_types_count: 2,
        has_custom_instructions: true,
        language: "en",
        selected_branch: "main",
        selected_files_count: 2,
      },
      "user-1",
    );
  });

  it("nulls the branch and reports no custom instructions when omitted", async () => {
    await analysisLifecycleService.analyze(buildDb(), "user-2", "workspace-1", {
      docTypes: [],
      files: [],
      language: "ru",
      repoId: "repo-1",
    });

    expect(trackMock).toHaveBeenCalledWith(
      "repo_analysis_queued",
      expect.objectContaining({
        has_custom_instructions: false,
        selected_branch: null,
        selected_files_count: 0,
      }),
      "user-2",
    );
  });

  it("does not release a unit that was never reserved", async () => {
    vi.mocked(assertAnalysisAllowed).mockImplementationOnce(() => {
      throw new AppError({ code: "FORBIDDEN", publicMessage: "LIMIT_EXCEEDED" });
    });
    const db = buildDb();

    await expect(
      analysisLifecycleService.analyze(db, "user-1", "workspace-1", {
        docTypes: [],
        files: [],
        language: "en",
        repoId: "repo-1",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(db.analysis.create).not.toHaveBeenCalled();
    expect(triggerMock).not.toHaveBeenCalled();
    // A rejected request never took a unit, so releasing one would make the quota porous.
    expect(releaseAnalysisUsage).not.toHaveBeenCalled();
  });

  it("returns the reserved unit when the queue call fails", async () => {
    triggerMock.mockRejectedValueOnce(new Error("trigger down"));
    const db = buildDb();

    await expect(
      analysisLifecycleService.analyze(db, "user-1", "workspace-1", {
        docTypes: [],
        files: [],
        language: "en",
        repoId: "repo-1",
      }),
    ).rejects.toThrow("trigger down");

    expect(releaseAnalysisUsage).toHaveBeenCalled();
  });

  it("does not track when repository access is denied", async () => {
    const db = buildDb();
    vi.mocked(db.repo.findFirst).mockResolvedValue(null);

    await expect(
      analysisLifecycleService.analyze(db, "user-1", "workspace-1", {
        docTypes: [],
        files: [],
        language: "en",
        repoId: "missing",
      }),
    ).rejects.toThrow("Repository not found or access denied");

    expect(trackMock).not.toHaveBeenCalled();
  });

  it("reads only the repo columns the access check needs", async () => {
    const db = buildDb();

    await analysisLifecycleService.assertRepoAccess(db, "workspace-1", "repo-1");

    expect(db.repo.findFirst).toHaveBeenCalledWith({
      select: { defaultBranch: true, id: true, name: true, owner: true, workspaceId: true },
      where: { id: "repo-1", workspaceId: "workspace-1" },
    });
  });

  it("does not track when the task could not be triggered", async () => {
    triggerMock.mockRejectedValue(new Error("queue unavailable"));

    await expect(
      analysisLifecycleService.analyze(buildDb(), "user-1", "workspace-1", {
        docTypes: [],
        files: [],
        language: "en",
        repoId: "repo-1",
      }),
    ).rejects.toThrow("queue unavailable");

    expect(trackMock).not.toHaveBeenCalled();
  });
});

describe("analysisLifecycleService.getHistory", () => {
  const WORKSPACE_ID = "workspace-1";
  const REPO_ID = "018f0000-0000-7000-8000-0000000000cc";

  function makeHistoryRow(overrides?: Record<string, unknown>) {
    return {
      commitSha: "abc1234",
      createdAt: new Date("2026-03-01T10:00:00.000Z"),
      id: "018f0000-0000-7000-8000-000000000001",
      message: "Completed successfully",
      score: 88,
      status: "DONE",
      ...overrides,
    };
  }

  function buildHistoryDb(rows: unknown[], total = rows.length) {
    const count = vi.fn().mockResolvedValue(total);
    const findMany = vi.fn().mockResolvedValue(rows);
    const db = { analysis: { count, findMany } } as unknown as DbClient;

    return { count, db, findMany };
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads one probe row past the page in the newest-first order", async () => {
    const { db, findMany } = buildHistoryDb([
      makeHistoryRow({ id: "018f0000-0000-7000-8000-00000000000a" }),
      makeHistoryRow({ id: "018f0000-0000-7000-8000-00000000000b" }),
      makeHistoryRow({ id: "018f0000-0000-7000-8000-00000000000c" }),
    ]);

    const result = await analysisLifecycleService.getHistory(db, REPO_ID, WORKSPACE_ID, {
      limit: 2,
    });

    expect(result.items.map((item) => item.id)).toStrictEqual([
      "018f0000-0000-7000-8000-00000000000a",
      "018f0000-0000-7000-8000-00000000000b",
    ]);
    expect(result.meta).toStrictEqual({
      hasNextPage: true,
      nextCursor: "018f0000-0000-7000-8000-00000000000c",
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        cursor: undefined,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 3,
        where: { repo: { id: REPO_ID, workspaceId: WORKSPACE_ID } },
      }),
    );
  });

  it("keysets past the cursor id", async () => {
    const { db, findMany } = buildHistoryDb([makeHistoryRow()]);
    const cursor = "018f0000-0000-7000-8000-00000000000b";

    await analysisLifecycleService.getHistory(db, REPO_ID, WORKSPACE_ID, { cursor, limit: 2 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: { id: cursor }, take: 3 }),
    );
  });

  it("reports the last page without a cursor when the probe row is missing", async () => {
    const { db } = buildHistoryDb([makeHistoryRow()]);

    const result = await analysisLifecycleService.getHistory(db, REPO_ID, WORKSPACE_ID, {
      limit: 2,
    });

    expect(result.meta).toStrictEqual({ hasNextPage: false, nextCursor: undefined });
  });

  it("counts the whole history on the first page", async () => {
    const { count, db } = buildHistoryDb([makeHistoryRow()], 620);

    const result = await analysisLifecycleService.getHistory(db, REPO_ID, WORKSPACE_ID, {
      limit: 50,
    });

    expect(result.total).toBe(620);
    expect(count).toHaveBeenCalledWith({
      where: { repo: { id: REPO_ID, workspaceId: WORKSPACE_ID } },
    });
  });

  it("skips the count once a cursor is given", async () => {
    const { count, db } = buildHistoryDb([makeHistoryRow()], 620);

    const result = await analysisLifecycleService.getHistory(db, REPO_ID, WORKSPACE_ID, {
      cursor: "018f0000-0000-7000-8000-00000000000b",
      limit: 2,
    });

    expect(result.total).toBeNull();
    expect(count).not.toHaveBeenCalled();
  });
});

describe("analysisLifecycleService.getVersionRef", () => {
  const WORKSPACE_ID = "workspace-1";
  const REPO_ID = "018f0000-0000-7000-8000-0000000000cc";
  const ANALYSIS_ID = "018f0000-0000-7000-8000-000000000001";

  function buildRefDb(row: unknown) {
    const findFirst = vi.fn().mockResolvedValue(row);
    const db = { analysis: { findFirst } } as unknown as DbClient;

    return { db, findFirst };
  }

  it("reads one row for a version the loaded page does not contain", async () => {
    const ref = {
      commitSha: "abc1234",
      createdAt: new Date("2026-03-01T10:00:00.000Z"),
      id: ANALYSIS_ID,
      status: "DONE",
    };
    const { db, findFirst } = buildRefDb(ref);

    await expect(
      analysisLifecycleService.getVersionRef(db, REPO_ID, WORKSPACE_ID, ANALYSIS_ID),
    ).resolves.toStrictEqual(ref);

    expect(findFirst).toHaveBeenCalledWith({
      select: { commitSha: true, createdAt: true, id: true, status: true },
      where: { id: ANALYSIS_ID, repo: { id: REPO_ID, workspaceId: WORKSPACE_ID } },
    });
  });

  it("returns null for a version outside the repository scope", async () => {
    const { db } = buildRefDb(null);

    await expect(
      analysisLifecycleService.getVersionRef(db, REPO_ID, WORKSPACE_ID, ANALYSIS_ID),
    ).resolves.toBeNull();
  });
});

describe("analysisLifecycleService.assertRepoAccess", () => {
  it("reads only the access columns scoped to the workspace", async () => {
    const repo = {
      defaultBranch: "main",
      id: "repo-1",
      name: "demo",
      owner: "acme",
      workspaceId: "ws-1",
    };
    const findFirst = vi.fn().mockResolvedValue(repo);
    const db = { repo: { findFirst } } as unknown as DbClient;

    await expect(analysisLifecycleService.assertRepoAccess(db, "ws-1", "repo-1")).resolves.toBe(
      repo,
    );
    expect(findFirst).toHaveBeenCalledWith({
      select: {
        defaultBranch: true,
        id: true,
        name: true,
        owner: true,
        workspaceId: true,
      },
      where: { id: "repo-1", workspaceId: "ws-1" },
    });
  });

  it("answers NOT_FOUND for a repo outside the workspace", async () => {
    const db = { repo: { findFirst: vi.fn().mockResolvedValue(null) } } as unknown as DbClient;

    await expect(
      analysisLifecycleService.assertRepoAccess(db, "ws-1", "repo-1"),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Repository not found or access denied",
    });
  });
});

describe("analysisLifecycleService.attachRunId", () => {
  it("stores the run id only while the analysis is still PENDING", async () => {
    prismaMock.analysis.updateMany.mockResolvedValue({ count: 1 });

    await expect(analysisLifecycleService.attachRunId("a1", "job-1")).resolves.toBe(true);
    expect(prismaMock.analysis.updateMany).toHaveBeenCalledWith({
      data: { jobId: "job-1" },
      where: { id: "a1", status: "PENDING" },
    });
  });

  it("reports false when the row was cancelled or already finished", async () => {
    prismaMock.analysis.updateMany.mockResolvedValue({ count: 0 });

    await expect(analysisLifecycleService.attachRunId("a1", "job-1")).resolves.toBe(false);
  });
});

describe("analysisLifecycleService.cancel", () => {
  function cancelDb(row: unknown) {
    const findFirst = vi.fn().mockResolvedValue(row);
    const update = vi.fn().mockResolvedValue({});
    const db = { analysis: { findFirst, update } } as unknown as DbClient;

    return { db, findFirst, update };
  }

  function pendingRow(jobId: null | string = null) {
    return {
      createdAt: new Date(),
      id: "a1",
      jobId,
      repo: { createdByUserId: "user-1" },
      status: "PENDING",
    };
  }

  it("answers NOT_FOUND for an analysis outside the workspace", async () => {
    const { db, update } = cancelDb(null);

    await expect(analysisLifecycleService.cancel(db, "a1", "ws-1")).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Analysis record not found",
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("marks a pending analysis failed without a cloud run to cancel", async () => {
    const { db, update } = cancelDb(pendingRow());

    await expect(analysisLifecycleService.cancel(db, "a1", "ws-1")).resolves.toStrictEqual({
      success: true,
    });
    expect(update).toHaveBeenCalledWith({
      data: {
        message: "Analysis aborted by user or timed out.",
        progress: 100,
        status: "FAILED",
      },
      where: { id: "a1" },
    });
    expect(runsCancelMock).not.toHaveBeenCalled();
  });

  it("cancels the cloud run when one is attached", async () => {
    const { db } = cancelDb(pendingRow("job-1"));
    runsCancelMock.mockResolvedValue(undefined);

    await analysisLifecycleService.cancel(db, "a1", "ws-1");

    expect(runsCancelMock).toHaveBeenCalledWith("job-1");
    expect(logMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ analysisId: "a1", jobId: "job-1" }),
    );
  });

  it("still marks the row failed when the cloud cancel fails", async () => {
    const { db } = cancelDb(pendingRow("job-1"));
    runsCancelMock.mockRejectedValue(new Error("trigger down"));

    await expect(analysisLifecycleService.cancel(db, "a1", "ws-1")).resolves.toStrictEqual({
      success: true,
    });
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: "trigger down", jobId: "job-1" }),
    );
  });

  it("leaves a completed analysis untouched", async () => {
    const { db, update } = cancelDb({ ...pendingRow(), status: "DONE" });

    await expect(analysisLifecycleService.cancel(db, "a1", "ws-1")).resolves.toStrictEqual({
      success: true,
    });
    expect(update).not.toHaveBeenCalled();
  });
});

describe("analysisLifecycleService.getLatest", () => {
  function latestDb(row: unknown) {
    const findFirst = vi.fn().mockResolvedValue(row);
    const db = { analysis: { findFirst } } as unknown as DbClient;

    return { db, findFirst };
  }

  it("returns null when the repo has no analysis", async () => {
    const { db, findFirst } = latestDb(null);

    await expect(analysisLifecycleService.getLatest(db, "repo-1", "ws-1")).resolves.toBeNull();
    expect(findFirst).toHaveBeenCalledWith({
      orderBy: { createdAt: "desc" },
      select: analysisLatestSelect,
      where: { repo: { id: "repo-1", workspaceId: "ws-1" } },
    });
  });

  it("mints a scoped read token for a pending run", async () => {
    const row = { id: "a1", jobId: "job-1", status: "PENDING" };
    const { db } = latestDb(row);
    authMock.mockResolvedValue("public-token");

    const result = await analysisLifecycleService.getLatest(db, "repo-1", "ws-1");

    expect(authMock).toHaveBeenCalledWith({
      expirationTime: "1h",
      scopes: { read: { runs: ["job-1"] } },
    });
    expect(result).toStrictEqual({ ...row, publicAccessToken: "public-token" });
  });

  it("keeps the latest row without a token when the mint fails", async () => {
    const { db } = latestDb({ id: "a1", jobId: "job-1", status: "PENDING" });
    authMock.mockRejectedValue(new Error("auth down"));

    const result = await analysisLifecycleService.getLatest(db, "repo-1", "ws-1");

    expect(result?.publicAccessToken).toBeNull();
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Trigger.dev auth error:" }),
    );
  });

  it("does not mint a token for a finished or job-less analysis", async () => {
    const { db } = latestDb({ id: "a1", jobId: "job-1", status: "DONE" });

    const result = await analysisLifecycleService.getLatest(db, "repo-1", "ws-1");

    expect(authMock).not.toHaveBeenCalled();
    expect(result?.publicAccessToken).toBeNull();
  });
});

describe("analysisLifecycleService.saveResults", () => {
  const REPO = {
    defaultBranch: "main",
    id: "repo-1",
    name: "demo",
    owner: "acme",
    workspaceId: "ws-1",
  } as unknown as Repo;

  const DOCS = {
    generatedApiMarkdown: "",
    generatedArchitecture: null,
    generatedChangelog: "changelog",
    generatedContributing: undefined,
    generatedReadme: "readme",
  };

  function params(overrides: Record<string, unknown> = {}) {
    return {
      aiResult: {} as never,
      analysisId: "a1",
      busFactor: 4,
      channelName: "ch",
      currentSha: "sha-1",
      generatedDocsData: DOCS as never,
      hardMetrics: { complexityScore: 1, securityScore: 2, techDebtScore: 3 } as never,
      rawContributors: [{ contributions: 1, login: "a" }],
      repo: REPO,
      repositoryFacts: [] as never,
      repositoryFindings: [] as never,
      userId: "user-1",
      workspaceId: "ws-1",
      ...overrides,
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.analysis.update.mockResolvedValue({ id: "a1" });
    prismaMock.user.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.document.upsert.mockResolvedValue({});
    prismaMock.notification.create.mockResolvedValue({
      body: "Health Score: 91/100",
      id: "n1",
      title: "ready",
    });
  });

  it("refuses a repo from another workspace before touching the database", async () => {
    await expect(
      analysisLifecycleService.saveResults(params({ workspaceId: "ws-2" })),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Repository not found or access denied",
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("persists the scores, the JSON blobs and the completion notification", async () => {
    const score = await analysisLifecycleService.saveResults(params());

    expect(score).toBe(77);
    expect(prismaMock.analysis.update).toHaveBeenCalledWith({
      data: {
        commitSha: "sha-1",
        complexityScore: 1,
        message: "Completed successfully",
        metricsJson: { fileCount: 3, mostComplexFiles: [], totalLoc: 100 },
        onboardingScore: 55,
        progress: 100,
        resultJson: { stored: true },
        score: 77,
        securityScore: 2,
        status: Status.DONE,
        techDebtScore: 3,
      },
      where: { id: "a1" },
    });
    expect(prismaMock.user.updateMany).toHaveBeenCalledWith({
      data: { activatedAt: expect.any(Date) },
      where: { activatedAt: null, id: "user-1" },
    });
    expect(prismaMock.notification.create).toHaveBeenCalledWith({
      data: {
        body: "Health Score: 77/100",
        repoId: "repo-1",
        title: "Analysis for acme/demo ready",
        type: "SUCCESS",
        userId: "user-1",
      },
    });
    expect(scoringMocks.computeOnboardingScore).toHaveBeenCalledWith({
      docOutputScore: 60,
      hardMetrics: expect.anything(),
      repositoryFacts: [],
    });
    expect(scoringMocks.computeHealthScore).toHaveBeenCalledWith({
      busFactor: 4,
      hardMetrics: expect.anything(),
      repo: REPO,
    });
    expect(scoringMocks.buildFinalMetrics).toHaveBeenCalledWith({
      busFactor: 4,
      factCount: 0,
      finalHealthScore: 77,
      findingCount: 0,
      hardMetrics: expect.anything(),
      onboardingScore: 55,
      repo: REPO,
      teamRoles: [{ login: "a" }],
    });
    expect(logMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ analysisId: "a1", msg: "Metrics computed, saving results" }),
    );
    expect(logMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ analysisId: "a1", commitSha: "sha-1", msg: "Results saved" }),
    );
    expect(scoringMocks.calculateDocumentationOutputScore).toHaveBeenCalledWith(DOCS);
    expect(scoringMocks.buildResultToStore).toHaveBeenCalledWith({
      aiResult: {},
      hardMetrics: expect.anything(),
      onboardingScore: 55,
      repositoryFacts: [],
      repositoryFindings: [],
    });
    expect(logMock.info).toHaveBeenCalledWith(
      expect.objectContaining({
        analysisId: "a1",
        finalHealthScore: 77,
        metricsSummary: {
          docs: { docs: 1 },
          fileCount: 3,
          mostComplexFiles: [],
          totalLoc: 100,
        },
      }),
    );
    expect(logMock.error).not.toHaveBeenCalled();
  });

  it("upserts only the generated docs that carry content", async () => {
    await analysisLifecycleService.saveResults(params());

    expect(prismaMock.document.upsert).toHaveBeenCalledTimes(2);
    expect(prismaMock.document.upsert).toHaveBeenNthCalledWith(1, {
      create: {
        analysisId: "a1",
        content: "readme",
        repoId: "repo-1",
        type: DocType.README,
        version: "sha-1",
      },
      update: { content: "readme" },
      where: {
        repoId_version_type_analysisId: {
          analysisId: "a1",
          repoId: "repo-1",
          type: DocType.README,
          version: "sha-1",
        },
      },
    });
    expect(prismaMock.document.upsert).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        create: expect.objectContaining({ content: "changelog", type: DocType.CHANGELOG }),
      }),
    );
  });

  it("tracks activation and prepends the user event on the first completed analysis", async () => {
    await analysisLifecycleService.saveResults(params());

    expect(trackMock).toHaveBeenCalledWith(
      "onboarding_activated",
      { analysis_id: "a1", repo_id: "repo-1" },
      "user-1",
    );
    expect(userBatchMock).toHaveBeenCalledTimes(1);
    const events = userBatchMock.mock.calls[0]?.[1] as Array<{ name: string }>;
    expect(events.map((event) => event.name)).toHaveLength(3);
    expect(events[0]?.name).toBe("user-updated");
    expect(userBatchMock).toHaveBeenCalledWith("user-1", [
      { data: {}, name: "user-updated" },
      { data: { body: "Health Score: 91/100", id: "n1", title: "ready" }, name: "notification" },
      { data: {}, name: "analysis-updated" },
    ]);
  });

  it("skips activation tracking and the user event for a returning user", async () => {
    prismaMock.user.updateMany.mockResolvedValue({ count: 0 });

    await analysisLifecycleService.saveResults(params());

    expect(trackMock).not.toHaveBeenCalledWith("onboarding_activated", expect.anything(), "user-1");
    const events = userBatchMock.mock.calls[0]?.[1] as Array<{ name: string }>;
    expect(events).toHaveLength(2);
    expect(userBatchMock).toHaveBeenCalledWith("user-1", [
      { data: { body: "Health Score: 91/100", id: "n1", title: "ready" }, name: "notification" },
      { data: {}, name: "analysis-updated" },
    ]);
  });

  it("persists anyway when the metrics blob fails the write-side check", async () => {
    scoringMocks.parseRepoMetrics.mockReturnValueOnce(null as never);

    await analysisLifecycleService.saveResults(params());

    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "Final metrics rejected by RepoMetricsSchema; persisting unvalidated",
      }),
    );
    expect(prismaMock.analysis.update).toHaveBeenCalled();
  });

  it("hands the docs to the background GitHub sync and survives its failure", async () => {
    autoSyncMock.mockRejectedValueOnce(new Error("github down"));

    await analysisLifecycleService.saveResults(params());

    expect(autoSyncMock).toHaveBeenCalledWith(prismaMock, REPO, DOCS, "sha-1");
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Failed background auto-sync of documentation to GitHub" }),
    );
  });

  it("saves every generated doc that has content, in the declared order", async () => {
    const docs = {
      generatedApiMarkdown: "api",
      generatedArchitecture: "arch",
      generatedChangelog: "change",
      generatedContributing: "contrib",
      generatedReadme: "readme",
    };

    await analysisLifecycleService.saveResults(params({ generatedDocsData: docs }));

    const types = prismaMock.document.upsert.mock.calls.map(
      (call) => (call[0] as { create: { type: DocType } }).create.type,
    );
    expect(types).toStrictEqual([
      DocType.README,
      DocType.API,
      DocType.CONTRIBUTING,
      DocType.CHANGELOG,
      DocType.ARCHITECTURE,
    ]);
  });
});

describe("analysisLifecycleService.analyze queue contract", () => {
  const input = {
    branch: "dev",
    docTypes: ["API"] as DocType[],
    files: ["a.ts"],
    instructions: "be brief",
    language: "en",
    repoId: "repo-1",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    triggerMock.mockResolvedValue({ id: "handle-1", publicAccessToken: "tok" });
    prismaMock.analysis.findFirst.mockResolvedValue(null);
  });

  it("reserves a unit, creates a PENDING row and enqueues the full payload", async () => {
    const db = buildDb();

    const result = await analysisLifecycleService.analyze(db, "user-1", "workspace-1", input);

    expect(db.analysis.create).toHaveBeenCalledWith({
      data: { repo: { connect: { id: "repo-1" } }, status: "PENDING" },
    });
    expect(recordAnalysisUsage).toHaveBeenCalledWith(prismaMock, {
      idempotencyKey: expect.stringMatching(/^analysis:reserve:/),
      workspaceId: "workspace-1",
    });
    expect(getWorkspaceEntitlement).toHaveBeenCalledWith(
      prismaMock,
      "workspace-1",
      expect.any(Date),
      { fresh: true },
    );
    const lockQuery = prismaMock.$queryRawTyped.mock.calls[0]?.[0] as { values: unknown[] };
    expect(lockQuery.values).toContain("analysis-quota:workspace-1");
    expect(triggerMock).toHaveBeenCalledWith(
      "analyze-repo",
      {
        analysisId: "analysis-1",
        docTypes: input.docTypes,
        instructions: "be brief",
        language: "en",
        quotaReserved: true,
        selectedBranch: "dev",
        selectedFiles: ["a.ts"],
        userId: "user-1",
        workspaceId: "workspace-1",
      },
      { ttl: "30m" },
    );
    expect(result).toStrictEqual({
      jobId: "handle-1",
      publicAccessToken: "tok",
      status: "QUEUED",
    });
  });

  it("probes the default branch when the caller picks none", async () => {
    vi.mocked(getBranchHeadSha).mockResolvedValueOnce(null);

    await analysisLifecycleService.analyze(buildDb(), "user-1", "workspace-1", {
      docTypes: [],
      files: [],
      language: "en",
      repoId: "repo-1",
    });

    expect(getBranchHeadSha).toHaveBeenCalledWith(prismaMock, "user-1", "acme", "demo", "main");
    expect(prismaMock.analysis.findFirst).not.toHaveBeenCalled();
  });

  it("charges a cache hit instead of a unit when the SHA was already analysed", async () => {
    vi.mocked(getBranchHeadSha).mockResolvedValueOnce("sha-1");
    prismaMock.analysis.findFirst.mockResolvedValue({ id: "old" });
    const db = buildDb();

    await analysisLifecycleService.analyze(db, "user-1", "workspace-1", input);

    expect(prismaMock.analysis.findFirst).toHaveBeenCalledWith({
      select: { id: true },
      where: { commitSha: "sha-1", repoId: "repo-1", status: Status.DONE },
    });
    expect(recordAnalysisUsage).not.toHaveBeenCalled();
    expect(recordCacheHitUsage).toHaveBeenCalledWith(prismaMock, {
      analysisId: "analysis-1",
      idempotencyKey: "cache-hit:analysis-1",
      workspaceId: "workspace-1",
    });
    expect(triggerMock).toHaveBeenCalledWith(
      "analyze-repo",
      expect.objectContaining({ quotaReserved: false, selectedBranch: "dev" }),
      { ttl: "30m" },
    );
  });

  it("reserves normally when the SHA has no completed analysis", async () => {
    vi.mocked(getBranchHeadSha).mockResolvedValueOnce("sha-1");
    prismaMock.analysis.findFirst.mockResolvedValue(null);

    await analysisLifecycleService.analyze(buildDb(), "user-1", "workspace-1", input);

    expect(recordAnalysisUsage).toHaveBeenCalled();
    expect(recordCacheHitUsage).not.toHaveBeenCalled();
  });

  it("logs a failed quota release without masking the queue error", async () => {
    triggerMock.mockRejectedValueOnce(new Error("trigger down"));
    vi.mocked(releaseAnalysisUsage).mockRejectedValueOnce(new Error("db down"));

    await expect(
      analysisLifecycleService.analyze(buildDb(), "user-1", "workspace-1", input),
    ).rejects.toThrow("trigger down");

    expect(releaseAnalysisUsage).toHaveBeenCalledWith(prismaMock, {
      analysisId: "analysis-1",
      idempotencyKey: expect.stringMatching(/^analysis:reserve:/),
      workspaceId: "workspace-1",
    });
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "Analysis quota release failed",
        workspaceId: "workspace-1",
      }),
    );
  });
});

describe("analysisLifecycleService.cancel request shape", () => {
  it("reads the owning user through the repo relation and logs both cloud-cancel outcomes", async () => {
    const findFirst = vi.fn().mockResolvedValue({
      id: "a1",
      jobId: "job-1",
      repo: { createdByUserId: "user-1" },
      status: "PENDING",
    });
    const db = { analysis: { findFirst, update: vi.fn() } } as unknown as DbClient;
    runsCancelMock.mockResolvedValue(undefined);

    await analysisLifecycleService.cancel(db, "a1", "ws-1");

    expect(findFirst).toHaveBeenCalledWith({
      include: { repo: { select: { createdByUserId: true } } },
      where: { id: "a1", repo: { workspaceId: "ws-1" } },
    });
    expect(logMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Successfully canceled active Trigger.dev run on cloud" }),
    );

    runsCancelMock.mockRejectedValueOnce(new Error("boom"));
    await analysisLifecycleService.cancel(db, "a1", "ws-1");

    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "Failed to programmatically cancel Trigger.dev run on cloud",
      }),
    );
  });
});

describe("analysisLifecycleService.getHistory request shape", () => {
  it("selects the six history columns and counts the workspace-scoped first page", async () => {
    const count = vi.fn().mockResolvedValue(1);
    const findMany = vi.fn().mockResolvedValue([]);
    const db = { analysis: { count, findMany } } as unknown as DbClient;

    await analysisLifecycleService.getHistory(db, "repo-1", "ws-1", { limit: 10 });

    expect(findMany).toHaveBeenCalledWith({
      cursor: undefined,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        commitSha: true,
        createdAt: true,
        id: true,
        message: true,
        score: true,
        status: true,
      },
      take: 11,
      where: { repo: { id: "repo-1", workspaceId: "ws-1" } },
    });
    expect(count).toHaveBeenCalledWith({
      where: { repo: { id: "repo-1", workspaceId: "ws-1" } },
    });
  });
});

describe("analysisLifecycleService.getLatest job guard", () => {
  it("does not mint a token for a pending row without a run id", async () => {
    const db = {
      analysis: {
        findFirst: vi.fn().mockResolvedValue({ id: "a1", jobId: null, status: "PENDING" }),
      },
    } as unknown as DbClient;

    const result = await analysisLifecycleService.getLatest(db, "repo-1", "ws-1");

    expect(authMock).not.toHaveBeenCalled();
    expect(result?.publicAccessToken).toBeNull();
  });
});
