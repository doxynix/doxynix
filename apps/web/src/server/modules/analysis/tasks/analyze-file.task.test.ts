import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findRepo: vi.fn(),
  publish: vi.fn(),
  runAudit: vi.fn(),
  setFileAction: vi.fn(),
  toPreview: vi.fn(),
  user: vi.fn(),
}));

vi.mock("@trigger.dev/sdk", () => ({
  task: (config: unknown) => config,
}));

vi.mock("@/server/utils/task-config", () => ({
  TASK_CONFIGS: { analyzeSingleFile: {} },
}));

vi.mock("@/server/core/db", () => ({
  prisma: { repo: { findFirst: mocks.findRepo } },
}));

vi.mock("@/server/core/redis", () => ({
  redisService: { fileActions: { set: mocks.setFileAction } },
}));

vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: mocks.user },
}));

vi.mock("../logic/quick-file-audit", () => ({ runQuickFileAudit: mocks.runAudit }));

vi.mock("../logic/repo-file-action-preview", () => ({
  toQuickFileAuditPreview: mocks.toPreview,
}));

import { analyzeFileTask } from "./analyze-file.task";

const ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const COMMIT_SHA = "abc123";
const PATH = "src/server/service.ts";
const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";
const USER_ID = "user-1";
const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

const SYNC_META = {
  analysisRef: { analysisId: ANALYSIS_ID, commitSha: COMMIT_SHA },
  consistency: "matched" as const,
  consistencyNote: "The file action matches the latest completed analysis snapshot.",
  contentRef: { analysisId: ANALYSIS_ID, commitSha: COMMIT_SHA },
  contextDiagnostics: { contextStrength: "strong" as const, hasContext: true },
  contextMeta: { graphBacked: true },
};

const PAYLOAD = {
  analysisId: ANALYSIS_ID,
  branch: "main",
  commitSha: COMMIT_SHA,
  content: "export const value = 1;",
  language: "typescript",
  path: PATH,
  repoId: REPO_ID,
  syncMeta: SYNC_META,
  userId: USER_ID,
  workspaceId: WORKSPACE_ID,
};

const TASK = analyzeFileTask as unknown as {
  run: (payload: typeof PAYLOAD) => Promise<Record<string, unknown>>;
};

const AUDIT = { confidence: 0.9, path: PATH, summary: "Looks fine." };
const PREVIEW = {
  action: "quick-file-audit",
  path: PATH,
  title: "Quick file audit (graph-backed)",
};

describe("analyze-single-file task", () => {
  it("registers the id that callers trigger", () => {
    expect((analyzeFileTask as unknown as { id: string }).id).toBe("analyze-single-file");
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findRepo.mockResolvedValue({ id: REPO_ID });
    mocks.runAudit.mockResolvedValue(AUDIT);
    mocks.toPreview.mockReturnValue(PREVIEW);
    mocks.setFileAction.mockResolvedValue(undefined);
    mocks.user.mockReturnValue({ publish: mocks.publish });
    mocks.publish.mockResolvedValue(undefined);
  });

  it("scopes the repo lookup to the caller's workspace", async () => {
    await TASK.run(PAYLOAD);

    expect(mocks.findRepo).toHaveBeenCalledWith({
      select: { id: true },
      where: { id: REPO_ID, workspaceId: WORKSPACE_ID },
    });
  });

  it("refuses to run against a repo outside the workspace", async () => {
    // breaks when: the `repo == null` guard is removed and the audit runs unauthenticated.
    mocks.findRepo.mockResolvedValue(null);

    await expect(TASK.run(PAYLOAD)).rejects.toThrow("Repository not found or access denied");

    expect(mocks.runAudit).not.toHaveBeenCalled();
    expect(mocks.setFileAction).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("publishes the completed preview under the action cache and user channel", async () => {
    const result = await TASK.run(PAYLOAD);

    expect(mocks.runAudit).toHaveBeenCalledWith(USER_ID, PAYLOAD);
    expect(mocks.toPreview).toHaveBeenCalledWith({ ...AUDIT, ...SYNC_META });

    const completed = { ...PREVIEW, analysisId: ANALYSIS_ID, commitSha: COMMIT_SHA };
    expect(mocks.setFileAction).toHaveBeenCalledWith(USER_ID, PATH, "quick-file-audit", completed);
    expect(mocks.user).toHaveBeenCalledWith(USER_ID);
    expect(mocks.publish).toHaveBeenCalledWith("fileActionCompleted", {
      path: PATH,
      type: "AUDIT",
    });
    expect(result).toEqual(completed);
  });

  it("keeps the cache write and the realtime event on the same payload", async () => {
    // breaks when: the cached result and the emitted path diverge (e.g. a stale path variable).
    await TASK.run({ ...PAYLOAD, path: "src/other.ts" });

    expect(mocks.setFileAction).toHaveBeenCalledWith(
      USER_ID,
      "src/other.ts",
      "quick-file-audit",
      expect.anything(),
    );
    expect(mocks.publish).toHaveBeenCalledWith("fileActionCompleted", {
      path: "src/other.ts",
      type: "AUDIT",
    });
  });
});
