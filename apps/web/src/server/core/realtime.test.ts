import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { appLoggerMock, getMock, publishMock, requestMock } = vi.hoisted(() => ({
  appLoggerMock: { error: vi.fn() },
  getMock: vi.fn(),
  publishMock: vi.fn(),
  requestMock: vi.fn(),
}));

vi.mock("ably", () => ({
  default: {
    Rest: class {
      channels = { get: getMock };
      request = requestMock;
    },
  },
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: appLoggerMock }));

// The real flags short-circuit every publish on `IS_TEST`, which is what the suite runs under.
vi.mock("@/shared/config/env.flags", () => ({
  IS_ANALYZE: false,
  IS_CI: true,
  IS_DEV: false,
  IS_PROD: false,
  IS_RATE_LIMIT_ENABLED: true,
  IS_TEST: false,
}));

import { realtimeService } from "./realtime";

beforeEach(() => {
  getMock.mockReturnValue({ publish: publishMock });
});

const events = [
  { data: {}, name: "user-updated" },
  {
    data: { body: "Health Score: 91/100", id: "notification-1", title: "Analysis ready" },
    name: "notification",
  },
  { data: {}, name: "analysis-updated" },
] as const;

describe("realtimeService.userBatch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("publishes every event in one accepted batch request", async () => {
    requestMock.mockResolvedValue({ statusCode: 201, success: true });

    await realtimeService.userBatch("user-1", [...events]);

    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith(
      "post",
      "/messages",
      2,
      {},
      {
        channels: ["user:user-1"],
        messages: events,
      },
    );
    expect(publishMock).not.toHaveBeenCalled();
    expect(appLoggerMock.error).not.toHaveBeenCalled();
  });

  it("falls back to sequential publishes when the request rejects", async () => {
    requestMock.mockRejectedValue(new Error("batch unavailable"));

    await realtimeService.userBatch("user-1", [...events]);

    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(publishMock.mock.calls).toStrictEqual(events.map(({ data, name }) => [name, data]));
    expect(appLoggerMock.error).toHaveBeenCalledTimes(1);
  });

  it("falls back when Ably answers with an error status", async () => {
    requestMock.mockResolvedValue({
      errorCode: 40_020,
      errorMessage: "batch publish failed",
      statusCode: 500,
      success: false,
    });

    await realtimeService.userBatch("user-1", [...events]);

    expect(publishMock.mock.calls).toStrictEqual(events.map(({ data, name }) => [name, data]));
    expect(appLoggerMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "user:user-1",
        errorCode: 40_020,
        statusCode: 500,
        userId: "user-1",
      }),
    );
  });

  it("stringifies a non-Error batch rejection before falling back", async () => {
    requestMock.mockRejectedValue("batch unavailable");

    await realtimeService.userBatch("user-1", [...events]);

    expect(appLoggerMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: "batch unavailable" }),
    );
    expect(publishMock).toHaveBeenCalledTimes(events.length);
  });

  it("skips the request when there is no channel or nothing to send", async () => {
    await realtimeService.userBatch(null, [...events]);
    await realtimeService.userBatch("user-1", []);

    expect(requestMock).not.toHaveBeenCalled();
    expect(publishMock).not.toHaveBeenCalled();
  });
});

describe("realtimeService.channel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("publishes to the named channel and reports success", async () => {
    publishMock.mockResolvedValue(undefined);

    const result = await realtimeService.channel("repo:42").publish("repo-updated", {});

    expect(result).toBe(true);
    expect(getMock).toHaveBeenCalledWith("repo:42");
    expect(publishMock).toHaveBeenCalledWith("repo-updated", {});
    expect(appLoggerMock.error).not.toHaveBeenCalled();
  });

  it("reports failure and logs when the channel publish rejects", async () => {
    publishMock.mockRejectedValue(new Error("channel down"));

    const result = await realtimeService.channel("user:user-1").publish("notification", {
      body: "body",
      id: "n1",
      title: "title",
    });

    expect(result).toBe(false);
    expect(appLoggerMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "user:user-1",
        error: "channel down",
        event: "notification",
      }),
    );
  });

  it("stringifies a non-Error rejection", async () => {
    publishMock.mockRejectedValue("channel unavailable");

    const result = await realtimeService.channel("repo:42").publish("repo-updated", {});

    expect(result).toBe(false);
    expect(appLoggerMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: "channel unavailable" }),
    );
  });
});

