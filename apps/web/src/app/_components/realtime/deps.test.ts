import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invalidate: vi.fn(),
  invalidateAll: vi.fn(),
  queryClient: { invalidateQueries: vi.fn(), setQueriesData: vi.fn() },
  router: { push: vi.fn() },
  t: (key: string) => `copy:${key}`,
  trpc: { apikey: { list: { pathFilter: () => "apikey.list" } } },
  useNotificationActions: vi.fn(),
  useRepoActions: vi.fn(),
  useTranslations: vi.fn(),
}));

vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => mocks.queryClient }));

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    mocks.useTranslations(namespace);
    return mocks.t;
  },
}));

vi.mock("@/shared/api/trpc", () => ({ useTRPC: () => mocks.trpc }));

vi.mock("@/shared/i18n/navigation", () => ({ useRouter: () => mocks.router }));

vi.mock("@/features/notifications/model/use-notification-actions", () => ({
  useNotificationActions: () => {
    mocks.useNotificationActions();
    return { invalidateAll: mocks.invalidateAll };
  },
}));

vi.mock("@/entities/repo/model/use-repo-actions", () => ({
  useRepoActions: () => {
    mocks.useRepoActions();
    return { invalidate: mocks.invalidate };
  },
}));

import { useRealtimeDeps } from "./deps";

describe("useRealtimeDeps", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns exactly the six dependencies the handlers destructure", () => {
    expect(Object.keys(useRealtimeDeps()).sort()).toStrictEqual([
      "invalidate",
      "invalidateAll",
      "queryClient",
      "router",
      "t",
      "trpc",
    ]);
  });

  it("passes the boundary instances through unchanged", () => {
    const deps = useRealtimeDeps();

    expect(deps.queryClient).toBe(mocks.queryClient);
    expect(deps.trpc).toBe(mocks.trpc);
    expect(deps.router).toBe(mocks.router);
    expect(deps.t).toBe(mocks.t);
  });

  it("takes the two invalidation functions from the action hooks", () => {
    const deps = useRealtimeDeps();

    expect(mocks.useNotificationActions).toHaveBeenCalledTimes(1);
    expect(mocks.useRepoActions).toHaveBeenCalledTimes(1);
    expect(deps.invalidateAll).toBe(mocks.invalidateAll);
    expect(deps.invalidate).toBe(mocks.invalidate);
  });

  it("translates from the Dashboard namespace", () => {
    useRealtimeDeps();

    expect(mocks.useTranslations).toHaveBeenCalledWith("Dashboard");
  });
});
