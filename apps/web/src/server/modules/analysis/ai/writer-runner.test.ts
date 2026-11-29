import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { appLog, schedule } = vi.hoisted(() => ({
  appLog: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  schedule: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: appLog }));
vi.mock("@/server/modules/analysis/ai/llm-limiter", () => ({ llmLimiter: { schedule } }));

import { runWriterWithLimiter, type WriterInput } from "./writer-runner";

const TWELVE_MINUTES_MS = 12 * 60 * 1000;

function makeInput(overrides: Partial<WriterInput> = {}): WriterInput {
  return {
    allowedPaths: '["src/a.ts"]',
    analysisId: "analysis-1",
    branch: "main",
    context: "supporting context",
    engineeringDossierPayload: '{"modules":[]}',
    language: "Russian",
    payload: '{"sections":[]}',
    repoId: "repo-1",
    selectedTokens: 1000,
    userId: "user-1",
    workspaceId: "workspace-1",
    ...overrides,
  };
}

type ScheduledTask = () => Promise<unknown>;

function admittedTask(): ScheduledTask {
  const [, task] = schedule.mock.calls[0] as [unknown, ScheduledTask | undefined];
  if (task == null) {
    throw new Error("expected llmLimiter.schedule to receive a task");
  }
  return task;
}

describe("runWriterWithLimiter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    schedule.mockImplementation(async (_options: unknown, task: ScheduledTask) => task());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("rate-limit budgeting", () => {
    it("reserves 1.3x the selected tokens plus a 15k overhead, keyed by analysis and writer", async () => {
      // breaks when: the weight formula or the request id drifts
      await runWriterWithLimiter("api", makeInput({ selectedTokens: 1001 }), async () => ({
        content: "doc",
        name: "api",
        status: "llm",
      }));

      expect(schedule).toHaveBeenCalledTimes(1);
      expect(schedule.mock.calls[0]?.[0]).toEqual({
        id: "analysis-1-api",
        weight: 16_302,
      });
    });

    it("uses the writer name in the request id so each writer is metered separately", async () => {
      const task = async () => ({
        content: "",
        name: "readme" as const,
        status: "missing" as const,
      });

      await runWriterWithLimiter("readme", makeInput(), task);
      await runWriterWithLimiter("changelog", makeInput(), task);

      expect(schedule.mock.calls.map(([options]) => options.id)).toEqual([
        "analysis-1-readme",
        "analysis-1-changelog",
      ]);
    });

    it("hands the limiter the caller's task and nothing else", async () => {
      const task = vi.fn(async () => ({
        content: "doc",
        name: "api" as const,
        status: "llm" as const,
      }));

      await runWriterWithLimiter("api", makeInput(), task);

      expect(admittedTask()).toBe(task);
    });
  });

  describe("result propagation", () => {
    it("returns the writer result untouched", async () => {
      const writerResult = { content: "# API", name: "api" as const, status: "llm" as const };

      await expect(
        runWriterWithLimiter("api", makeInput(), async () => writerResult),
      ).resolves.toBe(writerResult);
    });

    it("does not reinterpret a failed writer result", async () => {
      const writerResult = {
        error: "already failed",
        name: "readme" as const,
        status: "failed" as const,
      };

      await expect(
        runWriterWithLimiter("readme", makeInput(), async () => writerResult),
      ).resolves.toBe(writerResult);
    });
  });

  describe("failure handling", () => {
    it("converts a rejected writer task into a failed result with its message", async () => {
      // breaks when: the catch starts rethrowing instead of degrading
      const result = await runWriterWithLimiter("api", makeInput(), async () => {
        throw new Error("provider overloaded");
      });

      expect(result).toEqual({ error: "provider overloaded", name: "api", status: "failed" });
    });

    it("stringifies a non-Error rejection", async () => {
      const result = await runWriterWithLimiter("readme", makeInput(), async () => {
        throw "quota exhausted";
      });

      expect(result).toEqual({ error: "quota exhausted", name: "readme", status: "failed" });
    });

    it("reports a limiter rejection as a failed writer without running the task", async () => {
      schedule.mockRejectedValue(
        new Error("LLM Rate limit reached (TPM). Max retry attempts (15) exceeded."),
      );
      const task = vi.fn();

      const result = await runWriterWithLimiter("architecture", makeInput(), task);

      expect(result).toEqual({
        error: "LLM Rate limit reached (TPM). Max retry attempts (15) exceeded.",
        name: "architecture",
        status: "failed",
      });
      expect(task).not.toHaveBeenCalled();
    });
  });

  describe("twelve minute ceiling", () => {
    it("fails the writer at exactly twelve minutes when the limiter never admits it", async () => {
      vi.useFakeTimers();
      schedule.mockImplementation(() => new Promise(() => {}));

      let settled = false;
      const pending = runWriterWithLimiter("readme", makeInput(), async () => ({
        content: "",
        name: "readme" as const,
        status: "missing" as const,
      }));
      void pending.then(() => {
        settled = true;
      });

      await vi.advanceTimersByTimeAsync(TWELVE_MINUTES_MS - 1000);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1000);
      await expect(pending).resolves.toEqual({
        error: "Writer readme timed out after 12 minutes",
        name: "readme",
        status: "failed",
      });
    });

    it("allows a task that finishes one second before the ceiling", async () => {
      vi.useFakeTimers();
      schedule.mockImplementation(
        (_options: unknown, task: ScheduledTask) =>
          new Promise((resolve) => {
            setTimeout(() => {
              void task().then(resolve);
            }, TWELVE_MINUTES_MS - 1000);
          }),
      );

      const pending = runWriterWithLimiter("api", makeInput(), async () => ({
        content: "# API",
        name: "api" as const,
        status: "llm" as const,
      }));

      await vi.advanceTimersByTimeAsync(TWELVE_MINUTES_MS - 1000);

      await expect(pending).resolves.toEqual({ content: "# API", name: "api", status: "llm" });
    });
  });
});
