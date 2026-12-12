import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({
  addIntegration: vi.fn(),
  captureRouterTransitionStart: vi.fn(),
  init: vi.fn(),
}));
const posthog = vi.hoisted(() => ({ init: vi.fn() }));

vi.mock("@sentry/nextjs", () => sentry);
vi.mock("posthog-js", () => ({ default: posthog }));
vi.mock("./shared/config/env.client", () => ({
  API_PREFIX: "/api",
  NEXT_PUBLIC_POSTHOG_KEY: "ph_key",
  SENTRY_DSN: "https://dsn.example/1",
  TRPC_PREFIX: "/trpc",
}));
vi.mock("./shared/config/env.flags", () => ({ IS_DEV: false, IS_PROD: true }));
vi.mock("./shared/config/sentry", () => ({ SENTRY_DATA_COLLECTION: {} }));
vi.mock("./shared/config/sentry-replay", () => ({
  SENTRY_REPLAY_INTEGRATION_OPTIONS: {},
}));
vi.mock("./shared/config/sentry-integrations", () => ({
  browserTracingIntegration: () => "browser-tracing",
  httpClientIntegration: () => "http-client",
  replayIntegration: () => "replay",
  reportingObserverIntegration: () => "reporting-observer",
}));

describe("instrumentation-client", () => {
  let idleCallback: (() => void) | undefined;
  let requestIdleCallbackMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    idleCallback = undefined;
    requestIdleCallbackMock = vi.fn((callback: () => void) => {
      idleCallback = callback;

      return 1;
    });
    vi.stubGlobal("requestIdleCallback", requestIdleCallbackMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not register replay or tracing integrations at module scope", async () => {
    await import("./instrumentation-client");

    // breaks when: `integrations: [...]` is added to the Sentry.init options.
    const options = sentry.init.mock.calls[0]?.[0] as Record<string, unknown> | undefined;

    expect(options).toBeDefined();
    expect(options).not.toHaveProperty("integrations");
    expect(sentry.addIntegration).not.toHaveBeenCalled();
  });

  it("initializes Sentry eagerly in prod mode and runs init before the idle callback fires", async () => {
    await import("./instrumentation-client");

    // The ledger regression: moving this call behind `afterFirstPaint` must leave nothing initialized
    // until the browser is idle.
    expect(sentry.init).toHaveBeenCalledTimes(1);
    expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }));
    expect(requestIdleCallbackMock).toHaveBeenCalledWith(expect.any(Function), { timeout: 2000 });
    expect(idleCallback).toBeTypeOf("function");
    expect(sentry.addIntegration).not.toHaveBeenCalled();
  });

  it("adds the integrations only when the idle callback fires", async () => {
    await import("./instrumentation-client");

    idleCallback?.();

    await vi.waitFor(() => {
      expect(sentry.addIntegration).toHaveBeenCalledTimes(4);
    });
    expect(sentry.addIntegration).toHaveBeenNthCalledWith(1, "replay");
    expect(sentry.addIntegration).toHaveBeenNthCalledWith(2, "http-client");
    expect(sentry.addIntegration).toHaveBeenNthCalledWith(3, "reporting-observer");
    expect(sentry.addIntegration).toHaveBeenNthCalledWith(4, "browser-tracing");
  });

  it("does not pass options removed in Sentry v11", async () => {
    await import("./instrumentation-client");

    // breaks when: `enableLogs: false` is added to the Sentry.init options.
    const options = sentry.init.mock.calls[0]?.[0] as Record<string, unknown> | undefined;

    expect(options).toBeDefined();
    expect(options).not.toHaveProperty("enableLogs");
  });
});
