// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useMemberActions } from "./use-member-actions";

const mocks = vi.hoisted(() => {
  const filter = (path: string[]) => ({ pathFilter: () => ({ queryKey: [path] }) });

  return {
    addFn: vi.fn(),
    errorMessage: vi.fn((error: unknown) =>
      error instanceof Error ? error.message : "errors.generic",
    ),
    members: filter(["workspace", "members"]),
    myWorkspaces: filter(["workspace", "myWorkspaces"]),
    removeFn: vi.fn(),
    toast: { error: vi.fn(), success: vi.fn() },
    translate: vi.fn(),
    useTranslations: vi.fn(),
  };
});

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    workspace: {
      addMember: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.addFn(input),
        }),
      },
      members: mocks.members,
      myWorkspaces: mocks.myWorkspaces,
      removeMember: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.removeFn(input),
        }),
      },
    },
  }),
}));

vi.mock("@/shared/i18n/use-error-message", () => ({
  useErrorMessage: () => mocks.errorMessage,
}));

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    mocks.useTranslations(namespace);
    return (key: string) => key;
  },
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

const ADD_INPUT = { email: "new-teammate@acme.test" };
const REMOVE_INPUT = { userId: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d" };

function renderActions() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const view = renderHook(() => useMemberActions(), {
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

describe("useMemberActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.addFn.mockResolvedValue({ email: ADD_INPUT.email });
    mocks.removeFn.mockResolvedValue({ success: true });
  });

  it("reads the Dashboard namespace and starts both mutations idle", () => {
    const { result } = renderActions();

    expect(mocks.useTranslations).toHaveBeenCalledWith("Dashboard");
    expect(result.current.add.isPending).toBe(false);
    expect(result.current.remove.isPending).toBe(false);
  });

  it("adds a member by email, toasts and refreshes the members and the workspace switcher", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.add.mutateAsync(ADD_INPUT);
    });

    expect(mocks.addFn).toHaveBeenCalledWith(ADD_INPUT);
    expect(mocks.toast.success).toHaveBeenCalledWith("settings_members_added_toast");
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["workspace", "members"]],
      [["workspace", "myWorkspaces"]],
    ]);
  });

  it("removes a member by user id, toasts and refreshes the same two caches", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.remove.mutateAsync(REMOVE_INPUT);
    });

    expect(mocks.removeFn).toHaveBeenCalledWith(REMOVE_INPUT);
    expect(mocks.toast.success).toHaveBeenCalledWith("settings_members_removed_toast");
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["workspace", "members"]],
      [["workspace", "myWorkspaces"]],
    ]);
  });

  it("surfaces the translated error and skips invalidation when adding fails", async () => {
    const failure = new Error("member rate limited");
    mocks.addFn.mockRejectedValue(failure);

    const { invalidate, result } = renderActions();
    const error = await rejectionOf(result.current.add.mutateAsync(ADD_INPUT));

    expect(error).toBe(failure);
    expect(mocks.errorMessage).toHaveBeenCalledWith(failure);
    expect(mocks.toast.error).toHaveBeenCalledWith("member rate limited");
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("surfaces the translated error and skips invalidation when removing fails", async () => {
    const failure = new Error("last owner cannot be removed");
    mocks.removeFn.mockRejectedValue(failure);

    const { invalidate, result } = renderActions();
    const error = await rejectionOf(result.current.remove.mutateAsync(REMOVE_INPUT));

    expect(error).toBe(failure);
    expect(mocks.errorMessage).toHaveBeenCalledWith(failure);
    expect(mocks.toast.error).toHaveBeenCalledWith("last owner cannot be removed");
    expect(invalidate).not.toHaveBeenCalled();
  });
});
