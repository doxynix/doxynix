// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useGithubInstall } from "./use-github-install";

const INSTALL_URL = "https://github.com/apps/doxynix/installations/new";

const mocks = vi.hoisted(() => ({
  assign: vi.fn(),
  errorMessage: vi.fn((error: unknown) =>
    error instanceof Error ? error.message : "error-message",
  ),
  getInstallUrl: vi.fn(),
  toast: { error: vi.fn() },
  track: vi.fn(),
}));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    githubApp: {
      getGithubInstallUrl: {
        queryOptions: (_input: unknown, options: { enabled?: boolean } = {}) => ({
          ...options,
          queryFn: () => mocks.getInstallUrl(),
          queryKey: ["github-app", "install-url"],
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

vi.mock("sonner", () => ({ toast: mocks.toast }));

function renderInstall() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return renderHook(() => useGithubInstall(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, reject, resolve };
}

describe("useGithubInstall", () => {
  beforeEach(() => {
    mocks.assign.mockReset();
    mocks.errorMessage.mockClear();
    mocks.getInstallUrl.mockReset();
    mocks.toast.error.mockReset();
    mocks.track.mockReset();
    vi.stubGlobal("location", {
      assign: mocks.assign,
      href: "https://app.test/welcome",
      origin: "https://app.test",
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not fetch the install URL until the user presses install", () => {
    renderInstall();

    expect(mocks.getInstallUrl).not.toHaveBeenCalled();
  });

  it("starts with the install action idle", () => {
    const { result } = renderInstall();

    expect(result.current.isLoading).toBe(false);
  });

  it("redirects to the URL returned by the API", async () => {
    mocks.getInstallUrl.mockResolvedValue(INSTALL_URL);
    const { result } = renderInstall();

    await act(async () => {
      result.current.install();
    });

    expect(mocks.assign).toHaveBeenCalledWith(INSTALL_URL);
    expect(mocks.track).toHaveBeenCalledWith("github_app_install_started");
    expect(mocks.track).not.toHaveBeenCalledWith("github_app_install_failed");
    expect(result.current.isLoading).toBe(false);
  });

  it("reports loading while the request is in flight", async () => {
    const request = deferred<string>();
    mocks.getInstallUrl.mockReturnValue(request.promise);
    const { result } = renderInstall();

    act(() => {
      result.current.install();
    });

    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      request.resolve(INSTALL_URL);
    });

    expect(result.current.isLoading).toBe(false);
    expect(mocks.assign).toHaveBeenCalledWith(INSTALL_URL);
  });

  it("surfaces the API error and leaves the button retryable", async () => {
    mocks.getInstallUrl.mockRejectedValueOnce(new Error("github unavailable"));
    const { result } = renderInstall();

    await act(async () => {
      result.current.install();
    });

    expect(mocks.assign).not.toHaveBeenCalled();
    expect(mocks.toast.error).toHaveBeenCalledWith("github unavailable");
    expect(mocks.track).toHaveBeenCalledWith("github_app_install_failed");
    expect(result.current.isLoading).toBe(false);

    mocks.getInstallUrl.mockResolvedValueOnce(INSTALL_URL);
    await act(async () => {
      result.current.install();
    });

    expect(mocks.assign).toHaveBeenCalledWith(INSTALL_URL);
    expect(mocks.getInstallUrl).toHaveBeenCalledTimes(2);
  });

  it("treats an empty response as a failure instead of navigating", async () => {
    mocks.getInstallUrl.mockResolvedValue(undefined);
    const { result } = renderInstall();

    await act(async () => {
      result.current.install();
    });

    expect(mocks.assign).not.toHaveBeenCalled();
    expect(mocks.toast.error).toHaveBeenCalledTimes(1);
    expect(mocks.errorMessage).toHaveBeenCalledTimes(1);
    expect(mocks.track).toHaveBeenCalledWith("github_app_install_failed");
  });

  it("does not navigate when the API resolves a null URL", async () => {
    mocks.getInstallUrl.mockResolvedValue(null);
    const { result } = renderInstall();

    await act(async () => {
      result.current.install();
    });

    expect(mocks.assign).not.toHaveBeenCalled();
    expect(mocks.toast.error).toHaveBeenCalledTimes(1);
    expect(mocks.track).toHaveBeenCalledWith("github_app_install_failed");
  });

  it("treats a blank URL as a failure instead of navigating", async () => {
    mocks.getInstallUrl.mockResolvedValue("   ");
    const { result } = renderInstall();

    await act(async () => {
      result.current.install();
    });

    expect(mocks.assign).not.toHaveBeenCalled();
    expect(mocks.toast.error).toHaveBeenCalledTimes(1);
    expect(mocks.track).toHaveBeenCalledWith("github_app_install_failed");
  });

  it("clears the loading flag after a failure", async () => {
    mocks.getInstallUrl.mockRejectedValue(new Error("boom"));
    const { result } = renderInstall();

    await act(async () => {
      result.current.install();
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });
});
