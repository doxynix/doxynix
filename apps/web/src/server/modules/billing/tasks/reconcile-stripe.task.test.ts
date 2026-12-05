import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  runStripeReconciliation: vi.fn(),
}));

vi.mock("@trigger.dev/sdk", () => ({
  queue: (config: unknown) => config,
  schedules: { task: (config: unknown) => config },
}));

vi.mock("../billing.reconciliation", () => ({
  runStripeReconciliation: mocks.runStripeReconciliation,
}));

import type { ReconciliationSummary } from "../billing.reconciliation";
import { reconcileStripeTask } from "./reconcile-stripe.task";

type ScheduleShape = {
  cron: string;
  id: string;
  machine: { preset: string };
  maxDuration: number;
  retry: {
    factor: number;
    maxAttempts: number;
    maxTimeoutInMs: number;
    minTimeoutInMs: number;
  };
  run: () => Promise<ReconciliationSummary>;
};

const task = reconcileStripeTask as unknown as ScheduleShape;

describe("billing reconcile-stripe schedule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registers the daily 04:17 cron and its retry budget", () => {
    // breaks when: the schedule moves off the quiet-hour slot or its attempts change.
    expect(task.id).toBe("billing-reconcile-stripe");
    expect(task.cron).toBe("17 4 * * *");
    expect(task.retry).toEqual({
      factor: 2,
      maxAttempts: 2,
      maxTimeoutInMs: 60_000,
      minTimeoutInMs: 5000,
    });
    expect(task.machine).toEqual({ preset: "small-1x" });
    expect(task.maxDuration).toBe(900);
  });

  it("runs the reconciliation once against its own clock", async () => {
    mocks.runStripeReconciliation.mockResolvedValue({
      checkedSubscriptions: 42,
      mismatchCount: 3,
      runId: "run-1",
      skipped: false,
    });

    await task.run();

    expect(mocks.runStripeReconciliation).toHaveBeenCalledTimes(1);
    expect(mocks.runStripeReconciliation).toHaveBeenCalledWith();
  });

  it("returns the completion summary unchanged", async () => {
    const summary: ReconciliationSummary = {
      checkedSubscriptions: 42,
      mismatchCount: 3,
      runId: "run-1",
      skipped: false,
    };
    mocks.runStripeReconciliation.mockResolvedValue(summary);

    await expect(task.run()).resolves.toBe(summary);
  });

  it("returns the duplicate-run skip without retrying it", async () => {
    const skip: ReconciliationSummary = {
      checkedSubscriptions: 0,
      mismatchCount: 0,
      runId: null,
      skipped: true,
    };
    mocks.runStripeReconciliation.mockResolvedValue(skip);

    await expect(task.run()).resolves.toEqual(skip);

    expect(mocks.runStripeReconciliation).toHaveBeenCalledTimes(1);
  });

  it("propagates a failed run so the schedule records it", async () => {
    // breaks when: the task swallows the error and the FAILED run row is never reasoned about.
    mocks.runStripeReconciliation.mockRejectedValue(new Error("Stripe unavailable"));

    await expect(task.run()).rejects.toThrow("Stripe unavailable");
  });
});
