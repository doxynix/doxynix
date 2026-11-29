// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { DocType } from "@doxynix/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UiRepoDetailed } from "@/entities/repo/model/repo.types";
import type { FileTuple } from "@/entities/repo/model/repo-setup.types";

import { useRepoAnalysisLaunch } from "./use-repo-analysis-launch";

const REPO_ID = "repo-7f3a";
const BRANCH = "main";

const FILES: FileTuple[] = [
  ["src/index.ts", 1, "sha-index", 120],
  ["src", 0, "sha-src", 0],
  ["README.md", 1, "sha-readme", 80],
];

const REPO = {
  id: REPO_ID,
  name: "web",
  owner: "acme",
} as UiRepoDetailed;

type LaunchOptions = Parameters<typeof useRepoAnalysisLaunch>[0];

const mocks = vi.hoisted(() => ({
  analyze: vi.fn(),
  locale: "en" as string,
  refresh: vi.fn(),
  track: vi.fn(),
}));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    analysis: {
      analyze: {
        mutationOptions: (options: Record<string, unknown> = {}) => ({
          ...options,
          mutationFn: (input: unknown) => mocks.analyze(input),
        }),
      },
      getLatest: {
        queryFilter: (input: { repoId: string }) => ({
          queryKey: ["analysis", "getLatest", input],
        }),
      },
    },
  }),
}));

vi.mock("@/shared/i18n/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}));

vi.mock("@/shared/lib/posthog-client", () => ({
  trackClientEvent: mocks.track,
}));

vi.mock("next-intl", () => ({ useLocale: () => mocks.locale }));

function renderLaunch(overrides: Partial<LaunchOptions> = {}) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  const invalidate = vi.spyOn(client, "invalidateQueries").mockResolvedValue(undefined);

  const options: LaunchOptions = {
    branch: BRANCH,
    files: FILES,
    repo: REPO,
    selectedIds: new Set(["src/index.ts", "src", "README.md"]),
    ...overrides,
  };

  const view = renderHook(() => useRepoAnalysisLaunch(options), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  });

  return { client, invalidate, ...view };
}

