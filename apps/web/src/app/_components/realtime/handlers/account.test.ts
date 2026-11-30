import { beforeEach, describe, expect, it, vi } from "vitest";

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import type { RealtimeDeps } from "../deps";
import { accountHandlers } from "./account";

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@/shared/lib/auth-client", () => ({
  authClient: { $store: { notify: mocks.notify } },
}));

const filters = {
  getActiveSessions: "user.getActiveSessions",
  getActivityLogs: "audit.getActivityLogs",
  getOnboardingState: "user.getOnboardingState",
  list: "apikey.list",
  listArchived: "apikey.listArchived",
  listSessions: "agent.listSessions",
  me: "user.me",
} as const;

const trpc = {
  agent: { listSessions: { pathFilter: () => filters.listSessions } },
  apikey: {
    list: { pathFilter: () => filters.list },
    listArchived: { pathFilter: () => filters.listArchived },
  },
  audit: { getActivityLogs: { pathFilter: () => filters.getActivityLogs } },
  user: {
    getActiveSessions: { pathFilter: () => filters.getActiveSessions },
    getOnboardingState: { pathFilter: () => filters.getOnboardingState },
    me: { pathFilter: () => filters.me },
  },
};

const events = REALTIME_CONFIG.events.user;

function buildHandlers() {
  return accountHandlers({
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

describe("account realtime handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registers a handler for each account event and nothing else", () => {
    const handlers = buildHandlers();

    expect(Object.keys(handlers).sort()).toStrictEqual(
      [events.apiKeyUpdated, events.auditUpdated, events.sessionUpdated, events.userUpdated].sort(),
    );
    expect(handlers["not-a-real-event"]).toBeUndefined();
  });

  it("refreshes both API key lists when a key changes", () => {
    handler(events.apiKeyUpdated)({ data: {} });

    expect(invalidatedFilters()).toStrictEqual([filters.list, filters.listArchived]);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("refreshes the activity log on an audit event", () => {
    handler(events.auditUpdated)({ data: {} });

    expect(invalidatedFilters()).toStrictEqual([filters.getActivityLogs]);
  });

  it("refreshes the agent session list on a session event", () => {
    handler(events.sessionUpdated)({
      data: { sessionId: "session-1", title: "Renamed" },
    });

    expect(invalidatedFilters()).toStrictEqual([filters.listSessions]);
  });

  it("refreshes the profile queries and re-reads the auth session when the user changes", () => {
    handler(events.userUpdated)({ data: {} });

    expect(invalidatedFilters()).toStrictEqual([
      filters.me,
      filters.getActiveSessions,
      filters.getOnboardingState,
    ]);
    expect(mocks.notify).toHaveBeenCalledTimes(1);
    expect(mocks.notify).toHaveBeenCalledWith("$sessionSignal");
  });

  it("acts on the event alone when the message carries no data", () => {
    handler(events.apiKeyUpdated)({ data: undefined });

    expect(invalidatedFilters()).toStrictEqual([filters.list, filters.listArchived]);
  });
});
