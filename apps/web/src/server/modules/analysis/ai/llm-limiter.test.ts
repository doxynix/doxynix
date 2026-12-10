import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockLimit, MockRatelimit, ratelimitConfigs, slidingWindowArgs } = vi.hoisted(() => {
  const mockLimit = vi.fn();
  const ratelimitConfigs: Record<string, unknown>[] = [];
  const slidingWindowArgs: unknown[][] = [];

  class MockRatelimit {
    limit = mockLimit;

    static slidingWindow = vi.fn((...args: unknown[]) => {
      slidingWindowArgs.push(args);

      return { type: "sliding-window" };
    });

    constructor(config: Record<string, unknown>) {
      ratelimitConfigs.push(config);
    }
  }

  return { MockRatelimit, mockLimit, ratelimitConfigs, slidingWindowArgs };
});

vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: MockRatelimit,
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock("@/server/core/redis", () => ({
  redisClient: {},
}));

import { appLogger } from "@/server/core/app-logger";

import { llmLimiter } from "./llm-limiter";

describe("llm-limiter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mockLimit.mockResolvedValue({ reset: Date.now() + 5000, success: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // breaks when: the rejection value is dereferenced before it is classified, turning a null
  // rejection into a TypeError that hides what the task actually threw.
  it("rethrows a null rejection untouched", async () => {
    const task = vi.fn(async () => {
      throw null;
    });

    await expect(llmLimiter.schedule({ id: "null-rejection", weight: 1 }, task)).rejects.toBeNull();
  });

  describe("validation", () => {
    it("accepts valid work with a positive weight", async () => {
      await expect(llmLimiter.schedule({ id: "demo", weight: 12 }, async () => "ok")).resolves.toBe(
        "ok",
      );
    });

    it("rejects non-positive weights (0, negative, NaN, Infinity) before scheduling", async () => {
      await expect(
        llmLimiter.schedule({ id: "demo", weight: 0 }, async () => "never"),
      ).rejects.toThrow("Invalid LLM request weight: must be a positive finite number");

      await expect(
        llmLimiter.schedule({ id: "demo", weight: -10 }, async () => "never"),
      ).rejects.toThrow("Invalid LLM request weight: must be a positive finite number");

      await expect(
        llmLimiter.schedule({ id: "demo", weight: Number.NaN }, async () => "never"),
      ).rejects.toThrow("Invalid LLM request weight: must be a positive finite number");

      await expect(
        llmLimiter.schedule({ id: "demo", weight: Number.POSITIVE_INFINITY }, async () => "never"),
      ).rejects.toThrow("Invalid LLM request weight: must be a positive finite number");
    });

    it("clamps request weight to max capacity (230,000)", async () => {
      await llmLimiter.schedule({ id: "heavy", weight: 500_000 }, async () => "done");

      expect(mockLimit).toHaveBeenCalledWith("global-llm-tpm", { rate: 230_000 });
    });

    it("buckets spend in a 60s sliding window under a dedicated namespace", () => {
      expect(ratelimitConfigs).toEqual([
        {
          analytics: false,
          limiter: { type: "sliding-window" },
          prefix: "@doxynix/ratelimit/llm-tpm",
          redis: {},
          timeout: 3000,
        },
      ]);
      expect(slidingWindowArgs).toEqual([[230_000, "60 s"]]);
    });
  });

  describe("rate-limiting retry flow", () => {
    it("backs off and retries when rate limit is hit, then admits on subsequent attempt", async () => {
      mockLimit
        .mockResolvedValueOnce({ reset: Date.now() + 4000, success: false })
        .mockResolvedValueOnce({ reset: Date.now() + 4000, success: true });

      const task = vi.fn().mockResolvedValue("result-after-retry");

      const schedulePromise = llmLimiter.schedule({ id: "retry-task", weight: 1000 }, task);

      await vi.advanceTimersByTimeAsync(10_000);

      const result = await schedulePromise;
      expect(result).toBe("result-after-retry");

      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          baseRequestId: "retry-task",
          msg: expect.stringContaining("LLM Rate limit reached (TPM). Attempt 1/15"),
        }),
      );

      expect(appLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({
          baseRequestId: "retry-task",
          msg: "LLM request admitted after 2 rate-limiting attempts",
        }),
      );
    });

    it("throws error when max attempts (15) are exceeded", async () => {
      mockLimit.mockResolvedValue({ reset: Date.now() + 3000, success: false });

      const task = vi.fn().mockResolvedValue("never");

      const schedulePromise = llmLimiter.schedule({ id: "exhaust-task", weight: 500 }, task);
      void schedulePromise.catch(() => {});

      await vi.runAllTimersAsync();

      await expect(schedulePromise).rejects.toThrow(
        "LLM Rate limit reached (TPM). Max retry attempts (15) exceeded.",
      );
      expect(task).not.toHaveBeenCalled();
    });

    it("holds the next attempt until the reset window plus jitter has elapsed", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0.125);
      mockLimit
        .mockResolvedValueOnce({ reset: Date.now() + 1000, success: false })
        .mockResolvedValueOnce({ reset: Date.now() + 1000, success: true });

      const task = vi.fn().mockResolvedValue("after-backoff");
      const schedulePromise = llmLimiter.schedule({ id: "backoff-task", weight: 500 }, task);
      void schedulePromise.catch(() => {});

      await vi.advanceTimersByTimeAsync(3599);
      expect(mockLimit).toHaveBeenCalledTimes(1);

      await vi.runAllTimersAsync();
      await expect(schedulePromise).resolves.toBe("after-backoff");

      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          msg: expect.stringContaining("Backing off for 4s..."),
        }),
      );
    });

    it("does not announce an admission when the first attempt is admitted", async () => {
      const task = vi.fn().mockResolvedValue("first-try");

      await expect(llmLimiter.schedule({ id: "first-try", weight: 100 }, task)).resolves.toBe(
        "first-try",
      );

      expect(mockLimit).toHaveBeenCalledTimes(1);
      expect(appLogger.info).not.toHaveBeenCalled();
    });

    it("correlates every attempt's log line with a per-request id", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0.123456789);
      mockLimit
        .mockResolvedValueOnce({ reset: Date.now() + 4000, success: false })
        .mockResolvedValueOnce({ reset: Date.now() + 4000, success: true });

      const schedulePromise = llmLimiter.schedule(
        { id: "corr-task", weight: 500 },
        async () => "ok",
      );
      void schedulePromise.catch(() => {});

      await vi.advanceTimersByTimeAsync(10_000);
      await expect(schedulePromise).resolves.toBe("ok");

      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId: expect.stringMatching(/^corr-task-\d+-[a-z0-9]{6}$/),
        }),
      );
    });
  });

  describe("fail-open and error handling", () => {
    it("logs error and delays retry when Upstash throws fewer than 3 times", async () => {
      mockLimit
        .mockRejectedValueOnce(new Error("Redis connection dropped"))
        .mockResolvedValueOnce({ reset: Date.now() + 3000, success: true });

      const task = vi.fn().mockResolvedValue("recovered");

      const schedulePromise = llmLimiter.schedule({ id: "fail-once", weight: 200 }, task);
      await vi.advanceTimersByTimeAsync(4000);

      const result = await schedulePromise;
      expect(result).toBe("recovered");

      expect(appLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "fail-once",
          msg: expect.stringContaining("Upstash Ratelimit API error (Failure 1/3)"),
        }),
      );
    });

    it("activates Fail-Open bypass after 3 consecutive Upstash errors to protect execution", async () => {
      mockLimit
        .mockRejectedValueOnce(new Error("Redis error 1"))
        .mockRejectedValueOnce(new Error("Redis error 2"))
        .mockRejectedValueOnce(new Error("Redis error 3"));

      const task = vi.fn().mockResolvedValue("executed-via-fail-open");

      const schedulePromise = llmLimiter.schedule({ id: "fail-open-task", weight: 300 }, task);
      await vi.advanceTimersByTimeAsync(10_000);

      const result = await schedulePromise;
      expect(result).toBe("executed-via-fail-open");

      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          baseRequestId: "fail-open-task",
          msg: expect.stringContaining("Activating Fail-Open bypass"),
        }),
      );
    });

    it("refuses to run the task when the final attempt errors without ever admitting", async () => {
      for (let index = 0; index < 14; index++) {
        mockLimit.mockResolvedValueOnce({ reset: Date.now() + 4000, success: false });
      }
      mockLimit.mockRejectedValueOnce(new Error("Redis connection reset"));

      const task = vi.fn().mockResolvedValue("never");
      const schedulePromise = llmLimiter.schedule({ id: "never-authorized", weight: 300 }, task);
      void schedulePromise.catch(() => {});

      await vi.runAllTimersAsync();

      await expect(schedulePromise).rejects.toThrow(
        "LLM task execution blocked: rate limiter did not authorize the request.",
      );
      expect(task).not.toHaveBeenCalled();
      expect(mockLimit).toHaveBeenCalledTimes(15);
    });
  });

  describe("task execution and Google 429 sync drift recovery", () => {
    it("rethrows non-rate-limit task errors immediately", async () => {
      const task = vi.fn().mockRejectedValue(new Error("Standard database query failed"));

      await expect(llmLimiter.schedule({ id: "db-fail", weight: 100 }, task)).rejects.toThrow(
        "Standard database query failed",
      );
    });

    it("catches 429 status and retries task using parsed seconds from error message", async () => {
      const rateLimitError = new Error("Resource exhausted: Please retry in 3.5s");
      Object.assign(rateLimitError, { status: 429 });

      const task = vi
        .fn()
        .mockRejectedValueOnce(rateLimitError)
        .mockResolvedValueOnce("recovered-after-drift");

      const schedulePromise = llmLimiter.schedule({ id: "drift-test", weight: 500 }, task);
      await vi.advanceTimersByTimeAsync(5000);

      const result = await schedulePromise;
      expect(result).toBe("recovered-after-drift");
      expect(task).toHaveBeenCalledTimes(2);

      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          baseRequestId: "drift-test",
          msg: expect.stringContaining("Retrying after parsed backoff of 4s"),
        }),
      );
    });

    it("parses retry-after from Headers object with .get() method", async () => {
      const rateLimitError = {
        headers: {
          get: vi.fn((key: string) => (key === "retry-after" ? "8" : null)),
        },
        status: 429,
      };

      const task = vi
        .fn()
        .mockRejectedValueOnce(rateLimitError)
        .mockResolvedValueOnce("success-headers-get");

      const schedulePromise = llmLimiter.schedule({ id: "headers-get-test", weight: 500 }, task);
      await vi.advanceTimersByTimeAsync(10_000);

      const result = await schedulePromise;
      expect(result).toBe("success-headers-get");
      expect(task).toHaveBeenCalledTimes(2);
    });

    it("parses retry-after from plain headers object dictionary", async () => {
      const rateLimitError = {
        headers: { "retry-after": "6.2" },
        status: 429,
      };

      const task = vi
        .fn()
        .mockRejectedValueOnce(rateLimitError)
        .mockResolvedValueOnce("success-headers-dict");

      const schedulePromise = llmLimiter.schedule({ id: "headers-dict-test", weight: 500 }, task);
      await vi.advanceTimersByTimeAsync(8000);

      const result = await schedulePromise;
      expect(result).toBe("success-headers-dict");
    });

    it("parses retry time from string error and uses fallback 15s when unparseable", async () => {
      const unparseableError = {
        message: "RESOURCE_EXHAUSTED without timing info",
        statusCode: 429,
      };

      const task = vi
        .fn()
        .mockRejectedValueOnce(unparseableError)
        .mockResolvedValueOnce("success-fallback-15s");

      const schedulePromise = llmLimiter.schedule({ id: "fallback-test", weight: 500 }, task);
      await vi.advanceTimersByTimeAsync(16_000);

      const result = await schedulePromise;
      expect(result).toBe("success-fallback-15s");
      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          baseRequestId: "fallback-test",
          msg: expect.stringContaining("Retrying after parsed backoff of 15s"),
        }),
      );
    });

    it("parses 'retry after Xs' format correctly", async () => {
      const stringError = "Google API: retrying after 2.5s";
      const errorObj = { message: stringError, statusCode: 429 };

      const task = vi
        .fn()
        .mockRejectedValueOnce(errorObj)
        .mockResolvedValueOnce("success-after-pattern");

      const schedulePromise = llmLimiter.schedule({ id: "pattern-test", weight: 500 }, task);
      await vi.advanceTimersByTimeAsync(4000);

      const result = await schedulePromise;
      expect(result).toBe("success-after-pattern");
    });

    it("parses 'retry after Xs' without the progressive form", async () => {
      const task = vi
        .fn()
        .mockRejectedValueOnce({ message: "Google API: retry after 2.5s", statusCode: 429 })
        .mockResolvedValueOnce("success-after-plain-retry");

      const schedulePromise = llmLimiter.schedule({ id: "plain-retry", weight: 500 }, task);
      void schedulePromise.catch(() => {});

      await vi.advanceTimersByTimeAsync(16_000);
      await expect(schedulePromise).resolves.toBe("success-after-plain-retry");

      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          baseRequestId: "plain-retry",
          msg: expect.stringContaining("Retrying after parsed backoff of 3s"),
        }),
      );
    });

    it("retries when only the error message reports RESOURCE_EXHAUSTED", async () => {
      const task = vi
        .fn()
        .mockRejectedValueOnce(new Error("429 RESOURCE_EXHAUSTED: quota exceeded, retry in 2s"))
        .mockResolvedValueOnce("recovered-by-message");

      const schedulePromise = llmLimiter.schedule({ id: "message-only", weight: 500 }, task);
      void schedulePromise.catch(() => {});

      await vi.advanceTimersByTimeAsync(2000);

      await expect(schedulePromise).resolves.toBe("recovered-by-message");
      expect(task).toHaveBeenCalledTimes(2);
    });
  });

  describe("hostile upstream error shapes", () => {
    it("ignores retry-after headers when the error is not a 429", async () => {
      const task = vi
        .fn()
        .mockRejectedValueOnce({
          headers: { "retry-after": "7" },
          message: "RESOURCE_EXHAUSTED",
          status: 500,
        })
        .mockResolvedValueOnce("recovered-after-fallback");

      const schedulePromise = llmLimiter.schedule({ id: "status-500", weight: 500 }, task);
      void schedulePromise.catch(() => {});

      await vi.advanceTimersByTimeAsync(16_000);

      await expect(schedulePromise).resolves.toBe("recovered-after-fallback");
      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          msg: expect.stringContaining("Retrying after parsed backoff of 15s"),
        }),
      );
    });

    it("does not read retry hints off a callable error object", async () => {
      const callableError = Object.assign(() => undefined, {
        headers: { get: () => "7" },
        message: "RESOURCE_EXHAUSTED, retry in 9s",
        status: 429,
      });

      const task = vi.fn().mockRejectedValueOnce(callableError).mockResolvedValueOnce("recovered");

      const schedulePromise = llmLimiter.schedule({ id: "callable-error", weight: 500 }, task);
      void schedulePromise.catch(() => {});

      await vi.advanceTimersByTimeAsync(16_000);

      await expect(schedulePromise).resolves.toBe("recovered");
      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          msg: expect.stringContaining("Retrying after parsed backoff of 15s"),
        }),
      );
    });

    it("falls back to the default wait when a 429 carries null headers", async () => {
      const task = vi
        .fn()
        .mockRejectedValueOnce({ headers: null, message: "RESOURCE_EXHAUSTED", status: 429 })
        .mockResolvedValueOnce("recovered-from-null-headers");

      const schedulePromise = llmLimiter.schedule({ id: "null-headers", weight: 500 }, task);
      void schedulePromise.catch(() => {});

      await vi.advanceTimersByTimeAsync(16_000);

      await expect(schedulePromise).resolves.toBe("recovered-from-null-headers");
      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          msg: expect.stringContaining("Retrying after parsed backoff of 15s"),
        }),
      );
    });

    it("does not treat a callable headers value as a header container", async () => {
      const headers = Object.assign(() => undefined, { get: () => "7", "retry-after": "7" });
      const task = vi
        .fn()
        .mockRejectedValueOnce({ headers, message: "RESOURCE_EXHAUSTED", status: 429 })
        .mockResolvedValueOnce("recovered-from-callable-headers");

      const schedulePromise = llmLimiter.schedule({ id: "callable-headers", weight: 500 }, task);
      void schedulePromise.catch(() => {});

      await vi.advanceTimersByTimeAsync(16_000);

      await expect(schedulePromise).resolves.toBe("recovered-from-callable-headers");
      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          msg: expect.stringContaining("Retrying after parsed backoff of 15s"),
        }),
      );
    });

    it("does not call .includes on a non-string error message", async () => {
      const malformedError = { message: 42 };
      const task = vi.fn().mockRejectedValue(malformedError);

      await expect(
        llmLimiter.schedule({ id: "malformed-message", weight: 100 }, task),
      ).rejects.toBe(malformedError);
      expect(task).toHaveBeenCalledTimes(1);
    });

    it("uses the retry-after seconds from a plain headers dictionary", async () => {
      const task = vi
        .fn()
        .mockRejectedValueOnce({
          headers: { "retry-after": "6.2" },
          message: "RESOURCE_EXHAUSTED",
          status: 429,
        })
        .mockResolvedValueOnce("recovered-from-seconds");

      const schedulePromise = llmLimiter.schedule({ id: "retry-after-seconds", weight: 500 }, task);
      void schedulePromise.catch(() => {});

      await vi.advanceTimersByTimeAsync(7000);

      await expect(schedulePromise).resolves.toBe("recovered-from-seconds");
      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          msg: expect.stringContaining("Retrying after parsed backoff of 6s"),
        }),
      );
    });

    it("falls back to the default wait when retry-after is an HTTP date", async () => {
      const task = vi
        .fn()
        .mockRejectedValueOnce({
          headers: { "retry-after": "Wed, 21 Oct 2015 07:28:00 GMT" },
          message: "RESOURCE_EXHAUSTED",
          status: 429,
        })
        .mockResolvedValueOnce("recovered-from-http-date");

      const schedulePromise = llmLimiter.schedule({ id: "http-date", weight: 500 }, task);
      void schedulePromise.catch(() => {});

      await vi.advanceTimersByTimeAsync(16_000);

      await expect(schedulePromise).resolves.toBe("recovered-from-http-date");
      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          msg: expect.stringContaining("Retrying after parsed backoff of 15s"),
        }),
      );
    });
  });
});