async function flushMutation() {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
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

const LAUNCH_RESULT = { jobId: "job-1", publicAccessToken: "token-1", status: "PENDING" };

describe("useRepoAnalysisLaunch", () => {
  beforeEach(() => {
    mocks.analyze.mockReset();
    mocks.analyze.mockResolvedValue(LAUNCH_RESULT);
    mocks.locale = "en";
    mocks.refresh.mockReset();
    mocks.track.mockReset();
  });

  it("starts on the current locale, a README document and no instructions", () => {
    const { result } = renderLaunch();

    expect(result.current.analysisLocale).toBe("en");
    expect(result.current.instructions).toBe("");
    expect(result.current.selectedDocs).toEqual([DocType.README]);
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("uses the doc types passed by the caller instead of the README default", () => {
    const { result } = renderLaunch({
      initialDocTypes: [DocType.API, DocType.ARCHITECTURE],
    });

    expect(result.current.selectedDocs).toEqual([DocType.API, DocType.ARCHITECTURE]);
  });

  it("does not launch while the file tree is still loading", async () => {
    const { result } = renderLaunch({ files: undefined });

    act(() => {
      result.current.start();
    });
    await flushMutation();

    expect(mocks.analyze).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
    expect(result.current.isPending).toBe(false);
  });

  it("sends the branch, locale, instructions and the selected leaf files", async () => {
    const { result } = renderLaunch();

    await act(async () => {
      result.current.setAnalysisLocale("fr");
      result.current.setInstructions("Use ADRs");
    });
    await act(async () => {
      result.current.start();
    });

    expect(mocks.analyze).toHaveBeenCalledWith({
      branch: BRANCH,
      docTypes: [DocType.README],
      files: ["src/index.ts", "README.md"],
      instructions: "Use ADRs",
      language: "fr",
      repoId: REPO_ID,
    });
  });

  it("drops directories and ids that are not part of the file tree", async () => {
    const { result } = renderLaunch({
      selectedIds: new Set(["src", "missing.ts"]),
    });

    act(() => {
      result.current.start();
    });
    await flushMutation();

    expect(mocks.analyze).toHaveBeenCalledWith(expect.objectContaining({ files: [] }));
  });

  it("tracks the launch with the repo metadata and selection size", async () => {
    const { result } = renderLaunch();

    await act(async () => {
      result.current.setInstructions("Focus on the API");
    });
    await act(async () => {
      result.current.start();
    });

    expect(mocks.track).toHaveBeenCalledWith("repo_analysis_started", {
      branch: BRANCH,
      doc_types: [DocType.README],
      has_custom_instructions: true,
      language: "en",
      repo_id: REPO_ID,
      repo_name: "web",
      repo_owner: "acme",
      selected_files_count: 2,
    });
  });

  it("re-reads the latest analysis and refreshes the route after a successful launch", async () => {
    const { invalidate, result } = renderLaunch();

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["analysis", "getLatest", { repoId: REPO_ID }],
    });
    expect(result.current.error).toBeNull();
    expect(result.current.isPending).toBe(false);
  });

  it("reports pending while the analyze request is in flight", async () => {
    const request = deferred<typeof LAUNCH_RESULT>();
    mocks.analyze.mockReturnValue(request.promise);
    const { result } = renderLaunch();

    await act(async () => {
      result.current.start();
    });
    await flushMutation();

    expect(result.current.isPending).toBe(true);

    await act(async () => {
      request.resolve(LAUNCH_RESULT);
      await request.promise;
    });

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("does not start a second analysis while one is pending", async () => {
    const request = deferred<typeof LAUNCH_RESULT>();
    mocks.analyze.mockReturnValue(request.promise);
    const { result } = renderLaunch();

    await act(async () => {
      result.current.start();
    });
    await flushMutation();
    expect(result.current.isPending).toBe(true);

    act(() => {
      result.current.start();
    });
    await flushMutation();

    expect(mocks.analyze).toHaveBeenCalledTimes(1);

    await act(async () => {
      request.resolve(LAUNCH_RESULT);
      await request.promise;
    });
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });

  it("surfaces the analyze error and clears it on reset", async () => {
    mocks.analyze.mockRejectedValueOnce(new Error("rate limited"));
    const { result } = renderLaunch();

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.error?.message).toBe("rate limited");
    expect(result.current.isPending).toBe(false);
    expect(mocks.refresh).not.toHaveBeenCalled();

    await act(async () => {
      result.current.resetAnalysisError();
    });
    await flushMutation();

    expect(result.current.error).toBeNull();
  });

  it("lets the user launch again after a failed attempt", async () => {
    mocks.analyze
      .mockRejectedValueOnce(new Error("rate limited"))
      .mockResolvedValueOnce(LAUNCH_RESULT);
    const { result } = renderLaunch();

    await act(async () => {
      result.current.start();
    });
    await waitFor(() => expect(result.current.error).not.toBeNull());

    await act(async () => {
      result.current.start();
    });

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(mocks.analyze).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBeNull();
  });

  it("adds and removes document types before launching", async () => {
    const { result } = renderLaunch({ initialDocTypes: [DocType.README] });

    act(() => {
      result.current.toggleDocType(DocType.API);
    });
    expect(result.current.selectedDocs).toEqual([DocType.README, DocType.API]);

    act(() => {
      result.current.toggleDocType(DocType.README);
    });
    expect(result.current.selectedDocs).toEqual([DocType.API]);

    await act(async () => {
      result.current.start();
    });
    await flushMutation();

    expect(mocks.analyze).toHaveBeenCalledWith(
      expect.objectContaining({ docTypes: [DocType.API] }),
    );
  });
});
