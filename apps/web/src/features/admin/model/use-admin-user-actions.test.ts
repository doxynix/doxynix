// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAdminUserActions } from "./use-admin-user-actions";

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

const mocks = vi.hoisted(() => {
  const filter = (path: string[]) => ({ pathFilter: () => ({ queryKey: [path] }) });

  return {
    deleteUserFn: vi.fn(),
    errorMessage: vi.fn((error: unknown) =>
      error instanceof Error ? error.message : "errors.generic",
    ),
    list: filter(["adminUser", "list"]),
    listSessions: filter(["adminUser", "listSessions"]),
    revokeSessionFn: vi.fn(),
    setBannedFn: vi.fn(),
    setRoleFn: vi.fn(),
    toast: { error: vi.fn(), success: vi.fn() },
    translate: vi.fn(),
    useTranslations: vi.fn(),
  };
});

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    adminUser: {
      deleteUser: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.deleteUserFn(input),
        }),
      },
      list: mocks.list,
      listSessions: mocks.listSessions,
      revokeSession: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.revokeSessionFn(input),
        }),
      },
      setBanned: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.setBannedFn(input),
        }),
      },
      setRole: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.setRoleFn(input),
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
    return (key: string, params?: Record<string, unknown>) => {
      mocks.translate(key, params);
      return key;
    };
  },
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

function renderActions() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const view = renderHook(() => useAdminUserActions(), {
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

describe("useAdminUserActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.deleteUserFn.mockResolvedValue({ success: true });
    mocks.revokeSessionFn.mockResolvedValue({ success: true });
    mocks.setBannedFn.mockResolvedValue({ user: { banned: true, id: USER_ID, name: "Ada" } });
    mocks.setRoleFn.mockResolvedValue({ user: { banned: false, id: USER_ID, name: "Ada" } });
  });

  it("reads the AdminUsers namespace and starts every mutation idle", () => {
    const { result } = renderActions();

    expect(mocks.useTranslations).toHaveBeenCalledWith("AdminUsers");
    expect(result.current.deleteUser.isPending).toBe(false);
    expect(result.current.revokeSession.isPending).toBe(false);
    expect(result.current.setBanned.isPending).toBe(false);
    expect(result.current.setRole.isPending).toBe(false);
  });

  it("revokes a session and refreshes only that user's session list", async () => {
    const { invalidate, result } = renderActions();
    const input = { sessionId: "session-1" };

    await act(async () => {
      await result.current.revokeSession.mutateAsync(input);
    });

    expect(mocks.revokeSessionFn).toHaveBeenCalledWith(input);
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["adminUser", "listSessions"]],
    ]);
    expect(mocks.toast.success).toHaveBeenCalledWith("toast_session_revoked");
  });

  it("updates a role, names the user in the toast and refreshes the list", async () => {
    const { invalidate, result } = renderActions();
    const input = { id: USER_ID, role: "ADMIN" };

    await act(async () => {
      await result.current.setRole.mutateAsync(input as never);
    });

    expect(mocks.setRoleFn).toHaveBeenCalledWith(input);
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["adminUser", "list"]],
    ]);
    expect(mocks.translate).toHaveBeenCalledWith("toast_role_updated", { name: "Ada" });
  });

  it("falls back to the user id when a role change returns no name", async () => {
    mocks.setRoleFn.mockResolvedValue({ user: { banned: false, id: USER_ID, name: null } });
    const { result } = renderActions();

    await act(async () => {
      await result.current.setRole.mutateAsync({ id: USER_ID, role: "ADMIN" } as never);
    });

    expect(mocks.translate).toHaveBeenCalledWith("toast_role_updated", { name: USER_ID });
  });

  it("uses the banned copy when the response marks the user banned", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.setBanned.mutateAsync({ banned: true, id: USER_ID });
    });

    expect(mocks.setBannedFn).toHaveBeenCalledWith({ banned: true, id: USER_ID });
    expect(mocks.toast.success).toHaveBeenCalledWith("toast_banned");
    expect(mocks.toast.success).not.toHaveBeenCalledWith("toast_unbanned");
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["adminUser", "list"]],
    ]);
  });

  it("uses the unbanned copy when the response lifts the ban", async () => {
    mocks.setBannedFn.mockResolvedValue({ user: { banned: false, id: USER_ID, name: "Ada" } });
    const { result } = renderActions();

    await act(async () => {
      await result.current.setBanned.mutateAsync({ banned: false, id: USER_ID });
    });

    expect(mocks.toast.success).toHaveBeenCalledWith("toast_unbanned");
    expect(mocks.toast.success).not.toHaveBeenCalledWith("toast_banned");
  });

  it("deletes a user, toasts and refreshes the list", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.deleteUser.mutateAsync({ id: USER_ID });
    });

    expect(mocks.deleteUserFn).toHaveBeenCalledWith({ id: USER_ID });
    expect(mocks.toast.success).toHaveBeenCalledWith("toast_deleted");
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["adminUser", "list"]],
    ]);
  });

  it("surfaces the translated error without touching the cache when an action fails", async () => {
    const failure = new Error("admin rights required");
    mocks.deleteUserFn.mockRejectedValue(failure);

    const { invalidate, result } = renderActions();
    const error = await rejectionOf(result.current.deleteUser.mutateAsync({ id: USER_ID }));

    expect(error).toBe(failure);
    expect(mocks.errorMessage).toHaveBeenCalledWith(failure);
    expect(mocks.toast.error).toHaveBeenCalledWith("admin rights required");
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });
});
