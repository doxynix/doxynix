import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  analyzeRepository: vi.fn(),
  attachRunId: vi.fn(),
  buildRepositoryArtifacts: vi.fn(),
  calculateBusFactor: vi.fn(),
  calculateTeamRoles: vi.fn(),
  cleanup: vi.fn(),
  cloneRepository: vi.fn(),
  computeChangeCoupling: vi.fn(),
  computeGitChurnHotspots: vi.fn(),
  finalize: vi.fn(),
  generateDeepDocs: vi.fn(),
  getAnalysisContext: vi.fn(),
  handleError: vi.fn(),
  logError: vi.fn(),
  milestone: vi.fn(),
  readAndFilterFiles: vi.fn(),
  recordAnalysisUsage: vi.fn(),
  recordCacheHitUsage: vi.fn(),
  releaseAnalysisUsage: vi.fn(),
  runAiPipeline: vi.fn(),
  saveResults: vi.fn(),
  trackServerEvent: vi.fn(),
}));

vi.mock("@trigger.dev/sdk", () => ({
  task: (config: unknown) => config,
}));

vi.mock("@/server/utils/task-config", () => ({
  TASK_CONFIGS: { analyzeRepo: {} },
}));

vi.mock("@/server/core/db", () => ({ prisma: {} }));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { debug: vi.fn(), error: mocks.logError, info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/utils/task-logger", () => ({
  taskLogger: { error: vi.fn(), info: vi.fn(), log: vi.fn() },
}));

vi.mock("@/server/core/posthog-events", () => ({ trackServerEvent: mocks.trackServerEvent }));

vi.mock("@/server/core/usage/usage", () => ({
  recordAnalysisUsage: mocks.recordAnalysisUsage,
  recordCacheHitUsage: mocks.recordCacheHitUsage,
  releaseAnalysisUsage: mocks.releaseAnalysisUsage,
}));

vi.mock("@/server/modules/analysis/logic/analysis-context", () => ({
  getAnalysisContext: mocks.getAnalysisContext,
}));

vi.mock("@/server/modules/analysis/logic/analysis-progress", () => ({
  analysisProgress: { finalize: mocks.finalize, milestone: mocks.milestone },
}));

vi.mock("../services/analysis-lifecycle.service", () => ({
  analysisLifecycleService: { attachRunId: mocks.attachRunId, saveResults: mocks.saveResults },
}));

vi.mock("@/server/modules/analysis/logic/repo-file-scanner", () => ({
  cleanup: mocks.cleanup,
  readAndFilterFiles: mocks.readAndFilterFiles,
}));

vi.mock("../ai/ai-pipeline", () => ({
  generateDeepDocs: mocks.generateDeepDocs,
  runAiPipeline: mocks.runAiPipeline,
}));
vi.mock("../engine/metrics/code-metrics", () => ({ analyzeRepository: mocks.analyzeRepository }));
vi.mock("../engine/metrics/common-metrics", () => ({
  calculateTeamRoles: mocks.calculateTeamRoles,
  computeChangeCoupling: mocks.computeChangeCoupling,
  computeGitChurnHotspots: mocks.computeGitChurnHotspots,
}));
vi.mock("../engine/pipeline/artifacts", () => ({
  buildRepositoryArtifacts: mocks.buildRepositoryArtifacts,
}));
vi.mock("@/server/core/git/clone", () => ({ cloneRepository: mocks.cloneRepository }));
vi.mock("@/server/core/github/github-api", () => ({
  calculateBusFactor: mocks.calculateBusFactor,
}));
vi.mock("./handle-task-error", () => ({ handleError: mocks.handleError }));

import { analyzeRepoTask } from "./analyze-repo.task";

const ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";
const USER_ID = "user-1";
const WORKSPACE_ID = "ws-1";

const REPO = { defaultBranch: "main", id: REPO_ID, name: "repo", owner: "acme" };

