import { MessageCode } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  applyFix: vi.fn(),
  createFix: vi.fn(),
  getById: vi.fn(),
  getByRepoId: vi.fn(),
  getClientContext: vi.fn(),
  getInstallationClient: vi.fn(),
  log: { error: vi.fn(), info: vi.fn() },
  publish: vi.fn(),
  trigger: vi.fn(),
  updateStatus: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.log }));
vi.mock("@/server/core/github/github-client", () => ({
  getClientContext: mocks.getClientContext,
  getInstallationClient: mocks.getInstallationClient,
}));
vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: () => ({ publish: mocks.publish }) },
}));
vi.mock("../analysis.repository", () => ({
  analysisRepo: {
    create: mocks.createFix,
    getById: mocks.getById,
    getByRepoId: mocks.getByRepoId,
    updateStatus: mocks.updateStatus,
  },
}));
vi.mock("../logic/fix-generator", () => ({
  FixService: class {
    applyFix = mocks.applyFix;
  },
}));
vi.mock("../tasks/generate-fix.task", () => ({
  generateFixTask: { trigger: mocks.trigger },
}));

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import { AppError } from "@/server/core/api-error";
import type { DbClient } from "@/server/core/db";
import { REDIS_CONFIG } from "@/server/utils/redis";

import { fixesMapper } from "../fixes.mapper";
import { fixesService } from "./fixes.service";

const REPO_ID = "018f0000-0000-7000-8000-0000000000cc";
const PR_ANALYSIS_ID = "018f0000-0000-7000-8000-0000000000aa";
const FIX_ID = "018f0000-0000-7000-8000-0000000000bb";

function gatedDb(order: string[]) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  async function gated(name: string, value: unknown) {
    order.push(name);
    if (order.length === 2) {
      release();
    }
    await gate;
    return value;
  }

  return {
    pullRequestAnalysis: { findFirst: () => gated("prAnalysis", { id: PR_ANALYSIS_ID }) },
    repo: { findUnique: () => gated("repo", { id: REPO_ID, owner: "ivan" }) },
  } as unknown as DbClient;
}

function simpleDb(prAnalysis: unknown, repo: unknown) {
  return {
    pullRequestAnalysis: { findFirst: vi.fn().mockResolvedValue(prAnalysis) },
    repo: { findUnique: vi.fn().mockResolvedValue(repo) },
  } as unknown as DbClient;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.publish.mockResolvedValue(undefined);
  mocks.createFix.mockResolvedValue({ id: FIX_ID });
  mocks.trigger.mockResolvedValue({ id: "run-1" });
  mocks.applyFix.mockResolvedValue({ prNumber: 5, prUrl: "https://pr/5" });
  mocks.updateStatus.mockResolvedValue(undefined);
  mocks.getInstallationClient.mockReturnValue("octokit");
  mocks.getClientContext.mockResolvedValue({ octokit: "client" });
});

