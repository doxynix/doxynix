import { MessageCode } from "@doxynix/shared";
import type { Redis } from "@upstash/redis";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  addFiles: vi.fn(),
  assertRepoAccess: vi.fn(),
  clear: vi.fn(),
  expire: vi.fn(),
  get: vi.fn(),
  getAll: vi.fn(),
  hlen: vi.fn(),
  hset: vi.fn(),
  publish: vi.fn(),
  removeFile: vi.fn(),
}));

vi.mock("@/server/core/redis", () => ({
  redisService: {
    staging: {
      addFiles: mocks.addFiles,
      clear: mocks.clear,
      getAll: mocks.getAll,
      removeFile: mocks.removeFile,
    },
  },
}));

vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: () => ({ publish: mocks.publish }) },
}));

vi.mock("./analysis-lifecycle.service", () => ({
  analysisLifecycleService: { assertRepoAccess: mocks.assertRepoAccess },
}));

import type { DbClient } from "@/server/core/db";

import { stagingService } from "./staging.service";

const USER_ID = "user-1";
const REPO_ID = "018f0000-0000-7000-8000-0000000000cc";
const OTHER_REPO_ID = "018f0000-0000-7000-8000-0000000000cd";
const FIX_ID = "018f0000-0000-7000-8000-0000000000bb";
const WORKSPACE_ID = "018f0000-0000-7000-8000-0000000000ee";
const STAGING_KEY = `pr-stage:${USER_ID}:${REPO_ID}`;
const STAGING_EVENT = "staging-updated";
const DB = {} as DbClient;

const FIXED_FILES = [
  { filePath: "src/a.ts", newContent: "export const a = 1;" },
  { filePath: "src/b.ts", newContent: "export const b = 2;" },
];

function fakeRedis(): Redis {
  return {
    expire: mocks.expire,
    get: mocks.get,
    hlen: mocks.hlen,
    hset: mocks.hset,
  } as unknown as Redis;
}

function fakeDb(fix: unknown) {
  const findFirst = vi.fn().mockResolvedValue(fix);
  const db = { generatedFix: { findFirst } } as unknown as DbClient;

  return { db, findFirst };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.assertRepoAccess.mockResolvedValue({});
  mocks.publish.mockResolvedValue(undefined);
});

