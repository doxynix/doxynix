import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createFix: vi.fn(),
  findPRAnalysis: vi.fn(),
  findRepo: vi.fn(),
  fixSet: vi.fn(),
  getFileContent: vi.fn(),
  redisSet: vi.fn(),
  trackServerEvent: vi.fn(),
  updateStatus: vi.fn(),
}));

vi.mock("@trigger.dev/sdk", () => ({
  task: (config: unknown) => config,
}));

vi.mock("@/server/utils/task-config", () => ({
  TASK_CONFIGS: { generateFix: {} },
}));

vi.mock("@/server/utils/redis", () => ({
  REDIS_CONFIG: { keys: { fixResult: (id: string) => `fix:${id}` }, ttl: { fixResult: 60 } },
}));

vi.mock("@/server/core/db", () => ({
  prisma: {
    pullRequestAnalysis: { findFirst: mocks.findPRAnalysis },
    repo: { findFirst: mocks.findRepo },
  },
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/utils/task-logger", () => ({
  taskLogger: { error: vi.fn(), log: vi.fn() },
}));

vi.mock("@/server/core/posthog-events", () => ({ trackServerEvent: mocks.trackServerEvent }));

vi.mock("@/server/core/redis", () => ({
  redisClient: { set: mocks.redisSet },
  redisService: { fixes: { set: mocks.fixSet } },
}));

vi.mock("@/server/core/github/github-content", () => ({
  githubBrowseService: { getFileContent: mocks.getFileContent },
}));

vi.mock("../analysis.repository", () => ({
  analysisRepo: { updateStatus: mocks.updateStatus },
}));

vi.mock("../logic/fix-generator", () => ({
  FixService: class {
    createFixFromAnalysis(input: unknown) {
      return mocks.createFix(input);
    }
  },
}));

import { generateFixTask } from "./generate-fix.task";

const FIX_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const PR_ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";
const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";
const USER_ID = "user-1";
const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

type Finding = { file: string; line: number; type: string };

type Payload = {
  fileContents: Record<string, string>;
  findings: Finding[];
  fixId: string;
  prAnalysisId?: string;
  repoId: string;
  userId: string;
  workspaceId: string;
};

const TASK = generateFixTask as unknown as { run: (payload: Payload) => Promise<unknown> };

const payload = (overrides: Partial<Payload> = {}): Payload => ({
  fileContents: {},
  findings: [],
  fixId: FIX_ID,
  repoId: REPO_ID,
  userId: USER_ID,
  workspaceId: WORKSPACE_ID,
  ...overrides,
});

const REPO = { defaultBranch: "main", id: REPO_ID, language: "typescript" };

const FIX_RESULT = {
  estimatedImpact: "high",
  fixedFiles: [{ filePath: "src/a.ts", newContent: "fixed" }],
};

