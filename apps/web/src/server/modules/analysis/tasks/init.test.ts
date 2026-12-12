import { beforeEach, describe, expect, it, vi } from "vitest";

type HookArgs = { ctx: { run: { id: string } }; next: () => Promise<void> };
type Hook = (args: HookArgs) => Promise<unknown>;

const mocks = vi.hoisted(() => {
  const handlers: Record<string, Hook> = {};
  const registrations: Record<string, unknown[][]> = {};
  const localKey = { name: "prisma" };
  const localValues = new Map<unknown, unknown>();
  const connect = vi.fn(async () => {});
  const disconnect = vi.fn(async () => {});
  const realtimePublish = vi.fn(async () => {});
  const realtimeUser = vi.fn(() => ({ publish: realtimePublish }));

  const capture =
    (name: string) =>
    (...args: unknown[]) => {
      registrations[name] = [...(registrations[name] ?? []), args];
      handlers[name] = args.at(-1) as Hook;
    };

  return {
    capture,
    handlers,
    localKey,
    localValues,
    prisma: {
      $connect: connect,
      $disconnect: disconnect,
      analysis: { findUnique: vi.fn(), updateMany: vi.fn() },
      generatedFix: { findUnique: vi.fn(), updateMany: vi.fn() },
      pullRequestAnalysis: { findUnique: vi.fn(), updateMany: vi.fn() },
    },
    realtimePublish,
    realtimeUser,
    registrations,
    setLocal: vi.fn((key: unknown, value: unknown) => {
      localValues.set(key, value);
    }),
  };
});

vi.mock("@/server/core/db", () => ({ prisma: mocks.prisma }));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/core/posthog-events", () => ({ trackServerEvent: vi.fn() }));

vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: mocks.realtimeUser },
}));

vi.mock("@trigger.dev/sdk", () => ({
  locals: {
    create: () => mocks.localKey,
    getOrThrow: (key: unknown) => {
      if (!mocks.localValues.has(key)) {
        throw new Error("Prisma local is not set");
      }
      return mocks.localValues.get(key);
    },
    set: mocks.setLocal,
  },
  tasks: {
    middleware: vi.fn(mocks.capture("middleware")),
    onCancel: vi.fn(mocks.capture("onCancel")),
    onComplete: vi.fn(mocks.capture("onComplete")),
    onFailure: vi.fn(mocks.capture("onFailure")),
    onResume: vi.fn(mocks.capture("onResume")),
    onStartAttempt: vi.fn(mocks.capture("onStartAttempt")),
    onWait: vi.fn(mocks.capture("onWait")),
  },
}));

import { appLogger } from "@/server/core/app-logger";
import { trackServerEvent } from "@/server/core/posthog-events";

import { getTaskPrisma } from "./init";

function hook(name: string): Hook {
  const handler = mocks.handlers[name];
  if (!handler) {
    throw new Error(`${name} hook was not registered`);
  }
  return handler;
}

const runCtx = () => ({ run: { id: "run_test" } });

const taskCtx = (taskId = "analyze-repo") => ({
  run: { id: "run_test" },
  task: { id: taskId },
});

const nextMock = () => vi.fn(async () => {});

beforeEach(() => {
  mocks.prisma.$connect.mockClear();
  mocks.prisma.$disconnect.mockClear();
  mocks.setLocal.mockClear();
});