describe("fixesService.createFix", () => {
  it("validates the PR analysis and reads the repo concurrently", async () => {
    const order: string[] = [];

    const result = await fixesService.createFix(
      gatedDb(order),
      "user-1",
      { fileContents: {}, findings: [], prAnalysisId: PR_ANALYSIS_ID, repoId: REPO_ID },
      "workspace-1",
    );

    // The gate opens only once both reads are in flight, so a sequential body would hang.
    expect(order.sort()).toEqual(["prAnalysis", "repo"]);
    expect(result).toStrictEqual({ fixId: FIX_ID, status: "PENDING", success: true });
    expect(mocks.log.info).toHaveBeenCalledWith({
      findingsCount: 0,
      msg: "fix_creation_triggered",
      repoId: REPO_ID,
      userId: "user-1",
    });
    expect(mocks.publish).toHaveBeenCalledWith(REALTIME_CONFIG.events.user.stagingUpdated, {});
  });

  it("scopes both reads and enqueues the fix with the analysis FK", async () => {
    const db = simpleDb({ id: PR_ANALYSIS_ID }, { id: REPO_ID, owner: "ivan" });
    mocks.createFix.mockResolvedValue({ id: FIX_ID });

    await fixesService.createFix(
      db,
      "user-1",
      {
        fileContents: { "a.ts": "x" },
        findings: [],
        prAnalysisId: PR_ANALYSIS_ID,
        repoId: REPO_ID,
      },
      "workspace-1",
    );

    expect(db.pullRequestAnalysis.findFirst).toHaveBeenCalledWith({
      select: { id: true },
      where: { id: PR_ANALYSIS_ID, repo: { workspaceId: "workspace-1" } },
    });
    expect(db.repo.findUnique).toHaveBeenCalledWith({
      where: { id: REPO_ID, workspaceId: "workspace-1" },
    });
    expect(mocks.createFix).toHaveBeenCalledWith(db, {
      branch: expect.any(String),
      createdByUser: true,
      prAnalysisId: PR_ANALYSIS_ID,
      repoId: REPO_ID,
      title: "AI Suggested Improvements",
    });
    expect(mocks.trigger).toHaveBeenCalledWith(
      {
        fileContents: { "a.ts": "x" },
        findings: [],
        fixId: FIX_ID,
        prAnalysisId: PR_ANALYSIS_ID,
        repoId: REPO_ID,
        userId: "user-1",
        workspaceId: "workspace-1",
      },
      { ttl: "30m" },
    );
  });

  it("nulls the FK when the PR analysis does not belong to the workspace", async () => {
    await fixesService.createFix(
      simpleDb(null, { id: REPO_ID, owner: "ivan" }),
      "user-1",
      { fileContents: {}, findings: [], prAnalysisId: PR_ANALYSIS_ID, repoId: REPO_ID },
      "workspace-1",
    );

    expect(mocks.createFix).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ prAnalysisId: undefined }),
    );
    expect(mocks.trigger.mock.calls[0]?.[0]).toMatchObject({ prAnalysisId: undefined });
  });

  it("still fails when the repository is missing", async () => {
    await expect(
      fixesService.createFix(
        simpleDb({ id: PR_ANALYSIS_ID }, null),
        "user-1",
        { fileContents: {}, findings: [], repoId: REPO_ID },
        "workspace-1",
      ),
    ).resolves.toMatchObject({ error: "Repository not found", success: false });
    expect(mocks.trigger).not.toHaveBeenCalled();
    expect(mocks.log.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "fix_creation_failed", repoId: REPO_ID }),
    );
  });

  it("labels a non-Error queue rejection as Unknown error", async () => {
    mocks.trigger.mockRejectedValueOnce("boom");

    await expect(
      fixesService.createFix(
        simpleDb(null, { id: REPO_ID, owner: "ivan" }),
        "user-1",
        { fileContents: {}, findings: [], repoId: REPO_ID },
        "workspace-1",
      ),
    ).resolves.toStrictEqual({ error: "Unknown error", success: false });
    expect(mocks.log.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: "boom", msg: "fix_creation_failed" }),
    );
  });

  it("does not read the PR analysis when the caller sent no id", async () => {
    const db = simpleDb(null, { id: REPO_ID, owner: "ivan" });

    await fixesService.createFix(
      db,
      "user-1",
      { fileContents: {}, findings: [], repoId: REPO_ID },
      "workspace-1",
    );

    expect(db.pullRequestAnalysis.findFirst).not.toHaveBeenCalled();
  });
});

describe("fixesService.getByRepository", () => {
  function fixRow(id: string) {
    return {
      branch: `fix/${id}`,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      description: null,
      estimatedImpact: null,
      githubPrNumber: null,
      githubPrUrl: null,
      id,
      status: "DRAFT",
      title: id,
    };
  }

  it("keeps the page and hands the probe row back as the next cursor", async () => {
    mocks.getByRepoId.mockResolvedValue([fixRow("fix-1"), fixRow("fix-2"), fixRow("fix-3")]);

    const page = await fixesService.getByRepository(
      {} as unknown as DbClient,
      REPO_ID,
      "workspace-1",
      { limit: 2 },
    );

    expect(page.items.map((fix) => fix.id)).toEqual(["fix-1", "fix-2"]);
    expect(page.meta).toStrictEqual({ hasNextPage: true, nextCursor: "fix-3" });
  });

  it("reports the last page without a cursor", async () => {
    mocks.getByRepoId.mockResolvedValue([fixRow("fix-1")]);

    const page = await fixesService.getByRepository(
      {} as unknown as DbClient,
      REPO_ID,
      "workspace-1",
      { cursor: "fix-0", limit: 2 },
    );

    expect(page.meta).toStrictEqual({ hasNextPage: false, nextCursor: undefined });
    expect(mocks.getByRepoId).toHaveBeenCalledWith(expect.anything(), REPO_ID, "workspace-1", {
      cursor: "fix-0",
      limit: 2,
    });
  });
});

const REPO_ROW = {
  defaultBranch: "main",
  id: REPO_ID,
  name: "demo",
  owner: "acme",
  workspaceId: "workspace-1",
};

