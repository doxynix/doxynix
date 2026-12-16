import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

const mocks = vi.hoisted(() => ({
  assertRepoAccess: vi.fn(),
  buildContext: vi.fn(),
  buildSyncMeta: vi.fn(() => ({ meta: true })),
  cache: vi.fn((fn: () => unknown) => fn),
  fileActionsGet: vi.fn(),
  getDiagnostics: vi.fn(() => ({ d: 1 })),
  getLatestRef: vi.fn(),
  getMeta: vi.fn(() => ({ m: 1 })),
  markdownToHtml: vi.fn(async () => "<p>doc</p>"),
  trigger: vi.fn(),
}));

vi.mock("next/cache", () => ({ unstable_cache: mocks.cache }));
vi.mock("@trigger.dev/sdk", () => ({ tasks: { trigger: mocks.trigger } }));
vi.mock("@/server/core/redis", () => ({
  redisService: { fileActions: { get: mocks.fileActionsGet } },
}));
vi.mock("@/server/modules/analysis/services/markdown-to-html", () => ({
  markdownToHtml: mocks.markdownToHtml,
}));
vi.mock("../analysis.context", () => ({
  analysisContext: {
    build: mocks.buildContext,
    getDiagnostics: mocks.getDiagnostics,
    getMeta: mocks.getMeta,
  },
}));
vi.mock("../analysis.repository", () => ({
  analysisRepo: { getLatestRef: mocks.getLatestRef },
}));
vi.mock("../logic/repo-file-action-state", () => ({
  buildSyncFileActionMeta: mocks.buildSyncMeta,
}));
vi.mock("./analysis-lifecycle.service", () => ({
  analysisLifecycleService: { assertRepoAccess: mocks.assertRepoAccess },
}));

import { FileActionResult, fileActionsService } from "./file-actions.service";

const USER_ID = "0195f000-0000-7000-8000-000000000001";
const REPO_ID = "0195f000-0000-7000-8000-000000000002";
const ANALYSIS_ID = "0195f000-0000-7000-8000-000000000003";

const NODE_CONTEXT = { nodeId: "src/app.ts" };
const ANALYSIS_REF = { id: ANALYSIS_ID, version: "v1" };
const INPUT = {
  analysisId: ANALYSIS_ID,
  branch: "main",
  commitSha: "abc123",
  content: "const a = 1;",
  language: "typescript",
  nodeId: "src/app.ts",
  path: "src/app.ts",
  repoId: REPO_ID,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.buildSyncMeta.mockReturnValue({ meta: true });
  mocks.getDiagnostics.mockReturnValue({ d: 1 });
  mocks.getMeta.mockReturnValue({ m: 1 });
  mocks.markdownToHtml.mockResolvedValue("<p>doc</p>");
  mocks.trigger.mockResolvedValue({ id: "job-1" });
});

describe("fileActionsService runtime context", () => {
  it("reads the node context and the latest ref in parallel", async () => {
    mocks.buildContext.mockResolvedValue(NODE_CONTEXT);
    mocks.getLatestRef.mockResolvedValue(ANALYSIS_REF);

    await expect(
      fileActionsService.buildFileActionRuntimeContext(
        {} as DbClient,
        { nodeId: "src/app.ts", repoId: REPO_ID },
        "workspace-1",
      ),
    ).resolves.toStrictEqual({ analysisRef: ANALYSIS_REF, nodeContext: NODE_CONTEXT });

    expect(mocks.buildContext).toHaveBeenCalledWith({}, REPO_ID, "workspace-1", "src/app.ts");
    expect(mocks.getLatestRef).toHaveBeenCalledWith({}, REPO_ID, "workspace-1");
  });

  it("builds the sync metadata from the ref, the content ref, and the diagnostics", () => {
    fileActionsService.buildSyncFileMeta(INPUT, NODE_CONTEXT as never, ANALYSIS_REF as never);

    expect(mocks.buildSyncMeta).toHaveBeenCalledWith({
      analysisRef: ANALYSIS_REF,
      contentRef: { analysisId: ANALYSIS_ID, commitSha: "abc123" },
      contextDiagnostics: { d: 1 },
      contextMeta: { m: 1 },
    });
  });
});

describe("fileActionsService.getFileActionResult", () => {
  it("returns null without rendering when nothing is cached", async () => {
    mocks.fileActionsGet.mockResolvedValue(null);

    await expect(
      fileActionsService.getFileActionResult({} as never, USER_ID, {
        action: "quick-file-audit",
        path: "src/app.ts",
      }),
    ).resolves.toBeNull();

    expect(mocks.fileActionsGet).toHaveBeenCalledWith(USER_ID, "src/app.ts", "quick-file-audit");
    expect(mocks.markdownToHtml).not.toHaveBeenCalled();
  });

  it("renders the cached content and keys the cache by user, action and path", async () => {
    const data = { content: "# audit", title: "Audit" };
    mocks.fileActionsGet.mockResolvedValue(data);

    await expect(
      fileActionsService.getFileActionResult({} as never, USER_ID, {
        action: "quick-file-audit",
        path: "src/app.ts",
      }),
    ).resolves.toStrictEqual({ ...data, html: "<p>doc</p>" });

    expect(mocks.cache).toHaveBeenCalledWith(
      expect.any(Function),
      [`file-res-html-${USER_ID}-quick-file-audit-src/app.ts`],
      { revalidate: false, tags: ["file-audit", `file-audit-${USER_ID}`] },
    );
    expect(mocks.markdownToHtml).toHaveBeenCalledWith({ content: "# audit" });
  });
});

