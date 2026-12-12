// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useRepoActions } from "./use-repo-actions";

const CREATE_INPUT = { url: "https://github.com/acme/web" };
const CREATE_RESULT = { repo: { name: "web", owner: "acme" }, success: true };
const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

const mocks = vi.hoisted(() => {
  const filter = (path: string[]) => ({ pathFilter: () => ({ queryKey: [path] }) });

  return {
    createFn: vi.fn(),
    dashboardStats: filter(["analytics", "getDashboardStats"]),
    deleteAllFn: vi.fn(),
    deleteByOwnerFn: vi.fn(),
    deleteRepoFn: vi.fn(),
    errorMessage: vi.fn((error: unknown) =>
      error instanceof Error ? error.message : "errors.generic",
    ),
    getAll: filter(["repo", "getAll"]),
    getOnboardingState: filter(["user", "getOnboardingState"]),
    getSlim: filter(["repo", "getSlim"]),
    push: vi.fn(),
    toast: { error: vi.fn(), success: vi.fn() },
    track: vi.fn(),
    translate: vi.fn(),
    useTranslations: vi.fn(),
  };
});

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    analytics: { getDashboardStats: mocks.dashboardStats },
    repo: {
      create: {
        mutationOptions: (options: Record<string, unknown> = {}) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.createFn(input),
        }),
      },
      delete: {
        mutationOptions: (options: Record<string, unknown> = {}) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.deleteRepoFn(input),
        }),
      },
      deleteAll: {
        mutationOptions: (options: Record<string, unknown> = {}) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.deleteAllFn(input),
        }),
      },
      deleteByOwner: {
        mutationOptions: (options: Record<string, unknown> = {}) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.deleteByOwnerFn(input),
        }),
      },
      getAll: mocks.getAll,
      getSlim: mocks.getSlim,
    },
    user: { getOnboardingState: mocks.getOnboardingState },
  }),
}));

vi.mock("@/shared/i18n/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("@/shared/i18n/use-error-message", () => ({
  useErrorMessage: () => mocks.errorMessage,
}));

vi.mock("@/shared/lib/posthog-client", () => ({
  trackClientEvent: mocks.track,
}));

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    mocks.useTranslations(namespace);

    return (key: string, params?: Record<string, unknown>) => {
      mocks.translate(key, params);

      return key;
    };
  },
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

const INVALIDATED_KEYS = [
  [["repo", "getAll"]],
  [["repo", "getSlim"]],
  [["analytics", "getDashboardStats"]],
  [["user", "getOnboardingState"]],
];

function renderActions() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  const invalidate = vi.spyOn(client, "invalidateQueries").mockResolvedValue(undefined);
  const view = renderHook(() => useRepoActions(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });

  return { client, invalidate, ...view };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

