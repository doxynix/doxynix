// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useGithubOAuth } from "./use-github-oauth";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  signIn: vi.fn(),
  toast: { error: vi.fn() },
  track: vi.fn(),
  useTranslations: vi.fn(),
}));

vi.mock("@/shared/lib/auth-client", () => ({
  authClient: { signIn: { social: mocks.signIn } },
}));

vi.mock("@/shared/i18n/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));

vi.mock("@/shared/lib/posthog-client", () => ({
  trackClientEvent: mocks.track,
}));

vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    mocks.useTranslations(namespace);
    return (key: string) => key;
  },
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, reject, resolve };
}

describe("useGithubOAuth", () => {
  beforeEach(() => {
    mocks.refresh.mockReset();
    mocks.signIn.mockReset();
    mocks.toast.error.mockReset();
    mocks.track.mockReset();
    mocks.useTranslations.mockReset();
  });

  it("starts idle and reads the Welcome translation namespace", () => {
    const { result } = renderHook(() => useGithubOAuth());

    expect(result.current.isLoading).toBe(false);
    expect(mocks.useTranslations).toHaveBeenCalledWith("Welcome");
  });

  it("asks GitHub for a /welcome callback and refreshes the session", async () => {
    mocks.signIn.mockResolvedValue({ data: {}, error: null });
    const { result } = renderHook(() => useGithubOAuth());

    await act(async () => {
      result.current.signIn();
    });

    expect(mocks.signIn).toHaveBeenCalledWith({ callbackURL: "/welcome", provider: "github" });
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.toast.error).not.toHaveBeenCalled();
    expect(mocks.track).toHaveBeenCalledWith("github_oauth_started");
    expect(result.current.isLoading).toBe(false);
  });

  it("reports loading while the provider request is in flight", async () => {
    const request = deferred<{ data: unknown; error: null }>();
    mocks.signIn.mockReturnValue(request.promise);
    const { result } = renderHook(() => useGithubOAuth());

    act(() => {
      result.current.signIn();
    });
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      request.resolve({ data: {}, error: null });
    });

    expect(result.current.isLoading).toBe(false);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("shows the translated error and allows a retry when the provider refuses", async () => {
    mocks.signIn.mockResolvedValueOnce({ data: null, error: { message: "denied" } });
    const { result } = renderHook(() => useGithubOAuth());

    await act(async () => {
      result.current.signIn();
    });

    expect(mocks.toast.error).toHaveBeenCalledWith("github_error");
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.track).toHaveBeenCalledWith("github_oauth_failed");
    expect(result.current.isLoading).toBe(false);

    mocks.signIn.mockResolvedValueOnce({ data: {}, error: null });
    await act(async () => {
      result.current.signIn();
    });

    expect(mocks.signIn).toHaveBeenCalledTimes(2);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("shows the translated error when the request rejects", async () => {
    mocks.signIn.mockRejectedValue(new Error("network down"));
    const { result } = renderHook(() => useGithubOAuth());

    await act(async () => {
      result.current.signIn();
    });

    expect(mocks.toast.error).toHaveBeenCalledWith("github_error");
    expect(mocks.track).toHaveBeenCalledWith("github_oauth_failed");
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);
  });
});
