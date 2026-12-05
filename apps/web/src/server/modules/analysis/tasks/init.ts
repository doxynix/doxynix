import { type FixStatus, PRAnalysisStatus, Status } from "@doxynix/shared";
import { locals, tasks } from "@trigger.dev/sdk";

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import { appLogger } from "@/server/core/app-logger";
import { prisma } from "@/server/core/db";
import { trackServerEvent } from "@/server/core/posthog-events";
import { realtimeService } from "@/server/core/realtime";

const PrismaLocal = locals.create<typeof prisma>("prisma");

export function getTaskPrisma() {
  return locals.getOrThrow(PrismaLocal);
}

// Prevents "[object Object]" from reaching logs and the DB.
function formatTaskError(error: unknown, defaultMessage: string): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }
  if (error != null && typeof error === "object" && "message" in error) {
    return String(error.message);
  }
  return defaultMessage;
}

// One worker hosts several runs and they share this pool, so a finished run must not release it.
tasks.middleware("prisma-connection-manager", async ({ ctx, next }) => {
  locals.set(PrismaLocal, prisma);
  appLogger.debug({
    msg: "[Prisma Middleware] Exposing the shared PostgreSQL pool to the run...",
    runId: ctx.run.id,
  });

  await next();
});

// The pool is shared by every run in the worker, so a pause must not release the connections of the
// runs that are still executing; `onResume` reconnects only what was actually dropped.
tasks.onWait("prisma-connection-manager", async ({ ctx }) => {
  appLogger.debug({
    msg: "[Prisma Middleware] Task paused. Keeping the shared database pool open (onWait)...",
    runId: ctx.run.id,
  });
});

tasks.onResume("prisma-connection-manager", async ({ ctx }) => {
  appLogger.debug({
    msg: "[Prisma Middleware] Task resumed. Reconnecting to database (onResume)...",
    runId: ctx.run.id,
  });
  await prisma.$connect();
});

tasks.onStartAttempt(({ ctx }) => {
  appLogger.info({
    attempt: ctx.attempt.number,
    msg: `[Trigger.dev] Starting execution of task ${ctx.task.id} (Attempt #${ctx.attempt.number})`,
    runId: ctx.run.id,
    task: ctx.task.id,
  });
});

type PlatformFailureTrigger = "manual_cancel" | "platform_failure" | "task_timeout";

function failureRefs(payload: unknown): { analysisId?: string; fixId?: string } {
  const value = payload as Record<string, unknown> | null;
  const analysisId = value?.analysisId ?? value?.prAnalysisId;
  const fixId = value?.fixId;

  return {
    analysisId: analysisId == null ? undefined : String(analysisId),
    fixId: fixId == null ? undefined : String(fixId),
  };
}

async function emitPlatformFailure(input: {
  analysisId?: string;
  distinctId?: string;
  fixId?: string;
  stage: string;
  trigger: PlatformFailureTrigger;
}) {
  trackServerEvent(
    "repo_analysis_failed",
    {
      analysis_id: input.analysisId ?? null,
      // Platform timeouts have no reliable start time here; a null is filterable, a 0 would skew averages.
      duration_ms: null,
      fix_id: input.fixId ?? null,
      source: "platform",
      stage: input.stage,
      trigger: input.trigger,
    },
    input.distinctId,
  );
}

// Returns false when another lifecycle hook already recorded this failure: `onFailure` and `onCancel`
// fire before `onComplete`, so the status transition doubles as the idempotency guard.
type CleanupResult = { distinctId?: string; handled: boolean };

