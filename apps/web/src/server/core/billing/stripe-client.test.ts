import { beforeEach, describe, expect, it, vi } from "vitest";

import { STRIPE_API_VERSION } from "./stripe-version";

const { stripeConstructor } = vi.hoisted(() => ({ stripeConstructor: vi.fn() }));

vi.mock("stripe", () => ({
  default: class {
    constructor(apiKey: string, options: unknown) {
      stripeConstructor(apiKey, options);
    }
  },
}));

type ClientEnv = { apiKey: string; livemode: boolean };

async function loadClient({ apiKey, livemode }: ClientEnv) {
  vi.resetModules();
  vi.doMock("@/shared/config/env.server", () => ({
    STRIPE_API_KEY: apiKey,
    STRIPE_LIVEMODE: livemode,
  }));

  return import("./stripe-client");
}

describe("providerEnvironment", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // breaks when: the live/test branch is swapped, sending a live idempotency key into the test namespace.
  it("namespaces against live when livemode is on", async () => {
    const { providerEnvironment } = await loadClient({ apiKey: "sk_live_x", livemode: true });

    expect(providerEnvironment()).toBe("live");
  });

  it("namespaces against test when livemode is off", async () => {
    const { providerEnvironment } = await loadClient({ apiKey: "sk_test_x", livemode: false });

    expect(providerEnvironment()).toBe("test");
  });
});

describe("getStripeClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // breaks when: the blank-key guard is removed, so a broken client is constructed against an empty key.
  it("refuses to construct a client when the key is blank", async () => {
    const { getStripeClient } = await loadClient({ apiKey: "   ", livemode: false });

    expect(() => getStripeClient()).toThrow("STRIPE_API_KEY is not configured");
    expect(stripeConstructor).not.toHaveBeenCalled();
  });

  it("constructs the SDK with the configured key and the pinned API version", async () => {
    const { getStripeClient } = await loadClient({ apiKey: "sk_test_pinned", livemode: false });

    expect(() => getStripeClient()).not.toThrow();
    expect(stripeConstructor).toHaveBeenCalledWith("sk_test_pinned", {
      apiVersion: STRIPE_API_VERSION,
      typescript: true,
    });
  });

  // breaks when: the module-scoped cache is removed, leaking one connection pool per request.
  it("reuses one SDK client instead of rebuilding it on every call", async () => {
    const { getStripeClient } = await loadClient({ apiKey: "sk_test_pinned", livemode: false });

    expect(getStripeClient()).toBe(getStripeClient());
    expect(stripeConstructor).toHaveBeenCalledTimes(1);
  });
});