describe("fileActionsService.runFileAction", () => {
  it("checks repo access, builds the context and enqueues the task", async () => {
    mocks.buildContext.mockResolvedValue(NODE_CONTEXT);
    mocks.getLatestRef.mockResolvedValue(ANALYSIS_REF);

    await expect(
      fileActionsService.runFileAction(
        {} as DbClient,
        USER_ID,
        "analyze-single-file",
        INPUT,
        "ws-1",
      ),
    ).resolves.toStrictEqual({ jobId: "job-1" });

    expect(mocks.assertRepoAccess).toHaveBeenCalledWith({}, "ws-1", REPO_ID);
    expect(mocks.trigger).toHaveBeenCalledWith(
      "analyze-single-file",
      {
        content: "const a = 1;",
        language: "typescript",
        nodeContext: NODE_CONTEXT,
        path: "src/app.ts",
        repoId: REPO_ID,
        syncMeta: { meta: true },
        userId: USER_ID,
        workspaceId: "ws-1",
      },
      { ttl: "10m" },
    );
  });

  it("skips low-signal files before triggering the queue", async () => {
    const result = await fileActionsService.runFileAction(
      {} as DbClient,
      USER_ID,
      "analyze-single-file",
      { ...INPUT, content: "lockfileVersion: 9", path: "pnpm-lock.yaml" },
      "ws-1",
    );

    expect(result).toEqual(expect.objectContaining({ jobId: null, skipped: true }));
    expect(result).toHaveProperty("reason", expect.any(String));
    expect(mocks.assertRepoAccess).toHaveBeenCalledWith({}, "ws-1", REPO_ID);
    expect(mocks.trigger).not.toHaveBeenCalled();
    expect(mocks.buildContext).not.toHaveBeenCalled();
  });

  it("omits the node context when the builder returns none", async () => {
    mocks.buildContext.mockResolvedValue(null);
    mocks.getLatestRef.mockResolvedValue(null);

    await fileActionsService.runFileAction(
      {} as DbClient,
      USER_ID,
      "document-single-file",
      { ...INPUT, analysisId: undefined, commitSha: undefined, nodeId: undefined },
      "ws-1",
    );

    expect(mocks.trigger.mock.calls[0]?.[1]).toMatchObject({ nodeContext: undefined });
    expect(mocks.buildSyncMeta).toHaveBeenCalledWith({
      analysisRef: null,
      contentRef: { analysisId: undefined, commitSha: undefined },
      contextDiagnostics: { d: 1 },
      contextMeta: { m: 1 },
    });
  });

  it("stops before enqueueing when the repo is out of scope", async () => {
    mocks.assertRepoAccess.mockRejectedValueOnce(new Error("denied"));

    await expect(
      fileActionsService.runFileAction(
        {} as DbClient,
        USER_ID,
        "quick-file-audit" as never,
        INPUT,
        "ws-1",
      ),
    ).rejects.toThrow("denied");

    expect(mocks.trigger).not.toHaveBeenCalled();
  });
});

describe("fileActionsService task wrappers", () => {
  it("routes documentFile to the documentation task", async () => {
    const spy = vi.spyOn(fileActionsService, "runFileAction").mockResolvedValue({ jobId: "job-1" });

    await fileActionsService.documentFile({} as DbClient, USER_ID, INPUT, "ws-1");

    expect(spy).toHaveBeenCalledWith({}, USER_ID, "document-single-file", INPUT, "ws-1");
    spy.mockRestore();
  });

  it("routes quickFileAudit to the audit task", async () => {
    const spy = vi.spyOn(fileActionsService, "runFileAction").mockResolvedValue({ jobId: "job-1" });

    await fileActionsService.quickFileAudit({} as DbClient, USER_ID, INPUT, "ws-1");

    expect(spy).toHaveBeenCalledWith({}, USER_ID, "analyze-single-file", INPUT, "ws-1");
    spy.mockRestore();
  });
});

describe("FileActionResult schema", () => {
  it("accepts exactly the two actions the router can read back", () => {
    expect(FileActionResult.safeParse("quick-file-audit").success).toBe(true);
    expect(FileActionResult.safeParse("document-file-preview").success).toBe(true);
    expect(FileActionResult.safeParse("other").success).toBe(false);
  });
});