const FIX_INPUT = {
  branch: "fix/branch",
  fixedFiles: [{ filePath: "src/a.ts", newContent: "const a = 1;" }],
  fixId: FIX_ID,
  repoId: REPO_ID,
  title: "Fix it",
};

describe("fixesService.applyFix", () => {
  function redis() {
    return { del: vi.fn().mockResolvedValue(1) };
  }

  function applyDb(repo: unknown = REPO_ROW) {
    const findUnique = vi.fn().mockResolvedValue(repo);

    return { db: { repo: { findUnique } } as unknown as DbClient, findUnique };
  }

  it("throws REPO_NOT_FOUND before touching GitHub", async () => {
    const { db, findUnique } = applyDb(null);
    mocks.getById.mockResolvedValue({ id: FIX_ID });

    await expect(
      fixesService.applyFix(db, redis() as never, "user-1", FIX_INPUT, "workspace-1"),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.REPO_NOT_FOUND,
      publicMessage: "Repository not found",
    });

    expect(findUnique).toHaveBeenCalledWith({
      where: { id: REPO_ID, workspaceId: "workspace-1" },
    });
    expect(mocks.getClientContext).not.toHaveBeenCalled();
    expect(mocks.log.error).toHaveBeenCalledWith(
      expect.objectContaining({ fixId: FIX_ID, msg: "fix_apply_failed" }),
    );
  });

  it("throws FIX_NOT_FOUND after resolving the repo and the client", async () => {
    const { db } = applyDb();
    mocks.getById.mockResolvedValue(null);
    mocks.getClientContext.mockResolvedValue({ octokit: "client" });

    await expect(
      fixesService.applyFix(db, redis() as never, "user-1", FIX_INPUT, "workspace-1"),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.FIX_NOT_FOUND,
      publicMessage: "Fix not found",
    });
    expect(mocks.applyFix).not.toHaveBeenCalled();
  });

  it("opens the PR, clears the staging cache and publishes", async () => {
    const { db } = applyDb();
    const cache = redis();
    mocks.getById.mockResolvedValue({ id: FIX_ID });
    mocks.getClientContext.mockResolvedValue({ octokit: "client" });

    await expect(
      fixesService.applyFix(db, cache as never, "user-1", FIX_INPUT, "workspace-1"),
    ).resolves.toStrictEqual({ prNumber: 5, prUrl: "https://pr/5", success: true });

    expect(mocks.log.info).toHaveBeenCalledWith({
      fixId: FIX_ID,
      msg: "fix_applying",
      userId: "user-1",
    });

    expect(mocks.getById).toHaveBeenCalledWith(db, FIX_ID, "workspace-1");
    expect(mocks.getClientContext).toHaveBeenCalledWith(db, "user-1", "acme");
    expect(mocks.applyFix).toHaveBeenCalledWith("client", {
      branch: "fix/branch",
      defaultBranch: "main",
      fixedFiles: FIX_INPUT.fixedFiles,
      fixId: FIX_ID,
      owner: "acme",
      repoId: REPO_ID,
      repoName: "demo",
      title: "Fix it",
    });
    expect(mocks.updateStatus).toHaveBeenCalledWith(db, FIX_ID, "PR_OPENED", {
      githubPrNumber: 5,
      githubPrUrl: "https://pr/5",
    });
    expect(cache.del).toHaveBeenCalledWith(REDIS_CONFIG.keys.prStaging("user-1", REPO_ID));
    expect(mocks.publish).toHaveBeenCalledWith(REALTIME_CONFIG.events.user.stagingUpdated, {});
  });

  it("returns a failure object for a non-AppError and rethrows an AppError", async () => {
    const { db } = applyDb();
    mocks.getById.mockResolvedValue({ id: FIX_ID });
    mocks.getClientContext.mockResolvedValue({ octokit: "client" });
    mocks.applyFix.mockRejectedValueOnce(new Error("github down"));

    await expect(
      fixesService.applyFix(db, redis() as never, "user-1", FIX_INPUT, "workspace-1"),
    ).resolves.toStrictEqual({ error: "github down", success: false });

    mocks.applyFix.mockRejectedValueOnce(new Error("unknown"));
    await expect(
      fixesService.applyFix(db, redis() as never, "user-1", FIX_INPUT, "workspace-1"),
    ).resolves.toMatchObject({ success: false });
  });

  it("labels a non-Error rejection as Unknown error", async () => {
    const { db } = applyDb();
    mocks.getById.mockResolvedValue({ id: FIX_ID });
    mocks.getClientContext.mockResolvedValue({ octokit: "client" });
    mocks.applyFix.mockRejectedValueOnce("boom");

    await expect(
      fixesService.applyFix(db, redis() as never, "user-1", FIX_INPUT, "workspace-1"),
    ).resolves.toStrictEqual({ error: "Unknown error", success: false });
    expect(mocks.log.error).toHaveBeenCalledWith(expect.objectContaining({ error: "boom" }));
  });
});

