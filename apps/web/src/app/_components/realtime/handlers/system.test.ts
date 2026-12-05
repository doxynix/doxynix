import { beforeEach, describe, expect, it, vi } from "vitest";

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import type { RealtimeDeps } from "../deps";
import { systemHandlers } from "./system";

const mocks = vi.hoisted(() => ({
  invalidate: vi.fn(),
  invalidateAll: vi.fn(),
  invalidateQueries: vi.fn(),
  t: vi.fn((key: string) => `copy:${key}`),
  warning: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { warning: mocks.warning } }));

const events = REALTIME_CONFIG.events;

function buildHandlers() {
  return systemHandlers({
    invalidate: mocks.invalidate,
    invalidateAll: mocks.invalidateAll,
    queryClient: { invalidateQueries: mocks.invalidateQueries },
    router: { push: vi.fn() },
    t: mocks.t,
    trpc: {},
  } as unknown as RealtimeDeps);
}

function handler(event: string) {
  const registered = buildHandlers()[event];

  if (registered == null) {
    throw new Error(`No handler registered for ${event}`);
  }

  return registered;
}

describe("system realtime handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registers a handler for the maintenance event and nothing else", () => {
    const handlers = buildHandlers();

    expect(Object.keys(handlers)).toStrictEqual([events.system.maintenance]);
    expect(handlers[events.user.apiKeyUpdated]).toBeUndefined();
  });

  it("warns with the translated maintenance copy instead of the payload text", () => {
    handler(events.system.maintenance)({
      data: { message: "Server copy", startsAt: "2026-11-30T12:00:00.000Z" },
    });

    expect(mocks.t).toHaveBeenCalledWith("realtime_maintenance_warning");
    expect(mocks.warning).toHaveBeenCalledTimes(1);
    expect(mocks.warning).toHaveBeenCalledWith("copy:realtime_maintenance_warning");
  });

  it("leaves the query cache alone", () => {
    handler(events.system.maintenance)({ data: undefined });

    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
    expect(mocks.invalidate).not.toHaveBeenCalled();
    expect(mocks.invalidateAll).not.toHaveBeenCalled();
  });
});
