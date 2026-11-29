import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sweepStaleStripeEvents: vi.fn(),
}));

vi.mock("@trigger.dev/sdk", () => ({
  queue: (config: unknown) => config,
  schedules: { task: (config: unknown) => config },
}));

vi.mock("../billing.events", () => ({
  sweepStaleStripeEvents: mocks.sweepStaleStripeEvents,
}));

import { sweepStripeEventsTask } from "./sweep-stripe-events.task";

type ScheduleShape = {
  cron: { pattern: string; window: string };
  id: string;
  machine: { preset: string };
  maxDuration: number;
  retry: { maxAttempts: number };
  run: () => Promise<{ requeued: number }>;
};

const task = sweepStripeEventsTask as unknown as ScheduleShape;

describe("billing sweep-stripe-events schedule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registers the quarter-hour cron inside its jitter window", () => {
    // breaks when: the sweep cadence or the window drifts and stale events wait longer.
    expect(task.id).toBe("billing-sweep-stripe-events");
    expect(task.cron).toEqual({ pattern: "*/15 * * * *", window: "5m" });
    expect(task.retry).toEqual({ maxAttempts: 2 });
    expect(task.machine).toEqual({ preset: "micro" });
    expect(task.maxDuration).toBe(300);
  });

  it("sweeps with the service clock and returns the requeued count", async () => {
    mocks.sweepStaleStripeEvents.mockResolvedValue({ requeued: 4 });

    await expect(task.run()).resolves.toEqual({ requeued: 4 });

    expect(mocks.sweepStaleStripeEvents).toHaveBeenCalledTimes(1);
    expect(mocks.sweepStaleStripeEvents).toHaveBeenCalledWith();
  });

  it("returns a zero count for an empty batch", async () => {
    mocks.sweepStaleStripeEvents.mockResolvedValue({ requeued: 0 });

    await expect(task.run()).resolves.toEqual({ requeued: 0 });
  });

  it("propagates a sweep failure so the next tick retries", async () => {
    // breaks when: the task catches the error and reports a successful empty sweep.
    mocks.sweepStaleStripeEvents.mockRejectedValue(new Error("database offline"));

    await expect(task.run()).rejects.toThrow("database offline");
  });
});