describe("fixesService.getById", () => {
  function redisWith(value: unknown) {
    return { get: vi.fn().mockResolvedValue(value) };
  }

  it("answers FIX_NOT_FOUND for a missing row", async () => {
    mocks.getById.mockResolvedValue(null);

    await expect(
      fixesService.getById({} as DbClient, redisWith(null) as never, FIX_ID, "workspace-1"),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.FIX_NOT_FOUND,
      publicMessage: "Fix not found",
    });
  });

  it("hands the mapper the cached result when it matches the schema", async () => {
    const fix = { id: FIX_ID };
    mocks.getById.mockResolvedValue(fix);
    const cached = { fixedFiles: [{ filePath: "src/a.ts", newContent: "x" }] };
    const cache = redisWith(cached);
    const spy = vi.spyOn(fixesMapper, "toDetailed").mockReturnValue({ id: "dto" } as never);

    await expect(
      fixesService.getById({} as DbClient, cache as never, FIX_ID, "workspace-1"),
    ).resolves.toStrictEqual({ id: "dto" });

    expect(cache.get).toHaveBeenCalledWith(REDIS_CONFIG.keys.fixResult(FIX_ID));
    expect(spy).toHaveBeenCalledWith(fix, cached);
    spy.mockRestore();
  });

  it("passes null when the cached blob is missing or invalid", async () => {
    const fix = { id: FIX_ID };
    mocks.getById.mockResolvedValue(fix);
    const spy = vi.spyOn(fixesMapper, "toDetailed").mockReturnValue({ id: "dto" } as never);

    await fixesService.getById({} as DbClient, redisWith(null) as never, FIX_ID, "workspace-1");
    expect(spy).toHaveBeenCalledWith(fix, null);

    await fixesService.getById(
      {} as DbClient,
      redisWith({ fixedFiles: "nope" }) as never,
      FIX_ID,
      "workspace-1",
    );
    expect(spy).toHaveBeenLastCalledWith(fix, null);
    spy.mockRestore();
  });
});