describe("useRepoActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createFn.mockResolvedValue(CREATE_RESULT);
    mocks.deleteAllFn.mockResolvedValue({ success: true });
    mocks.deleteByOwnerFn.mockResolvedValue({ count: 3, success: true });
    mocks.deleteRepoFn.mockResolvedValue({ success: true });
  });

  it("reads the Dashboard namespace and starts every mutation idle", () => {
    const { result } = renderActions();

    expect(mocks.useTranslations).toHaveBeenCalledWith("Dashboard");
    expect(result.current.create.isPending).toBe(false);
    expect(result.current.deleteAll.isPending).toBe(false);
    expect(result.current.deleteByOwner.isPending).toBe(false);
    expect(result.current.deleteRepo.isPending).toBe(false);
  });

  it("adds a repo, toasts a view action, refreshes every list and tracks the event", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.create.mutateAsync(CREATE_INPUT);
    });

    expect(mocks.createFn).toHaveBeenCalledWith(CREATE_INPUT);
    expect(mocks.toast.success).toHaveBeenCalledWith("repo_added_toast_success", {
      action: { label: "view", onClick: expect.any(Function) },
    });
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual(INVALIDATED_KEYS);
    expect(mocks.track).toHaveBeenCalledWith("repo_added");

    const options = mocks.toast.success.mock.calls[0]?.[1] as {
      action: { onClick: () => void };
    };
    options.action.onClick();

    expect(mocks.push).toHaveBeenCalledWith("/dashboard/repo/acme/web");
  });

  it("deletes every repo and reports the danger-zone copy", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.deleteAll.mutateAsync(undefined);
    });

    expect(mocks.toast.success).toHaveBeenCalledWith(
      "settings_danger_delete_all_repos_toast_success",
    );
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual(INVALIDATED_KEYS);
    expect(mocks.track).toHaveBeenCalledWith("all_repos_deleted");
  });

  it("deletes a single repo by id without a confirmation payload", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.deleteRepo.mutateAsync({ id: REPO_ID });
    });

    expect(mocks.deleteRepoFn).toHaveBeenCalledWith({ id: REPO_ID });
    expect(mocks.toast.success).toHaveBeenCalledWith("settings_danger_delete_repo_toast_success");
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual(INVALIDATED_KEYS);
    expect(mocks.track).toHaveBeenCalledWith("repo_deleted");
  });

  it("deletes every repo of one owner and interpolates the count into the toast", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.deleteByOwner.mutateAsync({ owner: "acme" });
    });

    expect(mocks.deleteByOwnerFn).toHaveBeenCalledWith({ owner: "acme" });
    expect(mocks.translate).toHaveBeenCalledWith(
      "settings_danger_delete_repos_by_owner_toast_success",
      { count: 3, owner: "acme" },
    );
    expect(mocks.toast.success).toHaveBeenCalledWith(
      "settings_danger_delete_repos_by_owner_toast_success",
    );
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual(INVALIDATED_KEYS);
    expect(mocks.track).toHaveBeenCalledWith("repos_by_owner_deleted");
  });

  it("invalidates all four cache paths when invalidate is called directly", () => {
    const { invalidate, result } = renderActions();

    act(() => {
      result.current.invalidate();
    });

    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual(INVALIDATED_KEYS);
  });

  it("surfaces the translated error on every mutation and leaves the cache untouched", async () => {
    const failure = new Error("repo service unavailable");

    mocks.createFn.mockRejectedValue(failure);
    mocks.deleteAllFn.mockRejectedValue(failure);
    mocks.deleteByOwnerFn.mockRejectedValue(failure);
    mocks.deleteRepoFn.mockRejectedValue(failure);

    const { invalidate, result } = renderActions();

    const errors: unknown[] = [];
    await act(async () => {
      errors.push(await rejectionOf(result.current.create.mutateAsync(CREATE_INPUT)));
      errors.push(await rejectionOf(result.current.deleteAll.mutateAsync(undefined)));
      errors.push(await rejectionOf(result.current.deleteByOwner.mutateAsync({ owner: "acme" })));
      errors.push(await rejectionOf(result.current.deleteRepo.mutateAsync({ id: REPO_ID })));
    });

    expect(errors).toEqual([failure, failure, failure, failure]);
    expect(mocks.errorMessage).toHaveBeenCalledTimes(4);
    expect(mocks.toast.error).toHaveBeenCalledTimes(4);
    expect(mocks.toast.error).toHaveBeenCalledWith("repo service unavailable");
    expect(invalidate).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it("reports pending while a create is in flight", async () => {
    let resolve!: (value: typeof CREATE_RESULT) => void;
    mocks.createFn.mockReturnValue(
      new Promise<typeof CREATE_RESULT>((res) => {
        resolve = res;
      }),
    );

    const { result } = renderActions();

    act(() => {
      void result.current.create.mutateAsync(CREATE_INPUT);
    });

    await waitFor(() => expect(result.current.create.isPending).toBe(true));

    await act(async () => {
      resolve(CREATE_RESULT);
    });

    await waitFor(() => expect(result.current.create.isPending).toBe(false));
  });
});
