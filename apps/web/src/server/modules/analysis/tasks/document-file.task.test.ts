import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findRepo: vi.fn(),
  publish: vi.fn(),
  redisSet: vi.fn(),
  runPreview: vi.fn(),
  toPreview: vi.fn(),
  user: vi.fn(),
}));

vi.mock("@trigger.dev/sdk", () => ({
  task: (config: unknown) => config,
}));

vi.mock("@/server/utils/task-config", () => ({
  TASK_CONFIGS: { documentSingleFile: {} },
}));

vi.mock("@/server/core/db", () => ({
  prisma: { repo: { findFirst: mocks.findRepo } },
}));

vi.mock("@/server/core/redis", () => ({
  redisClient: { set: mocks.redisSet },
}));

vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: mocks.user },
}));

vi.mock("../logic/document-file-preview", () => ({
  runDocumentFilePreview: mocks.runPreview,
}));

vi.mock("../logic/repo-file-action-preview", () => ({
  toDocumentFilePreview: mocks.toPreview,
}));

import { documentFileTask } from "./document-file.task";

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

const TASK = documentFileTask as unknown as {
  run: (payload: typeof PAYLOAD) => Promise<Record<string, unknown>>;
};

const DOCUMENTED = { confidence: 0.8, documentation: "/** docs */", path: PATH, summary: "Docs." };
const PREVIEW = {
  action: "document-file-preview",
  path: PATH,
  title: "Documentation preview (graph-backed)",
};

describe("document-single-file task", () => {
  it("registers the id that callers trigger", () => {
    expect((documentFileTask as unknown as { id: string }).id).toBe("document-single-file");
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findRepo.mockResolvedValue({ id: REPO_ID });
    mocks.runPreview.mockResolvedValue(DOCUMENTED);
    mocks.toPreview.mockReturnValue(PREVIEW);
    mocks.redisSet.mockResolvedValue("OK");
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
    // breaks when: the `repo == null` guard is removed and docs are generated unauthenticated.
    mocks.findRepo.mockResolvedValue(null);

    await expect(TASK.run(PAYLOAD)).rejects.toThrow("Repository not found or access denied");

    expect(mocks.runPreview).not.toHaveBeenCalled();
    expect(mocks.redisSet).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("caches the preview for the documented path and announces DOCUMENTATION", async () => {
    const result = await TASK.run(PAYLOAD);

    expect(mocks.runPreview).toHaveBeenCalledWith(USER_ID, PAYLOAD);
    expect(mocks.toPreview).toHaveBeenCalledWith({ ...DOCUMENTED, ...SYNC_META });

    // The document task caches the preview as-is; the analysis reference lives in syncMeta.
    expect(mocks.redisSet).toHaveBeenCalledWith(
      `file-result:${USER_ID}:document-file-preview:${PATH}`,
      PREVIEW,
      { ex: 86_400 },
    );
    expect(mocks.user).toHaveBeenCalledWith(USER_ID);
    expect(mocks.publish).toHaveBeenCalledWith("fileActionCompleted", {
      path: PATH,
      type: "DOCUMENTATION",
    });
    expect(result).toEqual(PREVIEW);
  });

  it("does not publish until the documentation is cached", async () => {
    // breaks when: the Redis write is dropped and a subscriber can read a missing preview.
    mocks.redisSet.mockRejectedValue(new Error("redis down"));

    await expect(TASK.run(PAYLOAD)).rejects.toThrow("redis down");

    expect(mocks.publish).not.toHaveBeenCalled();
  });
});
