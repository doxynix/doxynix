import { beforeEach, describe, expect, it, vi } from "vitest";

import { REALTIME_CONFIG } from "@/shared/config/realtime";

const mocks = vi.hoisted(() => ({ publish: vi.fn() }));

vi.mock("@/server/core/realtime", () => ({
  realtimeService: {
    user: (userId: string) => ({
      publish: (event: string, data: unknown) => mocks.publish(userId, event, data),
    }),
  },
}));

import { prisma } from "@/server/core/db";
import { redisClient } from "@/server/core/redis";
import { REDIS_CONFIG } from "@/server/utils/redis";

import { stagingService } from "../../server/modules/analysis/services/staging.service";
import { cleanupDatabase, createTestUser } from "../helpers";

let nextGithubId = 91_000;

async function createRepoFixture(userId: string, workspaceId: string, name: string) {
  return prisma.repo.create({
    data: {
      createdByUserId: userId,
      githubId: nextGithubId++,
      name,
      owner: "stager",
      url: `https://github.com/stager/${name}`,
      workspaceId,
    },
  });
}

function createFix(repoId: string, title: string) {
  return prisma.generatedFix.create({
    data: { branch: `fix/${title.toLowerCase()}`, repoId, title },
  });
}

const FIXED_FILES = [
  { filePath: "src/a.ts", newContent: "export const a = 'new';\n" },
  { filePath: "src/b.ts", newContent: "export const b = 'new';\n" },
];

const STAGED_FIXED_FILES = FIXED_FILES.map((file) => ({
  content: file.newContent,
  filePath: file.filePath,
}));

const STAGED_EVENT = REALTIME_CONFIG.events.user.stagingUpdated;

type StagedFile = { content: string; filePath: string };

// HGETALL order is unspecified, so compare staged sets by path rather than by insertion order.
function sorted(files: readonly StagedFile[]): StagedFile[] {
  return [...files].sort((left, right) => left.filePath.localeCompare(right.filePath));
}

