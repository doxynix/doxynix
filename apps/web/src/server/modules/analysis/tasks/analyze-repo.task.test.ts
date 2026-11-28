import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  attachRunId: vi.fn(),
  finalize: vi.fn(),
  getAnalysisContext: vi.fn(),
  milestone: vi.fn(),
  recordAnalysisUsage: vi.fn(),
  recordCacheHitUsage: vi.fn(),
  releaseAnalysisUsage: vi.fn(),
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
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/utils/task-logger", () => ({
  taskLogger: { error: vi.fn(), log: vi.fn() },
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
  analysisLifecycleService: { attachRunId: mocks.attachRunId },
}));

vi.mock("@/server/modules/analysis/logic/repo-file-scanner", () => ({
  cleanup: vi.fn(),
  readAndFilterFiles: vi.fn(),
}));

vi.mock("../ai/ai-pipeline", () => ({ generateDeepDocs: vi.fn(), runAiPipeline: vi.fn() }));
vi.mock("../engine/metrics/code-metrics", () => ({ analyzeRepository: vi.fn() }));
vi.mock("../engine/metrics/common-metrics", () => ({
  calculateTeamRoles: vi.fn(),
  computeChangeCoupling: vi.fn(),
  computeGitChurnHotspots: vi.fn(),
}));
vi.mock("../engine/pipeline/artifacts", () => ({ buildRepositoryArtifacts: vi.fn() }));
vi.mock("@/server/core/git/clone", () => ({ cloneRepository: vi.fn() }));
vi.mock("@/server/core/github/github-api", () => ({ calculateBusFactor: vi.fn() }));
vi.mock("./handle-task-error", () => ({ handleError: vi.fn() }));

import { analyzeRepoTask } from "./analyze-repo.task";

const ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const USER_ID = "user-1";
const WORKSPACE_ID = "ws-1";

describe("analyze-repo analytics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.attachRunId.mockResolvedValue(true);
    mocks.getAnalysisContext.mockResolvedValue({ currentSha: "sha-1", repo: null, token: "t" });
    mocks.milestone.mockResolvedValue(undefined);
    mocks.finalize.mockResolvedValue(undefined);
    mocks.recordCacheHitUsage.mockResolvedValue(undefined);
    mocks.releaseAnalysisUsage.mockResolvedValue(undefined);
  });

  it("emits the skip event with a duration and no error, path or sha", async () => {
    const task = analyzeRepoTask as unknown as {
      run: (payload: unknown, args: unknown) => Promise<unknown>;
    };

    await task.run(
      {
        analysisId: ANALYSIS_ID,
        docTypes: [],
        language: "en",
        selectedFiles: [],
        userId: USER_ID,
        workspaceId: WORKSPACE_ID,
      },
      { ctx: { run: { id: "run-1" } } },
    );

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
});
