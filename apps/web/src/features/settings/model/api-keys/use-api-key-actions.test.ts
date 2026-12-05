// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useApiKeyActions } from "./use-api-key-actions";

const mocks = vi.hoisted(() => {
  const filter = (path: string[]) => ({ pathFilter: () => ({ queryKey: [path] }) });

  return {
    createFn: vi.fn(),
    errorMessage: vi.fn((error: unknown) =>
      error instanceof Error ? error.message : "errors.generic",
    ),
    list: filter(["apikey", "list"]),
    listArchived: filter(["apikey", "listArchived"]),
    revokeFn: vi.fn(),
    rotateFn: vi.fn(),
    toast: { error: vi.fn(), success: vi.fn() },
    track: vi.fn(),
    translate: vi.fn(),
    updateFn: vi.fn(),
    useTranslations: vi.fn(),
  };
});

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    apikey: {
      create: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.createFn(input),
        }),
      },
      list: mocks.list,
      listArchived: mocks.listArchived,
      revoke: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.revokeFn(input),
        }),
      },
      rotate: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.rotateFn(input),
        }),
      },
      update: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.updateFn(input),
        }),
      },
    },
  }),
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

const CREATE_INPUT = { expiresAt: null, name: "ci", scopes: ["full"] };
const KEY_ID = { id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d" };

function renderActions() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const view = renderHook(() => useApiKeyActions(), {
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

describe("useApiKeyActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createFn.mockResolvedValue({ key: "dxnx_created" });
    mocks.revokeFn.mockResolvedValue({ success: true });
    mocks.rotateFn.mockResolvedValue({
      gracePeriodDays: 7,
      id: KEY_ID.id,
      key: "dxnx_rotated",
    });
    mocks.updateFn.mockResolvedValue({ success: true });
  });

  it("reads the Dashboard namespace and starts every mutation idle", () => {
    const { result } = renderActions();

    expect(mocks.useTranslations).toHaveBeenCalledWith("Dashboard");
    expect(result.current.create.isPending).toBe(false);
    expect(result.current.revoke.isPending).toBe(false);
    expect(result.current.rotate.isPending).toBe(false);
    expect(result.current.update.isPending).toBe(false);
  });

  it("creates a key, toasts, invalidates both lists and tracks the event", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.create.mutateAsync(CREATE_INPUT as never);
    });

    expect(mocks.createFn).toHaveBeenCalledWith(CREATE_INPUT);
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["apikey", "list"]],
      [["apikey", "listArchived"]],
    ]);
    expect(mocks.toast.success).toHaveBeenCalledWith("settings_api_keys_created_toast_success");
    expect(mocks.track).toHaveBeenCalledWith("api_key_created");
  });

  it("revokes a key with its id and reports the revoked copy", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.revoke.mutateAsync(KEY_ID);
    });

    expect(mocks.revokeFn).toHaveBeenCalledWith(KEY_ID);
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["apikey", "list"]],
      [["apikey", "listArchived"]],
    ]);
    expect(mocks.toast.success).toHaveBeenCalledWith("settings_api_keys_revoked_toast_success");
    expect(mocks.track).toHaveBeenCalledWith("api_key_revoked");
  });

  it("interpolates the grace period into the rotated toast", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.rotate.mutateAsync(KEY_ID);
    });

    expect(mocks.rotateFn).toHaveBeenCalledWith(KEY_ID);
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["apikey", "list"]],
      [["apikey", "listArchived"]],
    ]);
    expect(mocks.translate).toHaveBeenCalledWith("settings_api_keys_rotated_toast_success", {
      days: 7,
    });
    expect(mocks.toast.success).toHaveBeenCalledWith("settings_api_keys_rotated_toast_success");
    expect(mocks.track).toHaveBeenCalledWith("api_key_rotated");
  });

  it("updates a key without emitting an analytics event", async () => {
    const { invalidate, result } = renderActions();
    const input = { id: KEY_ID.id, name: "renamed" };

    await act(async () => {
      await result.current.update.mutateAsync(input);
    });

    expect(mocks.updateFn).toHaveBeenCalledWith(input);
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["apikey", "list"]],
      [["apikey", "listArchived"]],
    ]);
    expect(mocks.toast.success).toHaveBeenCalledWith("settings_api_keys_updated_toast_success");
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it("surfaces the translated error on every mutation and leaves the cache to the server", async () => {
    const failure = new Error("api key service unavailable");

    mocks.createFn.mockRejectedValue(failure);
    mocks.revokeFn.mockRejectedValue(failure);
    mocks.rotateFn.mockRejectedValue(failure);
    mocks.updateFn.mockRejectedValue(failure);

    const { invalidate, result } = renderActions();

    const errors: unknown[] = [];
    await act(async () => {
      errors.push(await rejectionOf(result.current.create.mutateAsync(CREATE_INPUT as never)));
      errors.push(await rejectionOf(result.current.revoke.mutateAsync(KEY_ID)));
      errors.push(await rejectionOf(result.current.rotate.mutateAsync(KEY_ID)));
      errors.push(await rejectionOf(result.current.update.mutateAsync(KEY_ID as never)));
    });

    expect(errors).toEqual([failure, failure, failure, failure]);
    expect(mocks.errorMessage).toHaveBeenCalledTimes(4);
    expect(mocks.toast.error).toHaveBeenCalledTimes(4);
    expect(mocks.toast.error).toHaveBeenCalledWith("api key service unavailable");
    expect(invalidate).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
  });

  it("reports pending while a create is in flight", async () => {
    let resolve!: (value: { key: string }) => void;
    mocks.createFn.mockReturnValue(
      new Promise<{ key: string }>((res) => {
        resolve = res;
      }),
    );

    const { result } = renderActions();

    act(() => {
      void result.current.create.mutateAsync(CREATE_INPUT as never);
    });

    await waitFor(() => expect(result.current.create.isPending).toBe(true));

    await act(async () => {
      resolve({ key: "dxnx_created" });
    });

    await waitFor(() => expect(result.current.create.isPending).toBe(false));
  });
});
