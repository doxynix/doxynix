import { beforeEach, describe, expect, it, vi } from "vitest";

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import type { RealtimeDeps } from "../deps";
import { repoHandlers } from "./repos";

const mocks = vi.hoisted(() => ({
  invalidate: vi.fn(),
  invalidateQueries: vi.fn(),
}));

const filters = {
  getByOwner: "repo.getByOwner",
  getOnboardingState: "user.getOnboardingState",
} as const;

const trpc = {
  repo: { getByOwner: { pathFilter: () => filters.getByOwner } },
  user: { getOnboardingState: { pathFilter: () => filters.getOnboardingState } },
};

const events = REALTIME_CONFIG.events.user;

function buildHandlers() {
  return repoHandlers({
    invalidate: mocks.invalidate,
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

describe("repo realtime handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registers a handler for the repo event and nothing else", () => {
    const handlers = buildHandlers();

    expect(Object.keys(handlers)).toStrictEqual([events.repoUpdated]);
    expect(handlers["not-a-real-event"]).toBeUndefined();
  });

  it("runs the repo action invalidator and refreshes the owner listing plus onboarding", () => {
    handler(events.repoUpdated)({ data: {} });

    expect(mocks.invalidate).toHaveBeenCalledTimes(1);
    expect(invalidatedFilters()).toStrictEqual([filters.getByOwner, filters.getOnboardingState]);
  });

  it("ignores the payload and still refreshes the same three caches", () => {
    handler(events.repoUpdated)({ data: undefined });

    expect(mocks.invalidate).toHaveBeenCalledTimes(1);
    expect(invalidatedFilters()).toStrictEqual([filters.getByOwner, filters.getOnboardingState]);
  });
});
