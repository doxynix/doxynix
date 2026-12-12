import { beforeEach, describe, expect, it, vi } from "vitest";

import { STRIPE_WEBHOOK_SECRET } from "@/shared/config/env.server";

const RAW_BODY = [
  "{",
  '  "api_version": "2026-01-01",',
  '  "created": 1700000000,',
  '  "data": { "object": { "id": "evt_1" } },',
  '  "id": "evt_1",',
  '  "livemode": false,',
  '  "type": "customer.created"',
  "}",
].join("\n");

const SIGNATURE = "t=1700000000,v1=abcdef0123456789";

const EVENT = {
  api_version: "2026-01-01",
  created: 1_700_000_000,
  data: { object: { id: "evt_1" } },
  id: "evt_1",
  livemode: false,
  type: "customer.created",
};

const mocks = vi.hoisted(() => ({
  captureBillingAlert: vi.fn(),
  constructEvent: vi.fn(),
  getStripeClient: vi.fn(),
  recordBillingMetric: vi.fn(),
  trigger: vi.fn(),
}));

vi.mock("@/server/core/billing/metrics", () => ({
  captureBillingAlert: mocks.captureBillingAlert,
  recordBillingMetric: mocks.recordBillingMetric,
}));
vi.mock("@/server/core/billing/stripe-client", () => ({
  getStripeClient: mocks.getStripeClient,
}));
vi.mock("@/server/core/db", () => ({ prisma: {} }));
vi.mock("@trigger.dev/sdk", () => ({ tasks: { trigger: mocks.trigger } }));

import { POST } from "./route";

function webhookRequest(signature: null | string = SIGNATURE) {
  const headers = signature == null ? undefined : { "stripe-signature": signature };

  return new Request("http://localhost/api/webhooks/stripe", {
    body: RAW_BODY,
    headers,
    method: "POST",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getStripeClient.mockReturnValue({ webhooks: { constructEvent: mocks.constructEvent } });
});

describe("POST /api/webhooks/stripe", () => {
  it("verifies the raw body with the signature header and the webhook secret", async () => {
    mocks.constructEvent.mockReturnValue(EVENT);

    const response = await POST(webhookRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ignored: true });
    expect(mocks.constructEvent).toHaveBeenCalledWith(RAW_BODY, SIGNATURE, STRIPE_WEBHOOK_SECRET);
    expect(mocks.constructEvent.mock.calls[0]?.[0]).toBe(RAW_BODY);
  });

  it("rejects a request without a stripe-signature header before verifying", async () => {
    const response = await POST(webhookRequest(null));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "MISSING_SIGNATURE" });
    expect(mocks.constructEvent).not.toHaveBeenCalled();
  });

  it("answers 400 with the shared error code and no verifier detail when verification fails", async () => {
    mocks.constructEvent.mockImplementation(() => {
      throw new Error("No signatures found matching the expected signature for payload");
    });

    const response = await POST(webhookRequest());
    const body = await response.text();

    expect(response.status).toBe(400);
    expect(JSON.parse(body)).toEqual({ error: "INVALID_SIGNATURE" });
    expect(body).not.toContain("No signatures found");
    expect(mocks.captureBillingAlert).toHaveBeenCalledWith("INVALID_SIGNATURE");
  });
});
