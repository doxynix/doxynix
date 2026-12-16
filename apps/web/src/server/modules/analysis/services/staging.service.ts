import { MessageCode } from "@doxynix/shared";
import type { Redis } from "@upstash/redis";
import * as z from "zod";

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import { AppError } from "@/server/core/api-error";
import type { DbClient } from "@/server/core/db";
import { realtimeService } from "@/server/core/realtime";
import { redisService } from "@/server/core/redis";
import { REDIS_CONFIG } from "@/server/utils/redis";

import { StagedFixedFileSchema } from "../analysis.schemas";
import { analysisLifecycleService } from "./analysis-lifecycle.service";

const StagedFixResultSchema = z.object({
  fixedFiles: z.array(StagedFixedFileSchema).min(1),
});

// Per-user staging area, backed by a single Redis hash `pr-stage:{userId}:{repoId}`.
export const stagingService = {
  async clearStaging(db: DbClient, workspaceId: string, userId: string, repoId: string) {
    await analysisLifecycleService.assertRepoAccess(db, workspaceId, repoId);
    await redisService.staging.clear(userId, repoId);

    void realtimeService.user(userId).publish(REALTIME_CONFIG.events.user.stagingUpdated, {});

    return { success: true };
  },

  async getStagedFiles(db: DbClient, workspaceId: string, userId: string, repoId: string) {
    await analysisLifecycleService.assertRepoAccess(db, workspaceId, repoId);

    return redisService.staging.getAll(userId, repoId);
  },

  async stageFile(
    db: DbClient,
    workspaceId: string,
    userId: string,
    repoId: string,
    filePath: string,
    content: string,
  ) {
    await analysisLifecycleService.assertRepoAccess(db, workspaceId, repoId);

    const stagedCount = await redisService.staging.addFiles(userId, repoId, {
      [filePath]: content,
    });

    void realtimeService.user(userId).publish(REALTIME_CONFIG.events.user.stagingUpdated, {});

    return { stagedCount, success: true };
  },

  async stageGeneratedFix(
    db: DbClient,
    redis: Redis,
    userId: string,
    input: { fixId: string; repoId: string },
    workspaceId: string,
  ) {
    const fix = await db.generatedFix.findFirst({
      include: {
        repo: {
          select: { id: true },
        },
      },
      where: { id: input.fixId, repo: { workspaceId } },
    });

    if (fix == null) {
      throw new AppError({
        code: "NOT_FOUND",
        messageCode: MessageCode.FIX_NOT_FOUND,
        publicMessage: "Generated fix not found",
      });
    }

    if (fix.repo.id !== input.repoId) {
      throw new AppError({
        code: "FORBIDDEN",
        messageCode: MessageCode.FIX_REPO_MISMATCH,
        publicMessage: "Generated fix does not belong to the specified repository",
      });
    }

    const cachedResult = await redis.get(REDIS_CONFIG.keys.fixResult(input.fixId));
    const parsed = StagedFixResultSchema.safeParse(cachedResult);

    if (!parsed.success) {
      throw new AppError({
        code: "BAD_REQUEST",
        messageCode: MessageCode.FIX_NOT_READY,
        publicMessage: "Generated fix result is not ready for staging",
      });
    }

    const cacheKey = REDIS_CONFIG.keys.prStaging(userId, input.repoId);
    const stagedEntries = Object.fromEntries(
      parsed.data.fixedFiles.map((file) => [file.filePath, file.newContent] as const),
    );

    await redis.hset(cacheKey, stagedEntries);
    await redis.expire(cacheKey, REDIS_CONFIG.ttl.prStaging);

    const stagedCount = await redis.hlen(cacheKey);

    void realtimeService.user(userId).publish(REALTIME_CONFIG.events.user.stagingUpdated, {});

    return {
      stagedCount,
      stagedFilesAdded: parsed.data.fixedFiles.length,
      success: true,
    };
  },

  async unstageFile(
    db: DbClient,
    workspaceId: string,
    userId: string,
    repoId: string,
    filePath: string,
  ) {
    await analysisLifecycleService.assertRepoAccess(db, workspaceId, repoId);

    const stagedCount = await redisService.staging.removeFile(userId, repoId, filePath);

    void realtimeService.user(userId).publish(REALTIME_CONFIG.events.user.stagingUpdated, {});

    return { stagedCount, success: true };
  },
};
