// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RepoItemFields } from "@/shared/api/repo.types";
import type { User } from "@/shared/lib/auth-client";

import { useWelcomeFlow } from "./use-welcome-flow";

type InitialState = Parameters<typeof useWelcomeFlow>[0]["initialState"];

const mocks = vi.hoisted(() => ({
  complete: vi.fn(),
  createRepo: vi.fn(),
  errorMessage: vi.fn((error: unknown) => (error instanceof Error ? error.message : String(error))),
  push: vi.fn(),
  queryError: null as null | string,
  saveIdentity: vi.fn(),
  setError: vi.fn(),
  toast: { error: vi.fn() },
  track: vi.fn(),
  updateUser: vi.fn(),
  useQueryState: vi.fn(),
  useTranslations: vi.fn(),
}));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    repo: {
      create: {
        mutationOptions: () => ({
          mutationFn: (input: { url: string }) => mocks.createRepo(input),
        }),
      },
    },
    user: {
      completeOnboarding: {
        mutationOptions: () => ({
          mutationFn: (input: { skipped: boolean }) => mocks.complete(input),
        }),
      },
      saveOnboardingIdentity: {
        mutationOptions: () => ({
          mutationFn: (input: { intent: string; name: string }) => mocks.saveIdentity(input),
        }),
      },
    },
  }),
}));

vi.mock("@/shared/i18n/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("@/shared/i18n/use-error-message", () => ({
  useErrorMessage: () => mocks.errorMessage,
}));

