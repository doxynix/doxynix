// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAgentSessionActions } from "./use-agent-session-actions";

const mocks = vi.hoisted(() => ({
  deleteSessionFn: vi.fn(),
  errorMessage: vi.fn((error: unknown) =>
    error instanceof Error ? error.message : "errors.generic",
  ),
  listSessions: { pathFilter: () => ({ queryKey: [["agent", "listSessions"]] }) },
  toast: { error: vi.fn(), success: vi.fn() },
  translate: vi.fn(),
  updateSessionFn: vi.fn(),
  useTranslations: vi.fn(),
}));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    agent: {
      deleteSession: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.deleteSessionFn(input),
        }),
      },
      listSessions: mocks.listSessions,
      updateSession: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.updateSessionFn(input),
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

const SESSION_INPUT = { sessionId: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d" };

function renderActions() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const view = renderHook(() => useAgentSessionActions(), {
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

describe("useAgentSessionActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.deleteSessionFn.mockResolvedValue({ success: true });
    mocks.updateSessionFn.mockResolvedValue({ success: true });
  });

  it("reads the Agent namespace and starts both mutations idle", () => {
    const { result } = renderActions();

    expect(mocks.useTranslations).toHaveBeenCalledWith("Agent");
    expect(result.current.remove.isPending).toBe(false);
    expect(result.current.update.isPending).toBe(false);
  });

  it("renames a session and refreshes the session list", async () => {
    const { invalidate, result } = renderActions();
    const input = { sessionId: SESSION_INPUT.sessionId, title: "Quarterly review" };

    await act(async () => {
      await result.current.update.mutateAsync(input);
    });

    expect(mocks.updateSessionFn).toHaveBeenCalledWith(input);
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["agent", "listSessions"]],
    ]);
    expect(mocks.toast.success).toHaveBeenCalledWith("chat_renamed_toast");
  });

  it("deletes a session and refreshes the session list", async () => {
    const { invalidate, result } = renderActions();

    await act(async () => {
      await result.current.remove.mutateAsync(SESSION_INPUT);
    });

    expect(mocks.deleteSessionFn).toHaveBeenCalledWith(SESSION_INPUT);
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      [["agent", "listSessions"]],
    ]);
    expect(mocks.toast.success).toHaveBeenCalledWith("chat_deleted_toast");
  });

  it("surfaces the translated error without invalidating when renaming fails", async () => {
    const failure = new Error("session not found");
    mocks.updateSessionFn.mockRejectedValue(failure);

    const { invalidate, result } = renderActions();
    const error = await rejectionOf(result.current.update.mutateAsync(SESSION_INPUT as never));

    expect(error).toBe(failure);
    expect(mocks.errorMessage).toHaveBeenCalledWith(failure);
    expect(mocks.toast.error).toHaveBeenCalledWith("session not found");
    expect(mocks.toast.success).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("surfaces the translated error without invalidating when deleting fails", async () => {
    const failure = new Error("agent unavailable");
    mocks.deleteSessionFn.mockRejectedValue(failure);

    const { invalidate, result } = renderActions();
    const error = await rejectionOf(result.current.remove.mutateAsync(SESSION_INPUT));

    expect(error).toBe(failure);
    expect(mocks.errorMessage).toHaveBeenCalledWith(failure);
    expect(mocks.toast.error).toHaveBeenCalledWith("agent unavailable");
    expect(invalidate).not.toHaveBeenCalled();
  });
});
