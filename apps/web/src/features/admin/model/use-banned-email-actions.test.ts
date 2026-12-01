// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useBannedEmailActions } from "./use-banned-email-actions";

const ENTRY = {
  createdAt: new Date("2026-01-01T00:00:00Z"),
  email: "spam@acme.test",
  id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d",
  reason: null,
};

const mocks = vi.hoisted(() => ({
  createFn: vi.fn(),
  errorMessage: vi.fn((error: unknown) =>
    error instanceof Error ? error.message : "errors.generic",
  ),
  list: { pathFilter: () => ({ queryKey: [["bannedEmail", "list"]] }) },
  removeFn: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
  translate: vi.fn(),
  useTranslations: vi.fn(),
}));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    bannedEmail: {
      create: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.createFn(input),
        }),
      },
      list: mocks.list,
      remove: {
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
    return (key: string, params?: Record<string, unknown>) => {
      mocks.translate(key, params);
      return key;
    };
  },
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

const CREATE_INPUT = { email: ENTRY.email, reason: "abuse" };

function renderActions() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const view = renderHook(() => useBannedEmailActions(), {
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

describe("useBannedEmailActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createFn.mockResolvedValue(ENTRY);
    mocks.removeFn.mockResolvedValue({ success: true });
  });

  it("reads the AdminBannedEmails namespace and starts both mutations idle", () => {
    const { result } = renderActions();

    expect(mocks.useTranslations).toHaveBeenCalledWith("AdminBannedEmails");
    expect(result.current.create.isPending).toBe(false);
    expect(result.current.remove.isPending).toBe(false);
  });

  it("bans an address, names it in the toast and refreshes the list", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.create.mutateAsync(CREATE_INPUT as never);
    });

    expect(mocks.createFn).toHaveBeenCalledWith(CREATE_INPUT);
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["bannedEmail", "list"]],
    ]);
    expect(mocks.translate).toHaveBeenCalledWith("toast_created", { email: ENTRY.email });
    expect(mocks.toast.success).toHaveBeenCalledWith("toast_created");
  });

  it("lifts a ban by id and refreshes the list", async () => {
    const { invalidate, result } = renderActions();
    const input = { id: ENTRY.id };

    await act(async () => {
      await result.current.remove.mutateAsync(input);
    });

    expect(mocks.removeFn).toHaveBeenCalledWith(input);
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["bannedEmail", "list"]],
    ]);
    expect(mocks.toast.success).toHaveBeenCalledWith("toast_removed");
  });

  it("surfaces the translated error without invalidating when the create is rejected", async () => {
    const failure = new Error("moderator role required");
    mocks.createFn.mockRejectedValue(failure);

    const { invalidate, result } = renderActions();
    const error = await rejectionOf(result.current.create.mutateAsync(CREATE_INPUT as never));

    expect(error).toBe(failure);
    expect(mocks.errorMessage).toHaveBeenCalledWith(failure);
    expect(mocks.toast.error).toHaveBeenCalledWith("moderator role required");
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });
});