describe("prisma connection manager middleware", () => {
  it("exposes the shared pool to the run", async () => {
    const next = nextMock();
    await hook("middleware")({ ctx: runCtx(), next });

    expect(next).toHaveBeenCalledOnce();
    expect(mocks.setLocal).toHaveBeenCalledWith(expect.anything(), mocks.prisma);
    expect(getTaskPrisma()).toBe(mocks.prisma);
  });

  it("leaves the pool open once the run finishes", async () => {
    await hook("middleware")({ ctx: runCtx(), next: nextMock() });

    expect(mocks.prisma.$connect).not.toHaveBeenCalled();
    expect(mocks.prisma.$disconnect).not.toHaveBeenCalled();
  });

  it("leaves the pool open when the run fails", async () => {
    const next = vi.fn(async () => {
      throw new Error("run failed");
    });

    await expect(hook("middleware")({ ctx: runCtx(), next })).rejects.toThrow("run failed");
    expect(mocks.prisma.$disconnect).not.toHaveBeenCalled();
  });

  it("keeps the pool open across consecutive runs in one worker", async () => {
    await hook("middleware")({ ctx: runCtx(), next: nextMock() });
    await hook("middleware")({ ctx: runCtx(), next: nextMock() });

    expect(mocks.prisma.$disconnect).not.toHaveBeenCalled();
  });

  // breaks when: a paused run disconnects the pool that the other runs in the worker are using,
  // or the pause stops being recorded as an intentional keep-open.
  it("keeps the shared pool open while the run waits", async () => {
    vi.mocked(appLogger).debug.mockClear();

    await hook("onWait")({ ctx: runCtx(), next: nextMock() });

    expect(mocks.prisma.$disconnect).not.toHaveBeenCalled();
    expect(mocks.prisma.$connect).not.toHaveBeenCalled();
    expect(vi.mocked(appLogger).debug).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: expect.stringContaining("Keeping the shared database pool open"),
        runId: "run_test",
      }),
    );
  });

  // breaks when: one hook loses the middleware id, silently detaching it from the shared pool.
  it("binds every pool hook to the same middleware id", () => {
    const ids = ["middleware", "onWait", "onResume"].map(
      (name) => mocks.registrations[name]?.[0]?.[0],
    );

    expect(ids).toEqual([
      "prisma-connection-manager",
      "prisma-connection-manager",
      "prisma-connection-manager",
    ]);
  });

  it("reacquires the connection when the run resumes", async () => {
    await hook("onResume")({ ctx: runCtx(), next: nextMock() });

    expect(mocks.prisma.$connect).toHaveBeenCalledOnce();
  });
});

describe("analysis task reliability analytics", () => {
  beforeEach(() => {
    vi.mocked(trackServerEvent).mockClear();
  });

  it("registers a handler for every platform lifecycle hook", () => {
    // breaks when: a tasks.on* registration is removed from init.ts.
    expect(() => hook("onComplete")).not.toThrow();
    expect(() => hook("onCancel")).not.toThrow();
    expect(() => hook("onFailure")).not.toThrow();
  });

  it("labels a cancelled run as a platform failure", async () => {
    await hook("onCancel")({
      ctx: { run: { id: "run_test" }, task: { id: "unrelated" } },
      next: nextMock(),
      payload: {},
    } as never);

    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledWith(
      "repo_analysis_failed",
      expect.objectContaining({
        analysis_id: null,
        duration_ms: null,
        source: "platform",
        stage: "unrelated",
        trigger: "manual_cancel",
      }),
      undefined,
    );
  });

  it("labels each platform trigger distinctly", async () => {
    // breaks when: a hook reports another hook's trigger (e.g. onComplete sends "timeout").
    await hook("onComplete")({
      ctx: taskCtx(),
      payload: {},
      result: { error: new Error("boom"), ok: false },
    } as never);

    await hook("onCancel")({
      ctx: taskCtx(),
      payload: {},
    } as never);

    await hook("onFailure")({
      ctx: taskCtx(),
      error: new Error("boom"),
      payload: {},
    } as never);

    const triggers = vi
      .mocked(trackServerEvent)
      .mock.calls.map(([, properties]) => properties?.trigger);

    expect(triggers).toEqual(["task_timeout", "manual_cancel", "platform_failure"]);
  });

  // breaks when: onFailure and onComplete both record the same failed run.
  it("records one failure even when both lifecycle hooks fire", async () => {
    const ctx = taskCtx();
    const payload = { analysisId: FAILURE_ANALYSIS_ID };

    mocks.prisma.analysis.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    mocks.prisma.analysis.findUnique.mockResolvedValue({
      repo: { createdByUserId: "user-7" },
    });

    await hook("onFailure")({ ctx, error: new Error("boom"), payload } as never);
    await hook("onComplete")({
      ctx,
      payload,
      result: { error: new Error("boom"), ok: false },
    } as never);

    expect(mocks.prisma.analysis.updateMany).toHaveBeenCalledTimes(2);
    expect(mocks.realtimePublish).toHaveBeenCalledOnce();
    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledOnce();
    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledWith(
      "repo_analysis_failed",
      expect.objectContaining({ analysis_id: FAILURE_ANALYSIS_ID, trigger: "platform_failure" }),
      "user-7",
    );
  });

  it("never forwards the raw error text to analytics", async () => {
    // breaks when: the formatted error message is added to the platform failure payload.
    await hook("onFailure")({
      ctx: taskCtx(),
      error: new Error("secret-marker-123"),
      payload: {},
    } as never);

    expect(JSON.stringify(vi.mocked(trackServerEvent).mock.calls)).not.toContain(
      "secret-marker-123",
    );
  });

  it("reports a null duration rather than zero for platform failures", async () => {
    // breaks when: duration_ms becomes 0, which skews the platform failure averages.
    await hook("onFailure")({
      ctx: taskCtx(),
      error: new Error("boom"),
      payload: {},
    } as never);

    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledWith(
      "repo_analysis_failed",
      expect.objectContaining({ duration_ms: null }),
      undefined,
    );
  });
});

