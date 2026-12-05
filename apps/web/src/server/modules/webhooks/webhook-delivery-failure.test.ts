import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ update: vi.fn() }));

vi.mock("@/server/core/db", () => ({ prisma: { webhookDelivery: { update: mocks.update } } }));

import { AppError } from "@/server/core/api-error";

import { markWebhookDeliveryFailed, toInternalAppError } from "./webhook-delivery-failure";

const DELIVERY_ID = "018f0000-0000-7000-8000-0000000000aa";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.update.mockResolvedValue({ id: DELIVERY_ID });
});

describe("markWebhookDeliveryFailed", () => {
  it("stores the failure message and the FAILED status on the delivery row", async () => {
    // breaks when: the status stays PROCESSING and GitHub retries forever, or the cause is dropped.
    const failure = new Error("GitHub payload could not be processed");

    await markWebhookDeliveryFailed(DELIVERY_ID, failure);

    expect(mocks.update).toHaveBeenCalledWith({
      data: { error: "GitHub payload could not be processed", status: "FAILED" },
      where: { id: DELIVERY_ID },
    });
  });

  it("stringifies a non-Error rejection instead of writing an empty message", async () => {
    // breaks when: the non-Error branch reads `.message` off a primitive.
    await markWebhookDeliveryFailed(DELIVERY_ID, "rate limited");

    expect(mocks.update).toHaveBeenCalledWith({
      data: { error: "rate limited", status: "FAILED" },
      where: { id: DELIVERY_ID },
    });
  });

  it("propagates a failed write so the original failure is not masked silently", async () => {
    mocks.update.mockRejectedValue(new Error("database unavailable"));

    await expect(markWebhookDeliveryFailed(DELIVERY_ID, new Error("boom"))).rejects.toThrow(
      "database unavailable",
    );
  });
});

describe("toInternalAppError", () => {
  it("wraps the cause in an unexpected INTERNAL_SERVER_ERROR AppError", () => {
    // breaks when: the wrapper stops being a 500, or stops being marked unexpected.
    const cause = new Error("octokit exploded");

    const error = toInternalAppError(cause);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      cause,
      code: "INTERNAL_SERVER_ERROR",
      isUnexpected: true,
      publicMessage: "Internal Error",
    });
    expect(error.status).toBe(500);
  });

  it("keeps a non-Error rejection as the cause", () => {
    const error = toInternalAppError("rate limited");

    expect(error.cause).toBe("rate limited");
    expect(error.clientMessage()).toBe("Internal Error");
  });
});