describe("stagingService cache delegation", () => {
  it("returns the staged files read from the user's repo hash", async () => {
    const staged = [{ content: "x", filePath: "src/a.ts" }];
    mocks.getAll.mockResolvedValue(staged);

    await expect(stagingService.getStagedFiles(DB, WORKSPACE_ID, USER_ID, REPO_ID)).resolves.toBe(
      staged,
    );

    expect(mocks.assertRepoAccess).toHaveBeenCalledWith(DB, WORKSPACE_ID, REPO_ID);
    expect(mocks.getAll).toHaveBeenCalledWith(USER_ID, REPO_ID);
  });

  it("reads the staging area without announcing a change", async () => {
    // breaks when: a read starts publishing the stagingUpdated event.
    mocks.getAll.mockResolvedValue([]);

    await stagingService.getStagedFiles(DB, WORKSPACE_ID, USER_ID, REPO_ID);

    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("clears the hash and returns success", async () => {
    mocks.clear.mockResolvedValue(undefined);

    await expect(
      stagingService.clearStaging(DB, WORKSPACE_ID, USER_ID, REPO_ID),
    ).resolves.toStrictEqual({
      success: true,
    });

    expect(mocks.assertRepoAccess).toHaveBeenCalledWith(DB, WORKSPACE_ID, REPO_ID);
    expect(mocks.clear).toHaveBeenCalledWith(USER_ID, REPO_ID);
  });

  it("adds one path/content entry and reports the resulting hash size", async () => {
    // breaks when: the single-file map or the stagedCount returned from addFiles changes.
    mocks.addFiles.mockResolvedValue(4);

    await expect(
      stagingService.stageFile(
        DB,
        WORKSPACE_ID,
        USER_ID,
        REPO_ID,
        "src/a.ts",
        "export const a = 1;",
      ),
    ).resolves.toStrictEqual({ stagedCount: 4, success: true });

    expect(mocks.assertRepoAccess).toHaveBeenCalledWith(DB, WORKSPACE_ID, REPO_ID);
    expect(mocks.addFiles).toHaveBeenCalledWith(USER_ID, REPO_ID, {
      "src/a.ts": "export const a = 1;",
    });
  });

  it("removes one path and reports the resulting hash size", async () => {
    mocks.removeFile.mockResolvedValue(2);

    await expect(
      stagingService.unstageFile(DB, WORKSPACE_ID, USER_ID, REPO_ID, "src/a.ts"),
    ).resolves.toStrictEqual({
      stagedCount: 2,
      success: true,
    });

    expect(mocks.assertRepoAccess).toHaveBeenCalledWith(DB, WORKSPACE_ID, REPO_ID);
    expect(mocks.removeFile).toHaveBeenCalledWith(USER_ID, REPO_ID, "src/a.ts");
  });

  it.each([
    [
      "stageFile",
      () => stagingService.stageFile(DB, WORKSPACE_ID, USER_ID, REPO_ID, "src/a.ts", "x"),
    ],
    [
      "unstageFile",
      () => stagingService.unstageFile(DB, WORKSPACE_ID, USER_ID, REPO_ID, "src/a.ts"),
    ],
    ["clearStaging", () => stagingService.clearStaging(DB, WORKSPACE_ID, USER_ID, REPO_ID)],
  ])("publishes stagingUpdated exactly once for %s", async (_name, run) => {
    // breaks when: a mutating method stops announcing the change, or announces it twice.
    mocks.addFiles.mockResolvedValue(1);
    mocks.removeFile.mockResolvedValue(0);
    mocks.clear.mockResolvedValue(undefined);

    await run();

    expect(mocks.publish).toHaveBeenCalledTimes(1);
    expect(mocks.publish).toHaveBeenCalledWith(STAGING_EVENT, {});
  });

  it.each([
    [
      "stageFile",
      () => stagingService.stageFile(DB, WORKSPACE_ID, USER_ID, REPO_ID, "src/a.ts", "x"),
    ],
    [
      "unstageFile",
      () => stagingService.unstageFile(DB, WORKSPACE_ID, USER_ID, REPO_ID, "src/a.ts"),
    ],
    ["clearStaging", () => stagingService.clearStaging(DB, WORKSPACE_ID, USER_ID, REPO_ID)],
    ["getStagedFiles", () => stagingService.getStagedFiles(DB, WORKSPACE_ID, USER_ID, REPO_ID)],
  ])("rejects a repo outside the workspace for %s", async (_name, run) => {
    // breaks when: the assertRepoAccess gate leaves any staging entry point, letting another
    // workspace's repo id reach the cache.
    mocks.assertRepoAccess.mockRejectedValueOnce(
      new Error("Repository not found or access denied"),
    );

    await expect(run()).rejects.toThrow("Repository not found or access denied");

    expect(mocks.addFiles).not.toHaveBeenCalled();
    expect(mocks.removeFile).not.toHaveBeenCalled();
    expect(mocks.clear).not.toHaveBeenCalled();
    expect(mocks.getAll).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });
});

describe("stagingService.stageGeneratedFix", () => {
  it("looks the fix up inside the workspace, selecting only the repo id", async () => {
    // breaks when: the workspace scope leaves the lookup, or the join starts loading the whole repo.
    const { db, findFirst } = fakeDb({ id: FIX_ID, repo: { id: REPO_ID } });
    mocks.get.mockResolvedValue({ fixedFiles: FIXED_FILES });
    mocks.hlen.mockResolvedValue(2);

    await stagingService.stageGeneratedFix(
      db,
      fakeRedis(),
      USER_ID,
      { fixId: FIX_ID, repoId: REPO_ID },
      WORKSPACE_ID,
    );

    expect(findFirst).toHaveBeenCalledWith({
      include: { repo: { select: { id: true } } },
      where: { id: FIX_ID, repo: { workspaceId: WORKSPACE_ID } },
    });
  });

  it("rejects a fix that does not exist in the workspace before touching the cache", async () => {
    // breaks when: the null guard is removed and staging reads a missing fix's cached result.
    const { db } = fakeDb(null);

    await expect(
      stagingService.stageGeneratedFix(
        db,
        fakeRedis(),
        USER_ID,
        { fixId: FIX_ID, repoId: REPO_ID },
        WORKSPACE_ID,
      ),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.FIX_NOT_FOUND,
      publicMessage: "Generated fix not found",
    });

    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.hset).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("rejects a fix generated for another repository before touching the cache", async () => {
    // breaks when: the repo-mismatch guard is dropped and one repo's fix can be staged into another.
    const { db } = fakeDb({ id: FIX_ID, repo: { id: OTHER_REPO_ID } });

    await expect(
      stagingService.stageGeneratedFix(
        db,
        fakeRedis(),
        USER_ID,
        { fixId: FIX_ID, repoId: REPO_ID },
        WORKSPACE_ID,
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      messageCode: MessageCode.FIX_REPO_MISMATCH,
      publicMessage: "Generated fix does not belong to the specified repository",
    });

    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.hset).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it.each([
    ["a missing cached result", null],
    ["a result without any fixed file", { fixedFiles: [] }],
    ["a result with an incomplete file", { fixedFiles: [{ filePath: "src/a.ts" }] }],
  ])("rejects %s as not ready", async (_name, cachedResult) => {
    // breaks when: the schema's min(1)/newContent requirements are loosened, staging half a fix.
    const { db } = fakeDb({ id: FIX_ID, repo: { id: REPO_ID } });
    mocks.get.mockResolvedValue(cachedResult);

    await expect(
      stagingService.stageGeneratedFix(
        db,
        fakeRedis(),
        USER_ID,
        { fixId: FIX_ID, repoId: REPO_ID },
        WORKSPACE_ID,
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      messageCode: MessageCode.FIX_NOT_READY,
      publicMessage: "Generated fix result is not ready for staging",
    });

    expect(mocks.get).toHaveBeenCalledWith(`fix-result:${FIX_ID}`);
    expect(mocks.hset).not.toHaveBeenCalled();
    expect(mocks.expire).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("writes every fixed file into the user's staging hash under the staging ttl", async () => {
    // breaks when: the fixedFiles -> filePath/newContent map inverts a field, or the ttl/key changes.
    const { db } = fakeDb({ id: FIX_ID, repo: { id: REPO_ID } });
    mocks.get.mockResolvedValue({ fixedFiles: FIXED_FILES });
    mocks.hlen.mockResolvedValue(5);

    const result = await stagingService.stageGeneratedFix(
      db,
      fakeRedis(),
      USER_ID,
      { fixId: FIX_ID, repoId: REPO_ID },
      WORKSPACE_ID,
    );

    expect(mocks.hset).toHaveBeenCalledWith(STAGING_KEY, {
      "src/a.ts": "export const a = 1;",
      "src/b.ts": "export const b = 2;",
    });
    expect(mocks.expire).toHaveBeenCalledWith(STAGING_KEY, 86_400);
    expect(mocks.hlen).toHaveBeenCalledWith(STAGING_KEY);
    expect(result).toStrictEqual({
      stagedCount: 5,
      stagedFilesAdded: 2,
      success: true,
    });
  });

  it("announces the staging update exactly once after a successful write", async () => {
    // breaks when: the publish is dropped from the mutating path or duplicated.
    const { db } = fakeDb({ id: FIX_ID, repo: { id: REPO_ID } });
    mocks.get.mockResolvedValue({ fixedFiles: FIXED_FILES });
    mocks.hlen.mockResolvedValue(2);

    await stagingService.stageGeneratedFix(
      db,
      fakeRedis(),
      USER_ID,
      { fixId: FIX_ID, repoId: REPO_ID },
      WORKSPACE_ID,
    );

    expect(mocks.publish).toHaveBeenCalledTimes(1);
    expect(mocks.publish).toHaveBeenCalledWith(STAGING_EVENT, {});
  });
});