describe("realtimeService.system", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("publishes maintenance on the system channel", async () => {
    publishMock.mockResolvedValue(undefined);

    const result = await realtimeService.system.publish("maintenance", { message: "soon" });

    expect(result).toBe(true);
    expect(getMock).toHaveBeenCalledWith("system-broadcast");
    expect(publishMock).toHaveBeenCalledWith("maintenance", { message: "soon" });
  });
});

describe("realtimeService.user", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("publishes to the user's channel", async () => {
    publishMock.mockResolvedValue(undefined);

    const result = await realtimeService.user("user-1").publish("notification", {
      body: "body",
      id: "n1",
      title: "title",
    });

    expect(result).toBe(true);
    expect(getMock).toHaveBeenCalledWith("user:user-1");
    expect(publishMock).toHaveBeenCalledWith("notification", {
      body: "body",
      id: "n1",
      title: "title",
    });
  });

  it("skips the publish and reports failure without a user id", async () => {
    await expect(
      realtimeService.user(null).publish("notification", { body: "body", id: "n1", title: "t" }),
    ).resolves.toBe(false);
    await expect(
      realtimeService
        .user(undefined)
        .publish("notification", { body: "body", id: "n1", title: "t" }),
    ).resolves.toBe(false);

    expect(getMock).not.toHaveBeenCalled();
    expect(publishMock).not.toHaveBeenCalled();
  });

  it("includes the user id in the failure log", async () => {
    publishMock.mockRejectedValue(new Error("nope"));

    const result = await realtimeService.user("user-1").publish("notification", {
      body: "body",
      id: "n1",
      title: "title",
    });

    expect(result).toBe(false);
    expect(appLoggerMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "user:user-1", userId: "user-1" }),
    );
  });
});

describe("realtimeService under IS_TEST", () => {
  afterEach(() => {
    vi.doUnmock("@/shared/config/env.flags");
    vi.resetModules();
  });

  it("never contacts Ably in the test runtime", async () => {
    vi.resetModules();
    vi.doMock("@/shared/config/env.flags", () => ({
      IS_ANALYZE: false,
      IS_CI: true,
      IS_DEV: false,
      IS_PROD: false,
      IS_RATE_LIMIT_ENABLED: true,
      IS_TEST: true,
    }));

    const { realtimeService: testRuntime } = await import("./realtime");
    const result = await testRuntime.system.publish("maintenance", { message: "m" });

    expect(result).toBe(false);
    expect(requestMock).not.toHaveBeenCalled();
    expect(publishMock).not.toHaveBeenCalled();
  });
});

describe("realtimeService in production", () => {
  afterEach(() => {
    vi.doUnmock("@/shared/config/env.flags");
    vi.resetModules();
  });

  it("does not park the client on globalThis in production", async () => {
    const globalForAbly = globalThis as { ably?: unknown };
    delete globalForAbly.ably;

    vi.resetModules();
    vi.doMock("@/shared/config/env.flags", () => ({
      IS_ANALYZE: false,
      IS_CI: true,
      IS_DEV: false,
      IS_PROD: true,
      IS_RATE_LIMIT_ENABLED: true,
      IS_TEST: false,
    }));

    const { realtimeService: prodRuntime } = await import("./realtime");

    expect(globalForAbly.ably).toBeUndefined();
    await expect(
      prodRuntime.user(null).publish("notification", { body: "b", id: "i", title: "t" }),
    ).resolves.toBe(false);
  });
});