async function cleanupFailsafeDatabaseState(
  taskName: string,
  payload: unknown,
  errorMsg: string,
): Promise<CleanupResult> {
  const safePayload = payload as null | Record<string, unknown>;

  try {
    let db = prisma;
    try {
      db = getTaskPrisma();
    } catch {
      appLogger.debug({
        msg: "[Failsafe Cleanup] Locals out of scope, falling back to global Prisma singleton",
      });
    }

    if (taskName === "analyze-repo" && safePayload?.analysisId != null) {
      const analysisId = String(safePayload.analysisId);

      const transition = await db.analysis.updateMany({
        data: { error: errorMsg, status: Status.FAILED },
        where: { id: analysisId, status: { not: Status.FAILED } },
      });

      if (transition.count === 0) {
        return { handled: false };
      }

      const analysis = await db.analysis.findUnique({
        select: { repo: { select: { createdByUserId: true } } },
        where: { id: analysisId },
      });

      if (analysis == null) {
        return { handled: true };
      }

      await realtimeService
        .user(analysis.repo.createdByUserId)
        .publish(REALTIME_CONFIG.events.user.analysisProgress, {
          analysisId,
          message: `Task aborted on platform: ${errorMsg.slice(0, 80)}...`,
          progress: 100,
          status: "FAILED",
        });

      return { distinctId: analysis.repo.createdByUserId, handled: true };
    }

    if (taskName === "analyze-pr" && safePayload?.prAnalysisId != null) {
      const transition = await db.pullRequestAnalysis.updateMany({
        data: { error: errorMsg, status: PRAnalysisStatus.FAILED },
        where: { id: String(safePayload.prAnalysisId), status: { not: PRAnalysisStatus.FAILED } },
      });

      if (transition.count === 0) {
        return { handled: false };
      }

      const prAnalysis = await db.pullRequestAnalysis.findUnique({
        select: { repo: { select: { createdByUserId: true } } },
        where: { id: String(safePayload.prAnalysisId) },
      });

      return { distinctId: prAnalysis?.repo.createdByUserId, handled: true };
    }

    if (taskName === "generate-fix" && safePayload?.fixId != null) {
      const fixId = String(safePayload.fixId);
      const transition = await db.generatedFix.updateMany({
        data: { status: "FAILED" as FixStatus },
        where: { id: fixId, status: { not: "FAILED" as FixStatus } },
      });

      if (transition.count === 0) {
        return { handled: false };
      }

      const fix = await db.generatedFix.findUnique({
        select: { repo: { select: { createdByUserId: true } } },
        where: { id: fixId },
      });

      appLogger.info({
        fixId,
        msg: "[Failsafe Cleanup] Reset cancelled/failed AI Fix status to FAILED",
      });

      return { distinctId: fix?.repo.createdByUserId, handled: true };
    }

    return { handled: true };
  } catch (dbError) {
    appLogger.error({
      dbError: dbError instanceof Error ? dbError.message : String(dbError),
      msg: `[Failsafe Cleanup Failed] Could not reset database status for task ${taskName}`,
    });

    // The DB write is what failed, not the run: the platform event must still be recorded.
    return { handled: true };
  }
}

tasks.onComplete(async ({ ctx, payload, result }) => {
  if (result.ok) {
    return;
  }

  const errorMsg = formatTaskError(
    result.error,
    "Uncaught execution failure / Timeout on Trigger.dev",
  );

  const cleanup = await cleanupFailsafeDatabaseState(ctx.task.id, payload, errorMsg);

  if (!cleanup.handled) {
    return;
  }

  await emitPlatformFailure({
    ...failureRefs(payload),
    distinctId: cleanup.distinctId,
    stage: String(ctx.task.id),
    trigger: "task_timeout",
  });
});

tasks.onCancel(async ({ ctx, payload }) => {
  const cancelReason = "Task execution manually cancelled on Trigger.dev Dashboard.";

  const cleanup = await cleanupFailsafeDatabaseState(ctx.task.id, payload, cancelReason);

  if (!cleanup.handled) {
    return;
  }

  await emitPlatformFailure({
    ...failureRefs(payload),
    distinctId: cleanup.distinctId,
    stage: String(ctx.task.id),
    trigger: "manual_cancel",
  });
});

tasks.onFailure(async ({ ctx, error, payload }) => {
  const errorMsg = formatTaskError(error, "Something unexpected happened");

  const cleanup = await cleanupFailsafeDatabaseState(ctx.task.id, payload, errorMsg);

  if (!cleanup.handled) {
    return;
  }

  await emitPlatformFailure({
    ...failureRefs(payload),
    distinctId: cleanup.distinctId,
    stage: String(ctx.task.id),
    trigger: "platform_failure",
  });
});