// Redis outlives `cleanupDatabase()`, but every test mints fresh user and repo ids, so keys from one
// case can never be reached by another.
describe("stagingService stageFile", () => {
  beforeEach(async () => {
    mocks.publish.mockClear();
    await cleanupDatabase();
  });

  it("stores a staged file and reads it back", async () => {
    const { user, workspace, db } = await createTestUser("StageOne");
    const repo = await createRepoFixture(user.id, workspace.id, "stage-one");

    await expect(
      stagingService.stageFile(
        db,
        workspace.id,
        user.id,
        repo.id,
        "src/a.ts",
        "export const a = 1;\n",
      ),
    ).resolves.toEqual({ stagedCount: 1, success: true });

    await expect(
      stagingService.getStagedFiles(db, workspace.id, user.id, repo.id),
    ).resolves.toEqual([{ content: "export const a = 1;\n", filePath: "src/a.ts" }]);

    // getStagedFiles is a read; only the mutation before it publishes.
    expect(mocks.publish).toHaveBeenCalledTimes(1);
    expect(mocks.publish).toHaveBeenCalledWith(user.id, STAGED_EVENT, {});
  });

  it("keeps the first file when a second one is staged", async () => {
    const { user, workspace, db } = await createTestUser("StageTwo");
    const repo = await createRepoFixture(user.id, workspace.id, "stage-two");

    await stagingService.stageFile(db, workspace.id, user.id, repo.id, "src/a.ts", "a");
    await expect(
      stagingService.stageFile(db, workspace.id, user.id, repo.id, "src/b.ts", "b"),
    ).resolves.toEqual({
      stagedCount: 2,
      success: true,
    });

    expect(sorted(await stagingService.getStagedFiles(db, workspace.id, user.id, repo.id))).toEqual(
      sorted([
        { content: "a", filePath: "src/a.ts" },
        { content: "b", filePath: "src/b.ts" },
      ]),
    );

    expect(mocks.publish).toHaveBeenCalledTimes(2);
  });

  it("unstages only the requested path", async () => {
    const { user, workspace, db } = await createTestUser("StageUnstage");
    const repo = await createRepoFixture(user.id, workspace.id, "stage-unstage");

    await stagingService.stageFile(db, workspace.id, user.id, repo.id, "src/a.ts", "a");
    await stagingService.stageFile(db, workspace.id, user.id, repo.id, "src/b.ts", "b");

    await expect(
      stagingService.unstageFile(db, workspace.id, user.id, repo.id, "src/a.ts"),
    ).resolves.toEqual({
      stagedCount: 1,
      success: true,
    });

    await expect(
      stagingService.getStagedFiles(db, workspace.id, user.id, repo.id),
    ).resolves.toEqual([{ content: "b", filePath: "src/b.ts" }]);

    expect(mocks.publish).toHaveBeenCalledTimes(3);
    expect(mocks.publish).toHaveBeenCalledWith(user.id, STAGED_EVENT, {});
  });

  it("clears every staged file", async () => {
    const { user, workspace, db } = await createTestUser("StageClear");
    const repo = await createRepoFixture(user.id, workspace.id, "stage-clear");

    await stagingService.stageFile(db, workspace.id, user.id, repo.id, "src/a.ts", "a");
    await stagingService.stageFile(db, workspace.id, user.id, repo.id, "src/b.ts", "b");

    await expect(stagingService.clearStaging(db, workspace.id, user.id, repo.id)).resolves.toEqual({
      success: true,
    });

    await expect(
      stagingService.getStagedFiles(db, workspace.id, user.id, repo.id),
    ).resolves.toEqual([]);
    // Clearing deletes the key rather than emptying the hash.
    await expect(redisClient.ttl(REDIS_CONFIG.keys.prStaging(user.id, repo.id))).resolves.toBe(-2);

    expect(mocks.publish).toHaveBeenCalledTimes(3);
  });

  it("rejects a repo that belongs to another workspace before touching the cache", async () => {
    // breaks when: assertRepoAccess leaves the staging entry points, and a foreign repo id reaches
    // the caller's own staging hash.
    const owner = await createTestUser("StageOwner");
    const outsider = await createTestUser("StageAlien");
    const repo = await createRepoFixture(outsider.user.id, outsider.workspace.id, "stage-alien");

    await expect(
      stagingService.stageFile(
        owner.db,
        owner.workspace.id,
        owner.user.id,
        repo.id,
        "src/a.ts",
        "a",
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      stagingService.getStagedFiles(owner.db, owner.workspace.id, owner.user.id, repo.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // The denied calls target the owner's own hash for the foreign repo id, so that key must not
    // remain behind. The in-memory Redis stub has no EXISTS, so TTL -2 (key absent) is the check.
    await expect(
      redisClient.ttl(REDIS_CONFIG.keys.prStaging(owner.user.id, repo.id)),
    ).resolves.toBe(-2);
    expect(mocks.publish).not.toHaveBeenCalled();
  });
});

describe("stagingService stageGeneratedFix", () => {
  beforeEach(async () => {
    mocks.publish.mockClear();
    await cleanupDatabase();
  });

  it("stages every fixed file from the cached result with a ttl", async () => {
    const { user, workspace, db } = await createTestUser("StageFix");
    const repo = await createRepoFixture(user.id, workspace.id, "stage-fix");
    const fix = await createFix(repo.id, "Cached");
    await redisClient.set(REDIS_CONFIG.keys.fixResult(fix.id), { fixedFiles: FIXED_FILES });

    // The raw client keeps the service's own workspace predicate the only thing scoping the query;
    // a ZenStack-enhanced client would inject the same filter and mask a missing one.
    await expect(
      stagingService.stageGeneratedFix(
        prisma,
        redisClient,
        user.id,
        { fixId: fix.id, repoId: repo.id },
        workspace.id,
      ),
    ).resolves.toEqual({ stagedCount: 2, stagedFilesAdded: 2, success: true });

    expect(sorted(await stagingService.getStagedFiles(db, workspace.id, user.id, repo.id))).toEqual(
      sorted(STAGED_FIXED_FILES),
    );

    const ttl = await redisClient.ttl(REDIS_CONFIG.keys.prStaging(user.id, repo.id));
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(REDIS_CONFIG.ttl.prStaging);

    expect(mocks.publish).toHaveBeenCalledTimes(1);
    expect(mocks.publish).toHaveBeenCalledWith(user.id, STAGED_EVENT, {});
  });

  it("rejects an unknown fix id without writing anything", async () => {
    const { user, workspace, db } = await createTestUser("StageMissing");
    const repo = await createRepoFixture(user.id, workspace.id, "stage-missing");

    await expect(
      stagingService.stageGeneratedFix(
        prisma,
        redisClient,
        user.id,
        { fixId: "00000000-0000-0000-0000-000000000000", repoId: repo.id },
        workspace.id,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      stagingService.getStagedFiles(db, workspace.id, user.id, repo.id),
    ).resolves.toEqual([]);
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("rejects a fix that belongs to another repository in the same workspace", async () => {
    const { user, workspace, db } = await createTestUser("StageMismatch");
    const target = await createRepoFixture(user.id, workspace.id, "stage-target");
    const other = await createRepoFixture(user.id, workspace.id, "stage-other");
    const fix = await createFix(other.id, "Mismatch");
    await redisClient.set(REDIS_CONFIG.keys.fixResult(fix.id), { fixedFiles: FIXED_FILES });

    await expect(
      stagingService.stageGeneratedFix(
        prisma,
        redisClient,
        user.id,
        { fixId: fix.id, repoId: target.id },
        workspace.id,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      stagingService.getStagedFiles(db, workspace.id, user.id, target.id),
    ).resolves.toEqual([]);
    await expect(
      stagingService.getStagedFiles(db, workspace.id, user.id, other.id),
    ).resolves.toEqual([]);
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("rejects a fix from another workspace as not found", async () => {
    const owner = await createTestUser("StageScoped");
    const outsider = await createTestUser("StageOutsider");
    const repo = await createRepoFixture(owner.user.id, owner.workspace.id, "stage-scoped");
    const foreignRepo = await createRepoFixture(
      outsider.user.id,
      outsider.workspace.id,
      "stage-foreign",
    );
    const fix = await createFix(foreignRepo.id, "Foreign");
    await redisClient.set(REDIS_CONFIG.keys.fixResult(fix.id), { fixedFiles: FIXED_FILES });

    // The row exists and its result is cached, so only the workspace predicate can produce the 404.
    await expect(
      prisma.generatedFix.findUniqueOrThrow({ where: { id: fix.id } }),
    ).resolves.toBeDefined();

    await expect(
      stagingService.stageGeneratedFix(
        prisma,
        redisClient,
        owner.user.id,
        { fixId: fix.id, repoId: repo.id },
        owner.workspace.id,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      stagingService.getStagedFiles(owner.db, owner.workspace.id, owner.user.id, repo.id),
    ).resolves.toEqual([]);
    await expect(
      stagingService.getStagedFiles(
        outsider.db,
        outsider.workspace.id,
        outsider.user.id,
        foreignRepo.id,
      ),
    ).resolves.toEqual([]);
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("rejects when the cached result is missing", async () => {
    const { user, workspace, db } = await createTestUser("StageNoCache");
    const repo = await createRepoFixture(user.id, workspace.id, "stage-no-cache");
    const fix = await createFix(repo.id, "NoCache");

    await expect(
      stagingService.stageGeneratedFix(
        prisma,
        redisClient,
        user.id,
        { fixId: fix.id, repoId: repo.id },
        workspace.id,
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      stagingService.getStagedFiles(db, workspace.id, user.id, repo.id),
    ).resolves.toEqual([]);
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("rejects when the cached result is malformed", async () => {
    const { user, workspace, db } = await createTestUser("StageBadCache");
    const repo = await createRepoFixture(user.id, workspace.id, "stage-bad-cache");
    const fix = await createFix(repo.id, "BadCache");
    await redisClient.set(REDIS_CONFIG.keys.fixResult(fix.id), { fixedFiles: [] });

    await expect(
      stagingService.stageGeneratedFix(
        prisma,
        redisClient,
        user.id,
        { fixId: fix.id, repoId: repo.id },
        workspace.id,
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await expect(
      stagingService.getStagedFiles(db, workspace.id, user.id, repo.id),
    ).resolves.toEqual([]);
    expect(mocks.publish).not.toHaveBeenCalled();
  });
});
