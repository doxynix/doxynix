import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  analyzeFailed: vi.fn(),
  repoFindFirst: vi.fn(),
  trackServerEvent: vi.fn(),
  updatePRAnalysisStatus: vi.fn(),
}));

vi.mock("@trigger.dev/sdk", () => ({
  task: (config: unknown) => config,
}));

vi.mock("@/server/utils/task-config", () => ({
  TASK_CONFIGS: { analyzePr: {} },
}));

vi.mock("@/server/core/db", () => ({
  prisma: { repo: { findFirst: mocks.repoFindFirst } },
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/utils/task-logger", () => ({
  taskLogger: { error: vi.fn(), log: vi.fn() },
}));

vi.mock("@/server/core/posthog-events", () => ({ trackServerEvent: mocks.trackServerEvent }));

vi.mock("../analysis.repository", () => ({
  analysisRepo: { updatePRAnalysisStatus: mocks.updatePRAnalysisStatus },
}));

vi.mock("./pr-analysis-logger", () => ({
  prAnalysisLogger: { analyzeFailed: mocks.analyzeFailed },
}));

import { analyzePrTask } from "./analyze-pr.task";

const PAYLOAD = {
  baseSha: "base",
  headSha: "head",
  owner: "acme",
  prAnalysisId: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
  prNumber: 42,
  repoId: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c",
  repoName: "backend",
  workspaceId: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d",
};

describe("analyze-pr analytics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.repoFindFirst.mockResolvedValue(null);
    mocks.updatePRAnalysisStatus.mockResolvedValue(undefined);
  });

  it("emits the failure event without the error text, owner or repo name", async () => {
    const task = analyzePrTask as unknown as {
      run: (payload: unknown) => Promise<unknown>;
    };

    await expect(task.run(PAYLOAD)).rejects.toThrow(`Repo with ID ${PAYLOAD.repoId} not found`);

    expect(mocks.trackServerEvent).toHaveBeenCalledTimes(1);

    const [event, props, distinctId] = mocks.trackServerEvent.mock.calls[0] as [
      string,
      Record<string, unknown>,
      string | undefined,
    ];
    expect(event).toBe("pr_analysis_failed");
    expect(props).toMatchObject({ pr_analysis_id: PAYLOAD.prAnalysisId, repo_id: PAYLOAD.repoId });
    expect(props.duration_ms).toBeTypeOf("number");
    expect(Object.keys(props).sort()).toEqual([
      "duration_ms",
      "is_unexpected",
      "pr_analysis_id",
      "pr_number",
      "repo_id",
      "source",
    ]);
    expect(JSON.stringify(props)).not.toMatch(
      /errorMessage|stack|tempClonePath|currentSha|owner|repoName|filePath/u,
    );
    expect(distinctId).toBeUndefined();
  });
});