vi.mock("@/shared/lib/auth-client", () => ({
  authClient: { updateUser: mocks.updateUser },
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

vi.mock("nuqs", () => ({
  useQueryState: (key: string) => {
    mocks.useQueryState(key);

    return [mocks.queryError, mocks.setError];
  },
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

const USER = {
  email: "jane@acme.test",
  id: "user-1",
  name: "Jane Doe",
} as unknown as User;

function onboardingState(overrides: Partial<InitialState> = {}): InitialState {
  return {
    activatedAt: null,
    checklistDismissedAt: null,
    completedAt: null,
    firstRepo: null,
    hasCompletedAnalysis: false,
    hasGithubAccount: true,
    hasGithubInstallation: true,
    intent: "ARCHITECTURE",
    latestAnalysis: null,
    repoCount: 0,
    step: "welcome",
    ...overrides,
  };
}

function renderFlow(overrides: Partial<InitialState> = {}, user: User = USER) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });

  return renderHook(() => useWelcomeFlow({ initialState: onboardingState(overrides), user }), {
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

function repo(fullName = "acme/web"): RepoItemFields {
  return { fullName } as RepoItemFields;
}

function trackedEvents(event: string) {
  return mocks.track.mock.calls.filter(([name]) => name === event);
}

describe("useWelcomeFlow", () => {
  beforeEach(() => {
    mocks.complete.mockReset();
    mocks.complete.mockResolvedValue({ success: true });
    mocks.createRepo.mockReset();
    mocks.createRepo.mockResolvedValue({ id: "repo-1" });
    mocks.errorMessage.mockClear();
    mocks.push.mockReset();
    mocks.queryError = null;
    mocks.saveIdentity.mockReset();
    mocks.saveIdentity.mockResolvedValue({ success: true });
    mocks.setError.mockReset();
    mocks.toast.error.mockReset();
    mocks.track.mockReset();
    mocks.updateUser.mockReset();
    mocks.updateUser.mockResolvedValue({ data: {}, error: null });
    mocks.useQueryState.mockReset();
    mocks.useTranslations.mockReset();
  });

  it("starts idle and reads the Welcome translation namespace", () => {
    const { result } = renderFlow();

    expect(result.current.state.isSaving).toBe(false);
    expect(result.current.state.isImporting).toBe(false);
    expect(mocks.useTranslations).toHaveBeenCalledWith("Welcome");
  });

  it("starts from the server state with the profile name and intent", () => {
    const { result } = renderFlow({ intent: "RISKS", step: "repo" });

    expect(result.current.state.step).toBe("repo");
    expect(result.current.state.intent).toBe("RISKS");
    expect(result.current.state.name).toBe("Jane Doe");
    expect(result.current.state.hasGithubInstallation).toBe(true);
    expect(result.current.state.hasGithubAccount).toBe(true);
  });

  it("defaults to the architecture intent and derives a name from a placeholder profile", () => {
    const { result } = renderFlow({ intent: null }, {
      email: "ada@acme.test",
      name: "",
    } as unknown as User);

    expect(result.current.state.intent).toBe("ARCHITECTURE");
    expect(result.current.state.name).toBe("ada");
  });

  it("falls back to the literal User name when there is no profile name or email", () => {
    const { result } = renderFlow({}, { email: null, name: null } as unknown as User);

    expect(result.current.state.name).toBe("User");
  });

  it("tracks the welcome view exactly once", () => {
    const { result } = renderFlow();

    act(() => {
      result.current.state.setName("Jane D.");
    });

    expect(trackedEvents("welcome_viewed")).toHaveLength(1);
  });

  it("tracks each step view with the current step", async () => {
    const { result } = renderFlow();

    expect(trackedEvents("welcome_step_viewed")).toEqual([
      ["welcome_step_viewed", { step: "welcome" }],
    ]);

    await act(async () => {
      result.current.actions.continueFromWelcome();
    });

    expect(trackedEvents("welcome_step_viewed")).toEqual([
      ["welcome_step_viewed", { step: "welcome" }],
      ["welcome_step_viewed", { step: "repo" }],
    ]);
  });

  it("shows the onboarding error from the URL once and clears it", async () => {
    mocks.queryError = "github_state_used";

    renderFlow();

    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("github_state_used"));
    expect(mocks.useQueryState).toHaveBeenCalledWith("error");
    expect(mocks.setError).toHaveBeenCalledWith(null);
    expect(mocks.setError).toHaveBeenCalledTimes(1);
  });

  it("persists the trimmed identity and advances to the repo step", async () => {
    const { result } = renderFlow();

    act(() => {
      result.current.state.setName("  Jane D.  ");
    });

    await act(async () => {
      result.current.actions.continueFromWelcome();
    });

    expect(mocks.saveIdentity).toHaveBeenCalledWith({ intent: "ARCHITECTURE", name: "Jane D." });
    expect(mocks.updateUser).toHaveBeenCalledWith({ name: "Jane D." });
    expect(result.current.state.step).toBe("repo");
    expect(result.current.state.isSaving).toBe(false);
  });

  it("advances to the github step when no app installation exists", async () => {
    const { result } = renderFlow({ hasGithubInstallation: false });

    await act(async () => {
      result.current.actions.continueFromWelcome();
    });

    expect(result.current.state.step).toBe("github");
  });

  it("keeps the welcome step and stays retryable when the identity save fails", async () => {
    mocks.saveIdentity.mockRejectedValueOnce(new Error("db down"));
    const { result } = renderFlow();

    await act(async () => {
      result.current.actions.continueFromWelcome();
    });

    expect(mocks.toast.error).toHaveBeenCalledWith("error_generic");
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(result.current.state.step).toBe("welcome");
    expect(result.current.state.isSaving).toBe(false);

    await act(async () => {
      result.current.actions.continueFromWelcome();
    });

    expect(result.current.state.step).toBe("repo");
    expect(mocks.saveIdentity).toHaveBeenCalledTimes(2);
  });

  it("still advances when the session refresh fails", async () => {
    mocks.updateUser.mockRejectedValue(new Error("session refresh failed"));
    const { result } = renderFlow();

    await act(async () => {
      result.current.actions.continueFromWelcome();
    });

    expect(result.current.state.step).toBe("repo");
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it("reports saving while the identity request is in flight", async () => {
    const save = deferred<{ success: boolean }>();
    mocks.saveIdentity.mockReturnValue(save.promise);
    const { result } = renderFlow();

    act(() => {
      result.current.actions.continueFromWelcome();
    });
    expect(result.current.state.isSaving).toBe(true);

    await act(async () => {
      save.resolve({ success: true });
    });

    expect(result.current.state.isSaving).toBe(false);
    expect(result.current.state.step).toBe("repo");
  });

  it("skips: persists identity, marks onboarding skipped and routes to the dashboard", async () => {
    const { result } = renderFlow();

    await act(async () => {
      result.current.actions.skip();
    });

    expect(mocks.saveIdentity).toHaveBeenCalledWith({ intent: "ARCHITECTURE", name: "Jane Doe" });
    expect(mocks.complete).toHaveBeenCalledWith({ skipped: true });
    expect(mocks.push).toHaveBeenCalledWith("/dashboard");
  });

  it("skips without saving when the name is blank", async () => {
    const { result } = renderFlow();

    act(() => {
      result.current.state.setName("   ");
    });
    await act(async () => {
      result.current.actions.skip();
    });

    expect(mocks.saveIdentity).not.toHaveBeenCalled();
    expect(mocks.complete).toHaveBeenCalledWith({ skipped: true });
    expect(mocks.push).toHaveBeenCalledWith("/dashboard");
  });

  it("skips even when saving the identity fails", async () => {
    mocks.saveIdentity.mockRejectedValue(new Error("db down"));
    const { result } = renderFlow();

    await act(async () => {
      result.current.actions.skip();
    });

    expect(mocks.complete).toHaveBeenCalledWith({ skipped: true });
    expect(mocks.push).toHaveBeenCalledWith("/dashboard");
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it("reports saving while the skip request is in flight", async () => {
    const complete = deferred<{ success: boolean }>();
    mocks.complete.mockReturnValue(complete.promise);
    const { result } = renderFlow();

    act(() => {
      result.current.actions.skip();
    });
    expect(result.current.state.isSaving).toBe(true);

    await act(async () => {
      complete.resolve({ success: true });
    });

    expect(result.current.state.isSaving).toBe(false);
    expect(mocks.push).toHaveBeenCalledWith("/dashboard");
  });

  it("keeps skipping retryable when completing the onboarding fails", async () => {
    mocks.complete.mockRejectedValueOnce(new Error("db down"));
    const { result } = renderFlow();

    await act(async () => {
      result.current.actions.skip();
    });

    expect(mocks.toast.error).toHaveBeenCalledWith("error_generic");
    expect(mocks.push).not.toHaveBeenCalled();
    expect(result.current.state.isSaving).toBe(false);

    await act(async () => {
      result.current.actions.skip();
    });

    expect(mocks.push).toHaveBeenCalledWith("/dashboard");
  });

  it("walks back one step at a time", () => {
    const { result } = renderFlow({ step: "repo" });

    act(() => {
      result.current.actions.back();
    });
    expect(result.current.state.step).toBe("github");

    act(() => {
      result.current.actions.back();
    });
    expect(result.current.state.step).toBe("welcome");
  });

  it("only leaves the github step for the repo step when an installation exists", () => {
    const installed = renderFlow({ step: "github" });

    act(() => {
      installed.result.current.actions.continueFromGithub();
    });
    expect(installed.result.current.state.step).toBe("repo");

    const missing = renderFlow({ hasGithubInstallation: false, step: "github" });

    act(() => {
      missing.result.current.actions.continueFromGithub();
    });
    expect(missing.result.current.state.step).toBe("github");
  });

  it("records the intent choice", () => {
    const { result } = renderFlow();

    act(() => {
      result.current.state.setIntent("DOCUMENTATION");
    });

    expect(result.current.state.intent).toBe("DOCUMENTATION");
    expect(mocks.track).toHaveBeenCalledWith("welcome_intent_selected", {
      intent: "DOCUMENTATION",
    });
  });

  it("adds the selected repo and opens its analysis", async () => {
    const { result } = renderFlow();

    await act(async () => {
      result.current.actions.selectRepo(repo("acme/web"));
    });

    expect(mocks.createRepo).toHaveBeenCalledWith({ url: "acme/web" });
    expect(mocks.complete).toHaveBeenCalledWith({ skipped: false });
    expect(mocks.track).toHaveBeenCalledWith("welcome_repo_selected", {
      intent: "ARCHITECTURE",
      repo_name: "web",
      repo_owner: "acme",
    });
    expect(mocks.push).toHaveBeenCalledWith(
      "/dashboard/repo/acme/web/analyze?onboarding=1&intent=architecture",
    );
    expect(result.current.state.isImporting).toBe(false);
  });

  it("encodes the selected intent in the analysis route", async () => {
    const { result } = renderFlow();

    act(() => {
      result.current.state.setIntent("DOCUMENTATION");
    });
    await act(async () => {
      result.current.actions.selectRepo(repo("acme/docs"));
    });

    expect(mocks.push).toHaveBeenCalledWith(
      "/dashboard/repo/acme/docs/analyze?onboarding=1&intent=documentation",
    );
  });

  it("treats an already-added repo as a success", async () => {
    mocks.createRepo.mockRejectedValueOnce(new Error("Repository already added"));
    const { result } = renderFlow();

    await act(async () => {
      result.current.actions.selectRepo(repo("acme/web"));
    });

    expect(mocks.complete).toHaveBeenCalledWith({ skipped: false });
    expect(mocks.push).toHaveBeenCalledWith(
      "/dashboard/repo/acme/web/analyze?onboarding=1&intent=architecture",
    );
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it("surfaces a repo error and stays retryable", async () => {
    mocks.createRepo.mockRejectedValueOnce(new Error("github unavailable"));
    const { result } = renderFlow();

    await act(async () => {
      result.current.actions.selectRepo(repo("acme/web"));
    });

    expect(mocks.toast.error).toHaveBeenCalledWith("github unavailable");
    expect(mocks.complete).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(result.current.state.isImporting).toBe(false);

    await act(async () => {
      result.current.actions.selectRepo(repo("acme/web"));
    });

    expect(mocks.createRepo).toHaveBeenCalledTimes(2);
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it("rejects a repo identifier that is not owner/name", async () => {
    const { result } = renderFlow();

    await act(async () => {
      result.current.actions.selectRepo(repo("acme"));
    });

    expect(mocks.createRepo).not.toHaveBeenCalled();
    expect(mocks.toast.error).toHaveBeenCalledWith("error_generic");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("still opens the analysis when completing the onboarding fails", async () => {
    mocks.complete.mockRejectedValue(new Error("db down"));
    const { result } = renderFlow();

    await act(async () => {
      result.current.actions.selectRepo(repo("acme/web"));
    });

    expect(mocks.push).toHaveBeenCalledWith(
      "/dashboard/repo/acme/web/analyze?onboarding=1&intent=architecture",
    );
  });

  it("reports importing while the repo request is in flight", async () => {
    const create = deferred<{ id: string }>();
    mocks.createRepo.mockReturnValue(create.promise);
    const { result } = renderFlow();

    act(() => {
      result.current.actions.selectRepo(repo("acme/web"));
    });
    expect(result.current.state.isImporting).toBe(true);

    await act(async () => {
      create.resolve({ id: "repo-1" });
    });

    expect(result.current.state.isImporting).toBe(false);
  });
});
