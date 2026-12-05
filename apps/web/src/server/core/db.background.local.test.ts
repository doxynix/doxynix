import { beforeEach, describe, expect, it, vi } from "vitest";

const { loggerError } = vi.hoisted(() => ({ loggerError: vi.fn() }));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  after: () => {
    throw new Error("`after` was called outside a request scope");
  },
}));

// Local runs keep the HMR singleton and never block the caller on a background write.
vi.mock("@/shared/config/env.flags", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  IS_DEV: true,
  IS_TEST: false,
}));

vi.mock("./app-logger", () => ({
  appLogger: { error: loggerError, info: vi.fn(), warn: vi.fn() },
}));

const { runAsBackgroundTask } = await import("./db");

describe("runAsBackgroundTask in a local environment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("logs a rejected task under the local-environment message", async () => {
    const failure = new Error("audit insert failed");
    const task = vi.fn(async () => {
      throw failure;
    });

    await expect(runAsBackgroundTask(task)).resolves.toBeUndefined();

    await vi.waitFor(() => {
      expect(loggerError).toHaveBeenCalledWith({
        error: failure,
        msg: "Background task failed in local environment",
      });
    });
  });

  it("keeps the prisma client on globalThis across hot reloads", () => {
    expect((globalThis as { prisma?: unknown }).prisma).toBeDefined();
  });
});
