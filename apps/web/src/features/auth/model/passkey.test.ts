// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useLastUsedLoginMethod, usePasskeyAutofill } from "./passkey";

const TARGET = "/dashboard";
const NEXT_TARGET = "/settings";

const mocks = vi.hoisted(() => ({
  getLastUsedLoginMethod: vi.fn(),
  passkey: vi.fn(),
  router: { replace: vi.fn() },
  track: vi.fn(),
}));

vi.mock("@/shared/i18n/navigation", () => ({ useRouter: () => mocks.router }));

vi.mock("@/shared/lib/auth-client", () => ({
  authClient: {
    getLastUsedLoginMethod: mocks.getLastUsedLoginMethod,
    signIn: { passkey: mocks.passkey },
  },
}));

vi.mock("@/shared/lib/posthog-client", () => ({ trackClientEvent: mocks.track }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

async function mountAutofill(target = TARGET) {
  const view = renderHook(
    ({ currentTarget }: { currentTarget: string }) => usePasskeyAutofill(currentTarget),
    {
      initialProps: { currentTarget: target },
    },
  );

  await act(async () => {
    await Promise.resolve();
  });

  return view;
}

describe("useLastUsedLoginMethod", () => {
  beforeEach(() => {
    mocks.getLastUsedLoginMethod.mockReset();
  });

  it("returns the method the auth client reports", () => {
    mocks.getLastUsedLoginMethod.mockReturnValue("magic-link");

    const { result } = renderHook(() => useLastUsedLoginMethod());

    expect(result.current).toBe("magic-link");
  });

  it("returns null when no login was recorded yet", () => {
    mocks.getLastUsedLoginMethod.mockReturnValue(null);

    const { result } = renderHook(() => useLastUsedLoginMethod());

    expect(result.current).toBeNull();
  });
});

describe("usePasskeyAutofill", () => {
  beforeEach(() => {
    mocks.passkey.mockReset();
    mocks.passkey.mockResolvedValue({ data: null, error: null });
    mocks.router.replace.mockReset();
    mocks.track.mockReset();
  });

  it("arms one autofill attempt when the field mounts", async () => {
    await mountAutofill();

    expect(mocks.passkey).toHaveBeenCalledTimes(1);
    expect(mocks.passkey).toHaveBeenCalledWith({ autoFill: true });
    expect(mocks.track).toHaveBeenCalledWith("sign_in_attempted", { provider: "passkey" });
    expect(mocks.router.replace).toHaveBeenCalledWith(TARGET);
  });

  it("follows the target after a successful sign-in", async () => {
    const { result } = await mountAutofill();

    expect(mocks.track).toHaveBeenCalledWith("sign_in_attempted", { provider: "passkey" });
    expect(mocks.router.replace).toHaveBeenCalledWith(TARGET);
    expect(result.current.arm).toBeTypeOf("function");
  });

  // breaks when: the resolved { error } is ignored, so a dismissed prompt is reported as a sign-in.
  it("ignores a returned error without tracking or redirecting", async () => {
    mocks.passkey.mockResolvedValue({ data: null, error: { message: "no credential" } });

    await mountAutofill();

    expect(mocks.track).not.toHaveBeenCalled();
    expect(mocks.router.replace).not.toHaveBeenCalled();
  });

  it("swallows a rejected prompt so an unsupported browser is not an error", async () => {
    mocks.passkey.mockRejectedValue(new Error("WebAuthn is not supported in this browser"));

    await mountAutofill();

    expect(mocks.track).not.toHaveBeenCalled();
    expect(mocks.router.replace).not.toHaveBeenCalled();
  });

  it("re-arms after a dismissed prompt", async () => {
    mocks.passkey.mockRejectedValueOnce(
      new Error("The operation either timed out or was not allowed."),
    );
    const { result } = await mountAutofill();

    expect(mocks.passkey).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.arm();
    });

    expect(mocks.passkey).toHaveBeenCalledTimes(2);
    expect(mocks.router.replace).toHaveBeenCalledTimes(1);
  });

  it("does not stack a second attempt over one that is still in flight", async () => {
    const request = deferred<{ data: null; error: null }>();
    mocks.passkey.mockReturnValue(request.promise);
    const { result } = await mountAutofill();

    act(() => {
      result.current.arm();
    });

    expect(mocks.passkey).toHaveBeenCalledTimes(1);

    await act(async () => {
      request.resolve({ data: null, error: null });
      await request.promise;
    });
    await act(async () => {
      result.current.arm();
    });

    expect(mocks.passkey).toHaveBeenCalledTimes(2);
  });

  it("uses the newest target when the route changes while an attempt was pending", async () => {
    const request = deferred<{ data: null; error: null }>();
    mocks.passkey.mockReturnValue(request.promise);
    const { result, rerender } = await mountAutofill();

    rerender({ currentTarget: NEXT_TARGET });

    await act(async () => {
      request.resolve({ data: null, error: null });
      await request.promise;
    });
    await act(async () => {
      result.current.arm();
    });

    expect(mocks.router.replace.mock.calls).toEqual([[TARGET], [NEXT_TARGET]]);
  });
});
