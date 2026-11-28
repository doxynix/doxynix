import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  repoFindFirst: vi.fn(),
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
  prisma: { repo: { findFirst: mocks.repoFindFirst } },
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/utils/task-logger", () => ({
  taskLogger: { error: vi.fn(), log: vi.fn() },
}));

vi.mock("@/server/core/posthog-events", () => ({ trackServerEvent: mocks.trackServerEvent }));

vi.mock("@/server/core/redis", () => ({
  redisClient: { set: vi.fn(async () => "OK") },
  redisService: {},
}));

vi.mock("@/server/core/github/github-content", () => ({ githubBrowseService: {} }));

vi.mock("../analysis.repository", () => ({
  analysisRepo: { updateStatus: mocks.updateStatus },
}));

vi.mock("../logic/fix-generator", () => ({
  FixService: class FixService {},
}));

import { generateFixTask } from "./generate-fix.task";

const FIX_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const USER_ID = "user-1";

describe("generate-fix analytics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.repoFindFirst.mockResolvedValue(null);
    mocks.updateStatus.mockResolvedValue(undefined);
  });

  it("emits the failure event without the error text or repo identity", async () => {
    const task = generateFixTask as unknown as {
      run: (payload: unknown) => Promise<unknown>;
    };

    await expect(
      task.run({
        fileContents: {},
        findings: [],
        fixId: FIX_ID,
        repoId: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c",
        userId: USER_ID,
        workspaceId: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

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
