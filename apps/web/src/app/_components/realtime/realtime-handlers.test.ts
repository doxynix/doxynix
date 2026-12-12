import { beforeEach, describe, expect, it, vi } from "vitest";

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import type { RealtimeDeps, RealtimeHandlers } from "./deps";
import { buildSystemHandlers, buildUserHandlers } from "./realtime-handlers";

const mocks = vi.hoisted(() => ({
  info: vi.fn(),
  invalidate: vi.fn(),
  invalidateAll: vi.fn(),
  invalidateQueries: vi.fn(),
  notify: vi.fn(),
  push: vi.fn(),
  setQueriesData: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { info: mocks.info, success: mocks.success, warning: mocks.warning },
}));

vi.mock("@/shared/lib/auth-client", () => ({
  authClient: { $store: { notify: mocks.notify } },
}));

// The real tRPC proxy builds a filter from the router path it is reached through, so the assertion
// reads the path the handler asked for instead of a fixture the test supplied.
function trpcProxy(path: string[] = []): RealtimeDeps["trpc"] {
  return new Proxy({} as RealtimeDeps["trpc"], {
    get(_target, property) {
      if (property === "pathFilter") {
        return () => path.join(".");
      }

      if (property === "queryFilter") {
        return (input: unknown) => `${path.join(".")}:${JSON.stringify(input)}`;
      }

      return trpcProxy([...path, String(property)]);
    },
  });
}

function buildDeps(): RealtimeDeps {
  return {
    invalidate: mocks.invalidate,
    invalidateAll: mocks.invalidateAll,
    queryClient: {
      invalidateQueries: mocks.invalidateQueries,
      setQueriesData: mocks.setQueriesData,
    },
    router: { push: mocks.push },
    t: (key: string) => `copy:${key}`,
    trpc: trpcProxy(),
  } as unknown as RealtimeDeps;
}

function dispatch(handlers: RealtimeHandlers, event: string, data?: unknown) {
  const handler = handlers[event];

  if (handler == null) {
    throw new Error(`No handler registered for ${event}`);
  }

  handler({ data });
}

function invalidatedFilters(): unknown[] {
  return mocks.invalidateQueries.mock.calls.map(([filter]) => filter);
}

describe("buildSystemHandlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("binds the system channel to the maintenance handler only", () => {
    const handlers = buildSystemHandlers(buildDeps());

    expect(Object.keys(handlers)).toStrictEqual([REALTIME_CONFIG.events.system.maintenance]);
    expect(handlers[REALTIME_CONFIG.events.user.apiKeyUpdated]).toBeUndefined();
  });

  it("warns on maintenance without touching the cache", () => {
    dispatch(buildSystemHandlers(buildDeps()), REALTIME_CONFIG.events.system.maintenance, {
      message: "Server copy",
    });

    expect(mocks.warning).toHaveBeenCalledWith("copy:realtime_maintenance_warning");
    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
  });
});

describe("buildUserHandlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("binds a handler for every user event in the config", () => {
    const handlers = buildUserHandlers(buildDeps());

    expect(Object.keys(handlers).sort()).toStrictEqual(
      Object.values(REALTIME_CONFIG.events.user).sort(),
    );
    expect(handlers[REALTIME_CONFIG.events.system.maintenance]).toBeUndefined();
  });

  it("routes an API key event to the account handler", () => {
    dispatch(buildUserHandlers(buildDeps()), REALTIME_CONFIG.events.user.apiKeyUpdated);

    expect(invalidatedFilters()).toStrictEqual(["apikey.list", "apikey.listArchived"]);
    expect(mocks.invalidate).not.toHaveBeenCalled();
    expect(mocks.invalidateAll).not.toHaveBeenCalled();
  });

  it("routes an agent session event to the agent handler", () => {
    dispatch(buildUserHandlers(buildDeps()), REALTIME_CONFIG.events.user.agentSessionUpdated);

    expect(invalidatedFilters()).toStrictEqual(["agent.listSessions"]);
  });

  it("routes an analysis event to the analysis handler", () => {
    dispatch(buildUserHandlers(buildDeps()), REALTIME_CONFIG.events.user.analysisUpdated);

    expect(invalidatedFilters()).toStrictEqual(["analysis.getLatest", "analysis.getHistory"]);
  });

  it("routes a notification event to the notification handler", () => {
    dispatch(buildUserHandlers(buildDeps()), REALTIME_CONFIG.events.user.notificationUpdated);

    expect(mocks.invalidateAll).toHaveBeenCalledTimes(1);
    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
  });

  it("routes a repo event to the repo handler", () => {
    dispatch(buildUserHandlers(buildDeps()), REALTIME_CONFIG.events.user.repoUpdated);

    expect(mocks.invalidate).toHaveBeenCalledTimes(1);
    expect(invalidatedFilters()).toStrictEqual(["repo.getByOwner", "user.getOnboardingState"]);
  });

  it("drops a malformed analysis progress payload without touching either cache", () => {
    dispatch(buildUserHandlers(buildDeps()), REALTIME_CONFIG.events.user.analysisProgress, {
      analysisId: "analysis-1",
    });

    expect(mocks.setQueriesData).not.toHaveBeenCalled();
    expect(mocks.invalidateQueries).not.toHaveBeenCalled();
    expect(mocks.invalidate).not.toHaveBeenCalled();
  });
});