const DOCS = {
  generatedApiMarkdown: "api",
  generatedArchitecture: "architecture",
  generatedChangelog: "changelog",
  generatedContributing: "contributing",
  generatedReadme: "readme",
  swaggerYaml: "openapi: 3",
};

type Payload = {
  analysisId: string;
  docTypes: string[];
  forceRefresh?: boolean;
  instructions?: string;
  language: string;
  quotaReserved?: boolean;
  selectedBranch?: string;
  selectedFiles: string[];
  userId: string;
  workspaceId: string;
};

const PAYLOAD: Payload = {
  analysisId: ANALYSIS_ID,
  docTypes: [],
  language: "en",
  selectedFiles: ["src/**"],
  userId: USER_ID,
  workspaceId: WORKSPACE_ID,
};

const TASK = analyzeRepoTask as unknown as {
  run: (payload: Payload, args: unknown) => Promise<unknown>;
};

const run = (payload: Partial<Payload> = {}) =>
  TASK.run({ ...PAYLOAD, ...payload }, { ctx: { run: { id: "run-1" } } });

const milestonePercents = () =>
  mocks.milestone.mock.calls.map(([milestone]) => (milestone as { percent: number }).percent);

describe("analyze-repo task", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.attachRunId.mockResolvedValue(true);
    mocks.getAnalysisContext.mockResolvedValue({ currentSha: "sha-1", repo: REPO, token: "token" });
    mocks.milestone.mockResolvedValue(undefined);
    mocks.finalize.mockResolvedValue(undefined);
    mocks.recordAnalysisUsage.mockResolvedValue(undefined);
    mocks.recordCacheHitUsage.mockResolvedValue(undefined);
    mocks.releaseAnalysisUsage.mockResolvedValue(undefined);
    mocks.saveResults.mockResolvedValue(undefined);
    mocks.cleanup.mockResolvedValue(undefined);
    mocks.cloneRepository.mockResolvedValue(undefined);
    mocks.calculateBusFactor.mockResolvedValue({ busFactor: 2, rawContributors: ["alice"] });
    mocks.readAndFilterFiles.mockResolvedValue([{ path: "src/a.ts" }]);
    mocks.analyzeRepository.mockResolvedValue({ evidence: [], metrics: {} });
    mocks.computeChangeCoupling.mockResolvedValue({});
    mocks.computeGitChurnHotspots.mockResolvedValue([]);
    mocks.calculateTeamRoles.mockReturnValue({});
    mocks.buildRepositoryArtifacts.mockReturnValue({ facts: {}, findings: [] });
    mocks.runAiPipeline.mockResolvedValue({ findings: [] });
    mocks.generateDeepDocs.mockResolvedValue(DOCS);
    mocks.handleError.mockResolvedValue(undefined);
  });

  describe("run attachment", () => {
    it("skips a run whose analysis was cancelled before the worker started", async () => {
      // breaks when: a cancelled row is revived by a late worker.
      mocks.attachRunId.mockResolvedValue(false);

      await expect(run()).resolves.toEqual({ reason: "NOT_PENDING", skipped: true });

      expect(mocks.attachRunId).toHaveBeenCalledWith(ANALYSIS_ID, "run-1");
      expect(mocks.milestone).not.toHaveBeenCalled();
      expect(mocks.getAnalysisContext).not.toHaveBeenCalled();
      expect(mocks.finalize).not.toHaveBeenCalled();
      expect(mocks.trackServerEvent).not.toHaveBeenCalled();
    });
  });

  describe("cache hits", () => {
    it("emits the skip event with a duration and no error, path or sha", async () => {
      mocks.getAnalysisContext.mockResolvedValue({ currentSha: "sha-1", repo: null, token: "t" });

      const result = await run();

      expect(result).toEqual({ reason: "SHA_MATCH", skipped: true });
      expect(mocks.trackServerEvent).toHaveBeenCalledTimes(1);

      const [event, props, distinctId] = mocks.trackServerEvent.mock.calls[0] as [
        string,
        Record<string, unknown>,
        string,
      ];
      expect(event).toBe("repo_analysis_skipped");
      expect(props).toMatchObject({ analysis_id: ANALYSIS_ID, reason: "sha_match" });
      expect(props.duration_ms).toBeTypeOf("number");
      expect(Object.keys(props).sort()).toEqual(["analysis_id", "duration_ms", "reason"]);
      expect(JSON.stringify(props)).not.toMatch(/errorMessage|stack|tempClonePath|currentSha/u);
      expect(distinctId).toBe(USER_ID);
    });

    it("returns the reserved quota on a cache hit and finalizes as DONE", async () => {
      // breaks when: a skipped run keeps charging the workspace for work it did not do.
      mocks.getAnalysisContext.mockResolvedValue({ currentSha: "sha-1", repo: null, token: "t" });

      await run();

      expect(mocks.recordCacheHitUsage).toHaveBeenCalledWith(expect.anything(), {
        analysisId: ANALYSIS_ID,
        idempotencyKey: `cache-hit:${ANALYSIS_ID}`,
        workspaceId: WORKSPACE_ID,
      });
      expect(mocks.releaseAnalysisUsage).toHaveBeenCalledWith(expect.anything(), {
        analysisId: ANALYSIS_ID,
        idempotencyKey: `cache-hit:${ANALYSIS_ID}`,
        workspaceId: WORKSPACE_ID,
      });
      expect(mocks.finalize).toHaveBeenCalledWith(
        ANALYSIS_ID,
        "DONE",
        "Current commit SHA matches last analysis. Skipping re-run.",
      );
      expect(mocks.cloneRepository).not.toHaveBeenCalled();
      expect(mocks.saveResults).not.toHaveBeenCalled();
    });

    it("does not release a quota unit the caller never reserved", async () => {
      mocks.getAnalysisContext.mockResolvedValue({ currentSha: "sha-1", repo: null, token: "t" });

      await run({ quotaReserved: false });

      expect(mocks.recordCacheHitUsage).toHaveBeenCalledOnce();
      expect(mocks.releaseAnalysisUsage).not.toHaveBeenCalled();
    });
  });

  describe("late quota charge", () => {
    it("charges a run that turned out not to be a cache hit", async () => {
      // breaks when: a branch that moved between the pre-check and the clone is never billed.
      await run({ quotaReserved: false });

      expect(mocks.recordAnalysisUsage).toHaveBeenCalledWith(expect.anything(), {
        analysisId: ANALYSIS_ID,
        idempotencyKey: `analysis:late:${ANALYSIS_ID}`,
        workspaceId: WORKSPACE_ID,
      });
      expect(mocks.recordCacheHitUsage).not.toHaveBeenCalled();
    });
  });

  describe("successful analysis", () => {
    it("runs the pipeline against the clone and persists the result", async () => {
      const result = await run({ selectedBranch: "release/2.0" });

      expect(result).toEqual({ success: true });
      expect(mocks.getAnalysisContext).toHaveBeenCalledWith(
        ANALYSIS_ID,
        USER_ID,
        WORKSPACE_ID,
        undefined,
      );
      expect(mocks.cloneRepository).toHaveBeenCalledWith(
        REPO,
        "token",
        expect.stringContaining(`doxynix-clone-${ANALYSIS_ID}`),
        "release/2.0",
      );
      expect(mocks.readAndFilterFiles).toHaveBeenCalledWith(
        expect.stringContaining(`doxynix-clone-${ANALYSIS_ID}`),
        ["src/**"],
      );
      expect(mocks.runAiPipeline).toHaveBeenCalledWith(
        [{ path: "src/a.ts" }],
        {},
        [],
        [],
        expect.objectContaining({ changeCoupling: {}, churnHotspots: [] }),
        undefined,
        ANALYSIS_ID,
        "en",
        USER_ID,
        WORKSPACE_ID,
        REPO_ID,
        "release/2.0",
      );

      expect(mocks.saveResults).toHaveBeenCalledWith(
        expect.objectContaining({
          aiResult: expect.objectContaining({ swaggerYaml: "openapi: 3" }),
          analysisId: ANALYSIS_ID,
          busFactor: 2,
          channelName: `user:${USER_ID}`,
          currentSha: "sha-1",
          generatedDocsData: DOCS,
          hardMetrics: expect.objectContaining({ changeCoupling: {}, churnHotspots: [] }),
          rawContributors: ["alice"],
          repo: REPO,
          repositoryFacts: {},
          repositoryFindings: [],
          userId: USER_ID,
          workspaceId: WORKSPACE_ID,
        }),
      );
      expect(mocks.finalize).toHaveBeenLastCalledWith(
        ANALYSIS_ID,
        "DONE",
        "Analysis completed successfully",
      );

      const [event, props] = mocks.trackServerEvent.mock.calls.at(-1) as [
        string,
        Record<string, unknown>,
      ];
      expect(event).toBe("repo_analysis_completed");
      expect(props).toMatchObject({
        analysis_id: ANALYSIS_ID,
        doc_types_count: 0,
        language: "en",
        selected_files_count: 1,
      });
      expect(props.duration_ms).toBeTypeOf("number");
    });

    it("reports user-visible progress in order", async () => {
      await run();

      expect(milestonePercents()).toEqual([5, 10, 20, 30, 45, 65, 85, 95]);
      expect(mocks.milestone).toHaveBeenCalledWith(
        expect.objectContaining({ analysisId: ANALYSIS_ID, percent: 5, userId: USER_ID }),
      );
    });

    it("still succeeds when the clone cleanup fails", async () => {
      // breaks when: cleanup runs outside the finally guard and masks a finished analysis.
      mocks.cleanup.mockRejectedValue(new Error("rm failed"));

      await expect(run()).resolves.toEqual({ success: true });

      expect(mocks.logError).toHaveBeenCalledWith(
        expect.objectContaining({ msg: "Failed to clean up clone path" }),
      );
    });
  });

  describe("failure path", () => {
    it("marks the analysis FAILED, notifies the user and rethrows", async () => {
      // breaks when: a thrown stage leaves the analysis pending and the run silently dies.
      const error = new Error("github down");
      mocks.calculateBusFactor.mockRejectedValue(error);

      await expect(run()).rejects.toThrow("github down");

      expect(mocks.finalize).toHaveBeenCalledWith(ANALYSIS_ID, "FAILED", "github down");
      expect(mocks.runAiPipeline).not.toHaveBeenCalled();
      expect(mocks.saveResults).not.toHaveBeenCalled();
      expect(mocks.handleError).toHaveBeenCalledWith(
        error,
        ANALYSIS_ID,
        `user:${USER_ID}`,
        expect.stringContaining(`doxynix-clone-${ANALYSIS_ID}`),
      );
      expect(mocks.cleanup).toHaveBeenCalled();

      const [event, props] = mocks.trackServerEvent.mock.calls.at(-1) as [
        string,
        Record<string, unknown>,
      ];
      expect(event).toBe("repo_analysis_failed");
      expect(props).toMatchObject({
        analysis_id: ANALYSIS_ID,
        is_unexpected: false,
        language: "en",
        source: "task",
        stage: "run",
      });
    });

    it("labels a non-Error rejection as unexpected", async () => {
      mocks.calculateBusFactor.mockRejectedValue("boom");

      await expect(run()).rejects.toBe("boom");

      expect(mocks.finalize).toHaveBeenCalledWith(ANALYSIS_ID, "FAILED", "boom");
      const [, props] = mocks.trackServerEvent.mock.calls.at(-1) as [
        string,
        Record<string, unknown>,
      ];
      expect(props).toMatchObject({ is_unexpected: true });
    });
  });
});