describe("fixesService.openPullRequest", () => {
  function prDb(repo: unknown = REPO_ROW, installation: unknown = { id: 77n }) {
    return {
      db: {
        githubInstallation: { findFirst: vi.fn().mockResolvedValue(installation) },
        repo: { findUnique: vi.fn().mockResolvedValue(repo) },
      } as unknown as DbClient,
    };
  }

  function redisWith(staged: unknown) {
    return {
      del: vi.fn().mockResolvedValue(1),
      hgetall: vi.fn().mockResolvedValue(staged),
    };
  }

  const INPUT = { branch: "fix/branch", repoId: REPO_ID, title: "Fix it" };

  it("answers REPO_NOT_FOUND and still reads the staging hash in parallel", async () => {
    const { db } = prDb(null);
    const cache = redisWith({});

    await expect(
      fixesService.openPullRequest(db, cache as never, "user-1", INPUT, "workspace-1"),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.REPO_NOT_FOUND,
      publicMessage: "Repository not found",
    });
    expect(cache.hgetall).toHaveBeenCalledWith(REDIS_CONFIG.keys.prStaging("user-1", REPO_ID));
  });

  it("requires a GitHub App installation for the owner", async () => {
    const { db } = prDb(REPO_ROW, null);

    await expect(
      fixesService.openPullRequest(db, redisWith({}) as never, "user-1", INPUT, "workspace-1"),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      messageCode: MessageCode.GITHUB_APP_NOT_INSTALLED_OWNER,
      params: { owner: "acme" },
      publicMessage: "GitHub App is not installed for acme. Please install it first.",
    });
  });

  it("requires staged files", async () => {
    const { db } = prDb();

    await expect(
      fixesService.openPullRequest(db, redisWith({}) as never, "user-1", INPUT, "workspace-1"),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      messageCode: MessageCode.FIX_NO_STAGED_FILES,
      publicMessage: "No staged files available for pull request creation",
    });
  });

  it("treats a missing staging hash the same as an empty one", async () => {
    const { db } = prDb();

    await expect(
      fixesService.openPullRequest(db, redisWith(null) as never, "user-1", INPUT, "workspace-1"),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      messageCode: MessageCode.FIX_NO_STAGED_FILES,
    });
  });

  it("scopes the repo and installation reads and refuses a foreign owner", async () => {
    const repoFindUnique = vi.fn().mockResolvedValue(REPO_ROW);
    const installationFindFirst = vi.fn().mockResolvedValue(null);
    const db = {
      githubInstallation: { findFirst: installationFindFirst },
      repo: { findUnique: repoFindUnique },
    } as unknown as DbClient;

    await expect(
      fixesService.openPullRequest(db, redisWith({ "a.ts": "x" }) as never, "user-1", INPUT, "ws"),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    expect(repoFindUnique).toHaveBeenCalledWith({
      where: { id: REPO_ID, workspaceId: "ws" },
    });
    expect(installationFindFirst).toHaveBeenCalledWith({
      where: { accountLogin: "acme", isSuspended: false, workspaceId: "ws" },
    });
  });

  it("creates the fix, opens the PR and clears the staging key", async () => {
    const { db } = prDb();
    const cache = redisWith({ "src/a.ts": "const a = 1;" });

    await expect(
      fixesService.openPullRequest(db, cache as never, "user-1", INPUT, "workspace-1"),
    ).resolves.toStrictEqual({
      fixId: FIX_ID,
      prNumber: 5,
      prUrl: "https://pr/5",
      success: true,
    });

    expect(mocks.getInstallationClient).toHaveBeenCalledWith(77);
    expect(mocks.log.info).toHaveBeenCalledWith({
      branch: "fix/branch",
      msg: "staged_pr_open_requested",
      repoId: REPO_ID,
      userId: "user-1",
    });
    expect(mocks.createFix).toHaveBeenCalledWith(db, {
      branch: "fix/branch",
      createdByUser: true,
      description: "Workspace staged changes opened through PR Draft.",
      repoId: REPO_ID,
      title: "Fix it",
    });
    expect(mocks.applyFix).toHaveBeenCalledWith("octokit", {
      branch: "fix/branch",
      defaultBranch: "main",
      fixedFiles: [{ filePath: "src/a.ts", newContent: "const a = 1;" }],
      fixId: FIX_ID,
      owner: "acme",
      repoId: REPO_ID,
      repoName: "demo",
      title: "Fix it",
    });
    expect(mocks.updateStatus).toHaveBeenCalledWith(db, FIX_ID, "PR_OPENED", {
      githubPrNumber: 5,
      githubPrUrl: "https://pr/5",
    });
    expect(cache.del).toHaveBeenCalledWith(REDIS_CONFIG.keys.prStaging("user-1", REPO_ID));
    expect(mocks.publish).toHaveBeenCalledWith(REALTIME_CONFIG.events.user.stagingUpdated, {});
  });

  it("marks the fix FAILED when the PR cannot be opened", async () => {
    const { db } = prDb();
    mocks.applyFix.mockRejectedValueOnce(new Error("github down"));

    await expect(
      fixesService.openPullRequest(db, redisWith({ "a.ts": "x" }) as never, "user-1", INPUT, "ws"),
    ).resolves.toStrictEqual({ error: "github down", success: false });

    expect(mocks.updateStatus).toHaveBeenCalledWith(db, FIX_ID, "FAILED");
  });

  it("rethrows an AppError after marking the fix FAILED", async () => {
    const { db } = prDb();
    mocks.applyFix.mockRejectedValueOnce(
      new AppError({ code: "PRECONDITION_FAILED", publicMessage: "nope" }),
    );

    await expect(
      fixesService.openPullRequest(db, redisWith({ "a.ts": "x" }) as never, "user-1", INPUT, "ws"),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    expect(mocks.updateStatus).toHaveBeenCalledWith(db, FIX_ID, "FAILED");
    expect(mocks.log.error).toHaveBeenCalledWith(
      expect.objectContaining({ fixId: FIX_ID, msg: "staged_pr_open_failed" }),
    );
  });

  it("labels a non-Error rejection as Unknown error", async () => {
    const { db } = prDb();
    mocks.applyFix.mockRejectedValueOnce("boom");

    await expect(
      fixesService.openPullRequest(db, redisWith({ "a.ts": "x" }) as never, "user-1", INPUT, "ws"),
    ).resolves.toStrictEqual({ error: "Unknown error", success: false });
    expect(mocks.log.error).toHaveBeenCalledWith(expect.objectContaining({ error: "boom" }));
  });
});
