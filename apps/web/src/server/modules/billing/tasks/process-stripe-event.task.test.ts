import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class AbortTaskRunError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "AbortTaskRunError";
    }
  }

  return {
    AbortTaskRunError,
    markEventDeadLetter: vi.fn(),
    processStripeEvent: vi.fn(),
  };
});

vi.mock("@trigger.dev/sdk", () => ({
  AbortTaskRunError: mocks.AbortTaskRunError,
  queue: (config: unknown) => config,
  task: (config: unknown) => config,
}));

vi.mock("../billing.events", () => ({
  markEventDeadLetter: mocks.markEventDeadLetter,
  processStripeEvent: mocks.processStripeEvent,
}));

import { AbortTaskRunError } from "@trigger.dev/sdk";

import type { ProcessStripeEventPayload } from "../billing.constants";
import { NonRetryableBillingError } from "../billing.errors";
import type { StripeEventOutcome } from "../billing.events";
import { processStripeEventTask } from "./process-stripe-event.task";

const BILLING_EVENT_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

const PAYLOAD: ProcessStripeEventPayload = { billingEventId: BILLING_EVENT_ID };

type TaskShape = {
  concurrency: { perKey: number; total: number };
  id: string;
  maxDuration: number;
  onFailure: (input: { error: unknown; payload: ProcessStripeEventPayload }) => Promise<void>;
  retry: {
    factor: number;
    maxAttempts: number;
    maxTimeoutInMs: number;
    minTimeoutInMs: number;
    randomize: boolean;
  };
  run: (payload: ProcessStripeEventPayload) => Promise<StripeEventOutcome>;
};

const task = processStripeEventTask as unknown as TaskShape;

describe("billing process-stripe-event task", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.markEventDeadLetter.mockResolvedValue(undefined);
    mocks.processStripeEvent.mockResolvedValue({ status: "processed" });
  });

  it("registers the worker id, single-flight concurrency and eight attempts", () => {
    // breaks when: the worker id is renamed or its retry budget is lowered.
    expect(task.id).toBe("billing-process-stripe-event");
    expect(task.concurrency).toEqual({ perKey: 1, total: 10 });
    expect(task.retry).toEqual({
      factor: 2,
      maxAttempts: 8,
      maxTimeoutInMs: 60_000,
      minTimeoutInMs: 1000,
      randomize: true,
    });
    expect(task.maxDuration).toBe(300);
  });

  it("processes the event named by the payload and returns its outcome", async () => {
    const outcome: StripeEventOutcome = { status: "processed" };
    mocks.processStripeEvent.mockResolvedValue(outcome);

    await expect(task.run(PAYLOAD)).resolves.toBe(outcome);

    expect(mocks.processStripeEvent).toHaveBeenCalledWith(BILLING_EVENT_ID);
    expect(mocks.markEventDeadLetter).not.toHaveBeenCalled();
  });

  it("passes an already processed event through as skipped", async () => {
    mocks.processStripeEvent.mockResolvedValue({ status: "skipped" });

    await expect(task.run(PAYLOAD)).resolves.toEqual({ status: "skipped" });

    expect(mocks.processStripeEvent).toHaveBeenCalledTimes(1);
    expect(mocks.markEventDeadLetter).not.toHaveBeenCalled();
  });

  it.each([
    ["EVENT_NOT_FOUND", `Billing event not found: ${BILLING_EVENT_ID}`],
    ["UNSUPPORTED_EVENT_TYPE", "No handler for customer.discount.created"],
  ] as const)("aborts %s instead of spending the retry budget", async (code, message) => {
    const failure = new NonRetryableBillingError(code, message);
    mocks.processStripeEvent.mockRejectedValue(failure);

    const error = await task.run(PAYLOAD).catch((error_: unknown) => error_);

    expect(error).toBeInstanceOf(AbortTaskRunError);
    expect(error).not.toBe(failure);
    expect(error).toMatchObject({
      message: `${code}: ${message}`,
      name: "AbortTaskRunError",
    });
  });

  it("rethrows a retryable failure untouched for the next attempt", async () => {
    // breaks when: every failure becomes an abort and a transient Stripe read is never retried.
    const failure = new Error("Stripe request failed with 503");
    mocks.processStripeEvent.mockRejectedValue(failure);

    const error = await task.run(PAYLOAD).catch((error_: unknown) => error_);

    expect(error).toBe(failure);
    expect(error).not.toBeInstanceOf(AbortTaskRunError);
    expect(mocks.markEventDeadLetter).not.toHaveBeenCalled();
  });

  it("rethrows a non-Error rejection without wrapping it", async () => {
    mocks.processStripeEvent.mockRejectedValue("rate limited");

    await expect(task.run(PAYLOAD)).rejects.toBe("rate limited");
  });

  it("dead-letters the event under its billing event id on final failure", async () => {
    const failure = new Error("Stripe read failed");

    await task.onFailure({ error: failure, payload: PAYLOAD });

    expect(mocks.markEventDeadLetter).toHaveBeenCalledWith(BILLING_EVENT_ID, failure);
    expect(mocks.processStripeEvent).not.toHaveBeenCalled();
  });

  it("surfaces a failed dead-letter write instead of dropping the record", async () => {
    // breaks when: onFailure stops awaiting the write, losing the DEAD_LETTER row silently.
    mocks.markEventDeadLetter.mockRejectedValue(new Error("database refused the write"));

    await expect(
      task.onFailure({ error: new Error("Stripe read failed"), payload: PAYLOAD }),
    ).rejects.toThrow("database refused the write");
  });
});
