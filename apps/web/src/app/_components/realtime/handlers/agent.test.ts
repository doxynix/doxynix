import { beforeEach, describe, expect, it, vi } from "vitest";

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import type { RealtimeDeps } from "../deps";
import { agentHandlers } from "./agent";

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
}));

const filters = {
  listSessions: "agent.listSessions",
} as const;

const trpc = {
  agent: { listSessions: { pathFilter: () => filters.listSessions } },
};

const events = REALTIME_CONFIG.events.user;

function buildHandlers() {
  return agentHandlers({
    invalidate: vi.fn(),
    invalidateAll: vi.fn(),
    queryClient: { invalidateQueries: mocks.invalidateQueries },
    router: { push: vi.fn() },
    t: (key: string) => key,
    trpc,
  } as unknown as RealtimeDeps);
}

function handler(event: string) {
  const registered = buildHandlers()[event];

  if (registered == null) {
    throw new Error(`No handler registered for ${event}`);
  }

  return registered;
}

function invalidatedFilters(): unknown[] {
  return mocks.invalidateQueries.mock.calls.map(([filter]) => filter);
}

describe("agent realtime handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registers a handler for the agent session event and nothing else", () => {
    const handlers = buildHandlers();

    expect(Object.keys(handlers)).toStrictEqual([events.agentSessionUpdated]);
    expect(handlers["not-a-real-event"]).toBeUndefined();
  });

  it("refreshes the session list once when an agent session changes", () => {
    handler(events.agentSessionUpdated)({ data: {} });

    expect(invalidatedFilters()).toStrictEqual([filters.listSessions]);
  });

  it("refreshes the session list even when the message carries no data", () => {
    handler(events.agentSessionUpdated)({ data: undefined });

    expect(mocks.invalidateQueries).toHaveBeenCalledTimes(1);
    expect(invalidatedFilters()).toStrictEqual([filters.listSessions]);
  });
});