const FAILURE_ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const FAILURE_USER_ID = "user-7";

const failedUpdate = () => ({ repo: { createdByUserId: FAILURE_USER_ID } });

describe("failsafe database bookkeeping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.localValues.clear();
    mocks.prisma.analysis.updateMany.mockResolvedValue({ count: 1 });
    mocks.prisma.analysis.findUnique.mockResolvedValue(failedUpdate());
    mocks.prisma.pullRequestAnalysis.updateMany.mockResolvedValue({ count: 1 });
    mocks.prisma.pullRequestAnalysis.findUnique.mockResolvedValue(failedUpdate());
    mocks.prisma.generatedFix.updateMany.mockResolvedValue({ count: 1 });
    mocks.prisma.generatedFix.findUnique.mockResolvedValue(failedUpdate());
    mocks.realtimeUser.mockReturnValue({ publish: mocks.realtimePublish });
  });

  it("marks the analysis failed and pushes a truncated message with final progress", async () => {
    // breaks when: the stored error is truncated, the realtime message is not, or progress
    // is anything but 100.
    const longMessage = "x".repeat(120);

    await hook("onFailure")({
      ctx: taskCtx(),
      error: new Error(longMessage),
      payload: { analysisId: FAILURE_ANALYSIS_ID },
    } as never);

    expect(mocks.prisma.analysis.updateMany).toHaveBeenCalledWith({
      data: { error: longMessage, status: "FAILED" },
      where: { id: FAILURE_ANALYSIS_ID, status: { not: "FAILED" } },
    });
    // breaks when: the owner lookup loses its key or starts reading the whole row.
    expect(mocks.prisma.analysis.findUnique).toHaveBeenCalledWith({
      select: { repo: { select: { createdByUserId: true } } },
      where: { id: FAILURE_ANALYSIS_ID },
    });
    expect(mocks.realtimeUser).toHaveBeenCalledWith(FAILURE_USER_ID);
    expect(mocks.realtimePublish).toHaveBeenCalledWith("analysis-progress", {
      analysisId: FAILURE_ANALYSIS_ID,
      message: `Task aborted on platform: ${"x".repeat(80)}...`,
      progress: 100,
      status: "FAILED",
    });
    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledWith(
      "repo_analysis_failed",
      {
        analysis_id: FAILURE_ANALYSIS_ID,
        duration_ms: null,
        fix_id: null,
        source: "platform",
        stage: "analyze-repo",
        trigger: "platform_failure",
      },
      FAILURE_USER_ID,
    );
  });

  it("does no bookkeeping for a successful run", async () => {
    // breaks when: onComplete starts treating a successful result as a failure.
    await hook("onComplete")({
      ctx: taskCtx(),
      payload: { analysisId: FAILURE_ANALYSIS_ID },
      result: { data: undefined, ok: true },
    } as never);

    expect(mocks.prisma.analysis.updateMany).not.toHaveBeenCalled();
    expect(mocks.prisma.pullRequestAnalysis.updateMany).not.toHaveBeenCalled();
    expect(mocks.prisma.generatedFix.updateMany).not.toHaveBeenCalled();
    expect(mocks.realtimePublish).not.toHaveBeenCalled();
    expect(vi.mocked(trackServerEvent)).not.toHaveBeenCalled();
  });

  it("uses the timeout default when onComplete has no error value", async () => {
    // breaks when: a missing result.error becomes "undefined" or "null" in the row.
    await hook("onComplete")({
      ctx: taskCtx(),
      payload: { analysisId: FAILURE_ANALYSIS_ID },
      result: { error: undefined, ok: false },
    } as never);

    expect(mocks.prisma.analysis.updateMany).toHaveBeenCalledWith({
      data: {
        error: "Uncaught execution failure / Timeout on Trigger.dev",
        status: "FAILED",
      },
      where: { id: FAILURE_ANALYSIS_ID, status: { not: "FAILED" } },
    });
    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledWith(
      "repo_analysis_failed",
      expect.objectContaining({
        analysis_id: FAILURE_ANALYSIS_ID,
        stage: "analyze-repo",
        trigger: "task_timeout",
      }),
      FAILURE_USER_ID,
    );
  });

  it("normalizes every non-Error rejection shape to a readable message", async () => {
    // breaks when: formatTaskError stops unwrapping `.message`, stops passing a string
    // through, or lets "[object Object]" reach the row.
    const cases: Array<[unknown, string]> = [
      [{ code: "E_UPSTREAM" }, "Something unexpected happened"],
      [{ message: "gateway exploded" }, "gateway exploded"],
      ["pr analysis failed", "pr analysis failed"],
      ["   ", "Something unexpected happened"],
    ];

    for (const [error] of cases) {
      await hook("onFailure")({
        ctx: taskCtx(),
        error,
        payload: { analysisId: FAILURE_ANALYSIS_ID },
      } as never);
    }

    const stored = vi
      .mocked(mocks.prisma.analysis.updateMany)
      .mock.calls.map(([args]) => (args as { data: { error: string } }).data.error);

    expect(stored).toEqual(cases.map(([, expected]) => expected));
    expect(stored.join("\n")).not.toContain("[object Object]");
  });

  it("marks the PR analysis failed and attributes the event to its repo owner", async () => {
    // breaks when: the PR branch writes to the repo analysis table, drops the PR id, or
    // routes the analytics event to another stage.
    await hook("onFailure")({
      ctx: taskCtx("analyze-pr"),
      error: new Error("diff fetch failed"),
      payload: { prAnalysisId: "pr-123" },
    } as never);

    expect(mocks.prisma.pullRequestAnalysis.updateMany).toHaveBeenCalledWith({
      data: { error: "diff fetch failed", status: "FAILED" },
      where: { id: "pr-123", status: { not: "FAILED" } },
    });
    // breaks when: the PR owner lookup loses its key or reads beyond the owning user.
    expect(mocks.prisma.pullRequestAnalysis.findUnique).toHaveBeenCalledWith({
      select: { repo: { select: { createdByUserId: true } } },
      where: { id: "pr-123" },
    });
    expect(mocks.prisma.analysis.updateMany).not.toHaveBeenCalled();
    expect(mocks.realtimePublish).not.toHaveBeenCalled();
    expect(vi.mocked(trackServerEvent)).toHaveBeenNthCalledWith(
      1,
      "repo_analysis_failed",
      {
        analysis_id: "pr-123",
        duration_ms: null,
        fix_id: null,
        source: "platform",
        stage: "analyze-pr",
        trigger: "platform_failure",
      },
      FAILURE_USER_ID,
    );
  });

  it("marks a generated fix failed and reports the fix id", async () => {
    // breaks when: a cancelled fix keeps its GENERATING status or loses its fix_id.
    await hook("onFailure")({
      ctx: taskCtx("generate-fix"),
      error: null,
      payload: { fixId: "fix-9" },
    } as never);

    expect(mocks.prisma.generatedFix.updateMany).toHaveBeenCalledWith({
      data: { status: "FAILED" },
      where: { id: "fix-9", status: { not: "FAILED" } },
    });
    // breaks when: the fix owner lookup loses its key or reads beyond the owning user.
    expect(mocks.prisma.generatedFix.findUnique).toHaveBeenCalledWith({
      select: { repo: { select: { createdByUserId: true } } },
      where: { id: "fix-9" },
    });
    expect(vi.mocked(trackServerEvent)).toHaveBeenNthCalledWith(
      1,
      "repo_analysis_failed",
      {
        analysis_id: null,
        duration_ms: null,
        fix_id: "fix-9",
        source: "platform",
        stage: "generate-fix",
        trigger: "platform_failure",
      },
      FAILURE_USER_ID,
    );
    expect(vi.mocked(appLogger).info).toHaveBeenCalledWith({
      fixId: "fix-9",
      msg: "[Failsafe Cleanup] Reset cancelled/failed AI Fix status to FAILED",
    });
  });

  it("only reports analytics for a task it does not own", async () => {
    // breaks when: an unrelated task starts writing analysis rows.
    await hook("onFailure")({
      ctx: taskCtx("document-file"),
      error: new Error("nope"),
      payload: { analysisId: "a-9", path: "src/a.ts" },
    } as never);

    expect(mocks.prisma.analysis.updateMany).not.toHaveBeenCalled();
    expect(mocks.prisma.pullRequestAnalysis.updateMany).not.toHaveBeenCalled();
    expect(mocks.prisma.generatedFix.updateMany).not.toHaveBeenCalled();
    expect(mocks.realtimePublish).not.toHaveBeenCalled();
    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledOnce();
    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledWith(
      "repo_analysis_failed",
      expect.objectContaining({
        analysis_id: "a-9",
        stage: "document-file",
        trigger: "platform_failure",
      }),
      undefined,
    );
  });

  it("prefers the run-scoped client when the middleware exposed it", async () => {
    // breaks when: cleanup bypasses the run local and writes through the global singleton.
    const taskPrisma = {
      analysis: {
        findUnique: vi.fn(async () => failedUpdate()),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
    };
    mocks.localValues.set(mocks.localKey, taskPrisma);

    await hook("onFailure")({
      ctx: taskCtx(),
      error: new Error("boom"),
      payload: { analysisId: FAILURE_ANALYSIS_ID },
    } as never);

    expect(taskPrisma.analysis.updateMany).toHaveBeenCalledOnce();
    expect(mocks.prisma.analysis.updateMany).not.toHaveBeenCalled();
  });

  it("falls back to the global client when the run local is out of scope", async () => {
    // breaks when: a missing local throws instead of writing the FAILED row.
    mocks.localValues.clear();

    await hook("onFailure")({
      ctx: taskCtx(),
      error: new Error("boom"),
      payload: { analysisId: FAILURE_ANALYSIS_ID },
    } as never);

    expect(mocks.prisma.analysis.updateMany).toHaveBeenCalledOnce();
    expect(vi.mocked(appLogger).debug).toHaveBeenCalledWith({
      msg: "[Failsafe Cleanup] Locals out of scope, falling back to global Prisma singleton",
    });
  });

  it("swallows a database failure and still emits the platform event", async () => {
    // breaks when: a failed cleanup reject the hook, so the analytics event is lost too.
    mocks.prisma.analysis.updateMany
      .mockRejectedValueOnce(new Error("db offline"))
      .mockRejectedValueOnce("db offline");

    await expect(
      hook("onFailure")({
        ctx: taskCtx(),
        error: new Error("boom"),
        payload: { analysisId: FAILURE_ANALYSIS_ID },
      } as never),
    ).resolves.toBeUndefined();
    await expect(
      hook("onFailure")({
        ctx: taskCtx(),
        error: new Error("boom"),
        payload: { analysisId: FAILURE_ANALYSIS_ID },
      } as never),
    ).resolves.toBeUndefined();

    const logged = vi
      .mocked(appLogger)
      .error.mock.calls.map(([args]) => (args as unknown as { dbError: string }).dbError);
    expect(logged).toEqual(["db offline", "db offline"]);
    expect(vi.mocked(appLogger).error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "[Failsafe Cleanup Failed] Could not reset database status for task analyze-repo",
      }),
    );
    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledTimes(2);
  });

  it("logs the attempt number when a run starts", async () => {
    // breaks when: the log loses the attempt number, which is the only retry signal.
    await hook("onStartAttempt")({
      ctx: { attempt: { number: 3 }, run: { id: "run_test" }, task: { id: "analyze-repo" } },
    } as never);

    expect(vi.mocked(appLogger).info).toHaveBeenCalledWith({
      attempt: 3,
      msg: "[Trigger.dev] Starting execution of task analyze-repo (Attempt #3)",
      runId: "run_test",
      task: "analyze-repo",
    });
  });

  // breaks when: a guard drops its task check or widens `&&` to `||`, so one task writes another's row.
  it("ignores ids that belong to another task", async () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ["analyze-repo", { fixId: "fix-x", prAnalysisId: "pr-x" }],
      ["analyze-pr", { analysisId: FAILURE_ANALYSIS_ID, fixId: "fix-x" }],
      ["generate-fix", { analysisId: FAILURE_ANALYSIS_ID, prAnalysisId: "pr-x" }],
    ];

    for (const [taskId, payload] of cases) {
      await hook("onFailure")({
        ctx: taskCtx(taskId),
        error: new Error("boom"),
        payload,
      } as never);
    }

    expect(mocks.prisma.analysis.updateMany).not.toHaveBeenCalled();
    expect(mocks.prisma.pullRequestAnalysis.updateMany).not.toHaveBeenCalled();
    expect(mocks.prisma.generatedFix.updateMany).not.toHaveBeenCalled();
    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledTimes(3);
  });

  // breaks when: a payload-less run throws before the platform failure is recorded.
  it("tolerates a missing payload on every lifecycle hook", async () => {
    vi.mocked(appLogger).error.mockClear();

    for (const taskId of ["analyze-repo", "analyze-pr", "generate-fix"]) {
      await hook("onFailure")({
        ctx: taskCtx(taskId),
        error: new Error("boom"),
        payload: undefined,
      } as never);
    }

    expect(mocks.prisma.analysis.updateMany).not.toHaveBeenCalled();
    expect(mocks.prisma.pullRequestAnalysis.updateMany).not.toHaveBeenCalled();
    expect(mocks.prisma.generatedFix.updateMany).not.toHaveBeenCalled();
    expect(vi.mocked(appLogger).error).not.toHaveBeenCalled();
    expect(vi.mocked(trackServerEvent)).toHaveBeenNthCalledWith(
      1,
      "repo_analysis_failed",
      expect.objectContaining({
        analysis_id: null,
        fix_id: null,
        stage: "analyze-repo",
        trigger: "platform_failure",
      }),
      undefined,
    );
    expect(vi.mocked(trackServerEvent)).toHaveBeenNthCalledWith(
      3,
      "repo_analysis_failed",
      expect.objectContaining({ stage: "generate-fix", trigger: "platform_failure" }),
      undefined,
    );
  });

  // breaks when: a row that vanished after the transition is read as if it still had an owner.
  it("skips attribution when the analysis disappears after the transition", async () => {
    mocks.prisma.analysis.findUnique.mockResolvedValue(null);

    await hook("onFailure")({
      ctx: taskCtx(),
      error: new Error("boom"),
      payload: { analysisId: FAILURE_ANALYSIS_ID },
    } as never);

    expect(mocks.prisma.analysis.updateMany).toHaveBeenCalledOnce();
    expect(mocks.realtimePublish).not.toHaveBeenCalled();
    expect(vi.mocked(appLogger).error).not.toHaveBeenCalled();
    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledWith(
      "repo_analysis_failed",
      expect.objectContaining({
        analysis_id: FAILURE_ANALYSIS_ID,
        trigger: "platform_failure",
      }),
      undefined,
    );
  });

  // breaks when: an empty PR/fix owner lookup throws instead of leaving the event unattributed.
  it("skips attribution when the PR or fix owner lookup is empty", async () => {
    mocks.prisma.pullRequestAnalysis.findUnique.mockResolvedValue(null);
    mocks.prisma.generatedFix.findUnique.mockResolvedValue(null);
    vi.mocked(appLogger).error.mockClear();

    await hook("onFailure")({
      ctx: taskCtx("analyze-pr"),
      error: new Error("boom"),
      payload: { prAnalysisId: "pr-123" },
    } as never);
    await hook("onFailure")({
      ctx: taskCtx("generate-fix"),
      error: new Error("boom"),
      payload: { fixId: "fix-9" },
    } as never);

    expect(vi.mocked(appLogger).error).not.toHaveBeenCalled();
    expect(vi.mocked(trackServerEvent)).toHaveBeenNthCalledWith(
      1,
      "repo_analysis_failed",
      expect.objectContaining({ analysis_id: "pr-123" }),
      undefined,
    );
    expect(vi.mocked(trackServerEvent)).toHaveBeenNthCalledWith(
      2,
      "repo_analysis_failed",
      expect.objectContaining({ fix_id: "fix-9" }),
      undefined,
    );
  });

  // breaks when: a second hook re-records a PR/fix failure the first one already transitioned.
  it("does not record a PR or fix failure that is already failed", async () => {
    mocks.prisma.pullRequestAnalysis.updateMany.mockResolvedValue({ count: 0 });
    mocks.prisma.generatedFix.updateMany.mockResolvedValue({ count: 0 });

    await hook("onFailure")({
      ctx: taskCtx("analyze-pr"),
      error: new Error("boom"),
      payload: { prAnalysisId: "pr-123" },
    } as never);
    await hook("onFailure")({
      ctx: taskCtx("generate-fix"),
      error: new Error("boom"),
      payload: { fixId: "fix-9" },
    } as never);

    expect(mocks.prisma.pullRequestAnalysis.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.generatedFix.findUnique).not.toHaveBeenCalled();
    expect(vi.mocked(trackServerEvent)).not.toHaveBeenCalled();
  });

  // breaks when: onCancel or onFailure reports a run whose row another hook already transitioned.
  it("does not report a failure that is already recorded", async () => {
    mocks.prisma.analysis.updateMany.mockResolvedValue({ count: 0 });

    await hook("onCancel")({
      ctx: taskCtx(),
      payload: { analysisId: FAILURE_ANALYSIS_ID },
    } as never);
    await hook("onFailure")({
      ctx: taskCtx(),
      error: new Error("boom"),
      payload: { analysisId: FAILURE_ANALYSIS_ID },
    } as never);

    expect(mocks.realtimePublish).not.toHaveBeenCalled();
    expect(vi.mocked(trackServerEvent)).not.toHaveBeenCalled();
  });

  // breaks when: a manual cancel stores an empty reason instead of the dashboard notice.
  it("stores the manual-cancel reason on the analysis", async () => {
    await hook("onCancel")({
      ctx: taskCtx(),
      payload: { analysisId: FAILURE_ANALYSIS_ID },
    } as never);

    expect(mocks.prisma.analysis.updateMany).toHaveBeenCalledWith({
      data: {
        error: "Task execution manually cancelled on Trigger.dev Dashboard.",
        status: "FAILED",
      },
      where: { id: FAILURE_ANALYSIS_ID, status: { not: "FAILED" } },
    });
    expect(vi.mocked(trackServerEvent)).toHaveBeenCalledWith(
      "repo_analysis_failed",
      expect.objectContaining({
        analysis_id: FAILURE_ANALYSIS_ID,
        trigger: "manual_cancel",
      }),
      FAILURE_USER_ID,
    );
  });
});
