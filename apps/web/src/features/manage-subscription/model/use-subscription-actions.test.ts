// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSubscriptionActions } from "./use-subscription-actions";

const CHECKOUT_URL = "https://checkout.stripe.test/c/pay/cs_test_123";
const PORTAL_URL = "https://billing.stripe.test/p/session/bps_test_123";

const mocks = vi.hoisted(() => ({
  assign: vi.fn(),
  createCheckoutFn: vi.fn(),
  createPortalSessionFn: vi.fn(),
}));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    billing: {
      createCheckout: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.createCheckoutFn(input),
        }),
      },
      createPortalSession: {
        mutationOptions: (options: Record<string, unknown>) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.createPortalSessionFn(input),
        }),
      },
    },
  }),
}));

function renderActions() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });

  const view = renderHook(() => useSubscriptionActions(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });

  return { client, ...view };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

describe("useSubscriptionActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createCheckoutFn.mockResolvedValue({ url: CHECKOUT_URL });
    mocks.createPortalSessionFn.mockResolvedValue({ url: PORTAL_URL });
    vi.stubGlobal("location", { assign: mocks.assign, href: "https://app.test/billing" });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts both actions idle", () => {
    const { result } = renderActions();

    expect(result.current.checkout.isPending).toBe(false);
    expect(result.current.portal.isPending).toBe(false);
  });

  it("sends the plan to createCheckout and navigates to the hosted page", async () => {
    const { result } = renderActions();
    const input = { plan: "PRO" };

    await act(async () => {
      await result.current.checkout.mutateAsync(input as never);
    });

    expect(mocks.createCheckoutFn).toHaveBeenCalledWith(input);
    expect(mocks.assign).toHaveBeenCalledWith(CHECKOUT_URL);
  });

  it("does not navigate when checkout answers a null url", async () => {
    mocks.createCheckoutFn.mockResolvedValue({ url: null });
    const { result } = renderActions();

    await act(async () => {
      await result.current.checkout.mutateAsync({ plan: "PRO" } as never);
    });

    expect(mocks.assign).not.toHaveBeenCalled();
  });

  it("opens the billing portal from createPortalSession", async () => {
    const { result } = renderActions();

    await act(async () => {
      await result.current.portal.mutateAsync(undefined as never);
    });

    expect(mocks.createPortalSessionFn).toHaveBeenCalledWith(undefined);
    expect(mocks.assign).toHaveBeenCalledWith(PORTAL_URL);
  });

  it("leaves the user in place when checkout fails", async () => {
    const failure = new Error("already subscribed");
    mocks.createCheckoutFn.mockRejectedValue(failure);
    const { result } = renderActions();

    const error = await rejectionOf(result.current.checkout.mutateAsync({ plan: "PRO" } as never));

    expect(error).toBe(failure);
    expect(mocks.assign).not.toHaveBeenCalled();
  });
});