describe("generate-fix task", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findRepo.mockResolvedValue(REPO);
    mocks.findPRAnalysis.mockResolvedValue(null);
    mocks.createFix.mockResolvedValue(FIX_RESULT);
    mocks.getFileContent.mockResolvedValue({ content: "fetched" });
    mocks.redisSet.mockResolvedValue("OK");
    mocks.fixSet.mockResolvedValue(undefined);
    mocks.updateStatus.mockResolvedValue(undefined);
  });

  describe("analytics", () => {
    it("emits the failure event without the error text or repo identity", async () => {
      mocks.findRepo.mockResolvedValue(null);

      await expect(TASK.run(payload())).rejects.toMatchObject({ code: "NOT_FOUND" });

      expect(mocks.trackServerEvent).toHaveBeenCalledTimes(1);

      const [event, props, distinctId] = mocks.trackServerEvent.mock.calls[0] as [
        string,
        Record<string, unknown>,
        string,
      ];
      expect(event).toBe("fix_generation_failed");
      expect(props).toMatchObject({ findings_count: 0, fix_id: FIX_ID });
      expect(props.duration_ms).toBeTypeOf("number");
      expect(Object.keys(props).sort()).toEqual([
        "duration_ms",
        "findings_count",
        "fix_id",
        "is_pr_scoped",
        "repo_id",
      ]);
      expect(JSON.stringify(props)).not.toMatch(
        /errorMessage|stack|tempClonePath|currentSha|owner|repoName|filePath/u,
      );
      expect(distinctId).toBe(USER_ID);
    });
  });

  describe("repo guard", () => {
    it("fails the fix and caches the reason when the repo is inaccessible", async () => {
      // breaks when: a missing repo leaves the fix row stuck in its previous status.
      mocks.findRepo.mockResolvedValue(null);

      await expect(TASK.run(payload())).rejects.toMatchObject({ code: "NOT_FOUND" });

      expect(mocks.findRepo).toHaveBeenCalledWith({
        where: { id: REPO_ID, workspaceId: WORKSPACE_ID },
      });
      expect(mocks.updateStatus).toHaveBeenCalledTimes(1);
      expect(mocks.updateStatus).toHaveBeenCalledWith(expect.anything(), FIX_ID, "FAILED");
      expect(mocks.redisSet).toHaveBeenCalledWith(
        `fix:${FIX_ID}`,
        { error: "Repository not found" },
        { ex: 60 },
      );
      expect(mocks.createFix).not.toHaveBeenCalled();
    });
  });

  describe("successful generation", () => {
    it("transitions GENERATING to COMPLETED and caches the fix", async () => {
      // breaks when: a status transition is dropped and the UI never leaves the spinner.
      const result = await TASK.run(
        payload({
          fileContents: { "src/a.ts": "const a = 1;", "src/b.ts": "const b = 2;" },
          findings: [
            { file: "src/a.ts", line: 3, type: "BUG" },
            { file: "src/b.ts", line: 5, type: "STYLE" },
          ],
        }),
      );

      expect(mocks.updateStatus.mock.calls).toEqual([
        [expect.anything(), FIX_ID, "GENERATING"],
        [expect.anything(), FIX_ID, "COMPLETED"],
      ]);
      expect(mocks.createFix).toHaveBeenCalledWith({
        fileContents: { "src/a.ts": "const a = 1;", "src/b.ts": "const b = 2;" },
        findings: [
          { file: "src/a.ts", line: 3, type: "BUG" },
          { file: "src/b.ts", line: 5, type: "STYLE" },
        ],
        prAnalysisId: undefined,
        repoContext: { language: "typescript" },
        repoId: REPO_ID,
      });
      expect(mocks.fixSet).toHaveBeenCalledWith(FIX_ID, FIX_RESULT);
      expect(mocks.redisSet).not.toHaveBeenCalled();
      expect(result).toEqual({ fixId: FIX_ID, success: true });

      const [event, props] = mocks.trackServerEvent.mock.calls[0] as [
        string,
        Record<string, unknown>,
      ];
      expect(event).toBe("fix_generated");
      expect(props).toEqual({
        duration_ms: expect.any(Number),
        estimated_impact: "high",
        findings_count: 2,
        fix_id: FIX_ID,
        fixed_files_count: 1,
        is_pr_scoped: false,
        repo_id: REPO_ID,
        unique_files_count: 2,
      });
    });

    it("falls back to typescript when the repo has no detected language", async () => {
      mocks.findRepo.mockResolvedValue({ ...REPO, language: null });

      await TASK.run(payload({ fileContents: { "src/a.ts": "x" } }));

      expect(mocks.createFix).toHaveBeenCalledWith(
        expect.objectContaining({ repoContext: { language: "typescript" } }),
      );
    });

    it("counts a file once even when several findings touch it", async () => {
      await TASK.run(
        payload({
          fileContents: { "src/a.ts": "a", "src/b.ts": "b" },
          findings: [
            { file: "src/a.ts", line: 1, type: "BUG" },
            { file: "src/a.ts", line: 9, type: "STYLE" },
            { file: "src/b.ts", line: 2, type: "BUG" },
          ],
        }),
      );

      expect(mocks.getFileContent).not.toHaveBeenCalled();
      const [, props] = mocks.trackServerEvent.mock.calls[0] as [string, Record<string, unknown>];
      expect(props).toMatchObject({ findings_count: 3, unique_files_count: 2 });
    });
  });

  describe("file content resolution", () => {
    it("fetches missing content at the PR head SHA and marks the run PR-scoped", async () => {
      // breaks when: the fix is generated against the default branch instead of the reviewed commit.
      mocks.findPRAnalysis.mockResolvedValue({ headSha: "head-sha" });

      await TASK.run(
        payload({
          findings: [{ file: "src/c.ts", line: 1, type: "BUG" }],
          prAnalysisId: PR_ANALYSIS_ID,
        }),
      );

      expect(mocks.findPRAnalysis).toHaveBeenCalledWith({
        select: { headSha: true },
        where: { id: PR_ANALYSIS_ID, repo: { workspaceId: WORKSPACE_ID } },
      });
      expect(mocks.getFileContent).toHaveBeenCalledWith({
        branch: "head-sha",
        db: expect.anything(),
        path: "src/c.ts",
        prisma: expect.anything(),
        repoId: REPO_ID,
        userId: USER_ID,
        workspaceId: WORKSPACE_ID,
      });
      expect(mocks.createFix).toHaveBeenCalledWith(
        expect.objectContaining({ fileContents: { "src/c.ts": "fetched" } }),
      );
      const [, props] = mocks.trackServerEvent.mock.calls[0] as [string, Record<string, unknown>];
      expect(props).toMatchObject({ is_pr_scoped: true });
    });

    it("falls back to the default branch when the PR analysis row is gone", async () => {
      mocks.findPRAnalysis.mockResolvedValue(null);

      await TASK.run(
        payload({
          findings: [{ file: "src/c.ts", line: 1, type: "BUG" }],
          prAnalysisId: PR_ANALYSIS_ID,
        }),
      );

      expect(mocks.getFileContent).toHaveBeenCalledWith(
        expect.objectContaining({ branch: "main" }),
      );
    });

    it("fails the run when GitHub cannot return a required file", async () => {
      // breaks when: an autofetch failure silently continues with a partial file map.
      mocks.getFileContent.mockRejectedValue(new Error("404"));

      await expect(
        TASK.run(payload({ findings: [{ file: "src/c.ts", line: 1, type: "BUG" }] })),
      ).rejects.toThrow("Failed to retrieve file src/c.ts from GitHub repository.");

      expect(mocks.createFix).not.toHaveBeenCalled();
      expect(mocks.fixSet).not.toHaveBeenCalled();
      expect(mocks.updateStatus).toHaveBeenCalledWith(expect.anything(), FIX_ID, "FAILED");
      expect(mocks.redisSet).toHaveBeenCalledWith(
        `fix:${FIX_ID}`,
        { error: "Failed to retrieve file src/c.ts from GitHub repository." },
        { ex: 60 },
      );
    });
  });

  describe("failure path", () => {
    it("caches the generator failure and still marks the fix FAILED", async () => {
      mocks.createFix.mockRejectedValue(new Error("model unavailable"));

      await expect(TASK.run(payload({ fileContents: { "src/a.ts": "x" } }))).rejects.toThrow(
        "model unavailable",
      );

      expect(mocks.updateStatus.mock.calls).toEqual([
        [expect.anything(), FIX_ID, "GENERATING"],
        [expect.anything(), FIX_ID, "FAILED"],
      ]);
      expect(mocks.redisSet).toHaveBeenCalledWith(
        `fix:${FIX_ID}`,
        { error: "model unavailable" },
        { ex: 60 },
      );
      expect(mocks.fixSet).not.toHaveBeenCalled();
    });
  });
});
