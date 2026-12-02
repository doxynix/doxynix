import { beforeEach, describe, expect, it, vi } from "vitest";

const { loggerError, loggerWarn } = vi.hoisted(() => ({
  loggerError: vi.fn(),
  loggerWarn: vi.fn(),
}));

// A Trigger.dev worker has no `next/server`; the dynamic import must degrade to execution, not crash.
vi.mock("next/server", () => {
  throw new Error("Cannot find module 'next/server'");
});

vi.mock("@/shared/config/env.flags", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  IS_DEV: false,
  IS_TEST: false,
}));

vi.mock("./app-logger", () => ({
  appLogger: { error: loggerError, info: vi.fn(), warn: loggerWarn },
}));

const { runAsBackgroundTask } = await import("./db");

describe("runAsBackgroundTask without next/server", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // breaks when: the guard returns before the await, so a worker can exit with the write still pending.
  it("awaits the task before returning, since a worker has no lifecycle that would finish it", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started: () => void = () => undefined;
    const startGate = new Promise<void>((resolve) => {
      started = resolve;
    });
    const task = vi.fn(async () => {
      started();
      await gate;
    });

    let settled = false;
    const running = runAsBackgroundTask(task).then(() => {
      settled = true;
    });

    await startGate;
    // Drain the microtask queue and one timer tick: a function that returns early settles here.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(settled).toBe(false);

    release();
    await running;

    expect(settled).toBe(true);
    // No `after` to blame, so a missing next/server must not warn on every task.
    expect(loggerWarn).not.toHaveBeenCalled();
  });

  it("swallows a task rejection instead of taking the caller down", async () => {
    const failure = new Error("audit insert failed");
    const task = vi.fn(async () => {
      throw failure;
    });

    await expect(runAsBackgroundTask(task)).resolves.toBeUndefined();

    await vi.waitFor(() => {
      expect(loggerError).toHaveBeenCalledWith({
        error: failure,
        msg: "Background task failed in production fallback mode",
      });
    });
  });
});
