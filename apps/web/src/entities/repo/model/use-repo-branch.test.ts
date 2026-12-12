// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UiRepoDetailed } from "./repo.types";
import { useRepoBranch, useRepoBranches } from "./use-repo-branch";
import { useRepoBranchActions } from "./use-repo-branch.store";

const mocks = vi.hoisted(() => ({
  getBranches: vi.fn(),
  onUrlUpdate: vi.fn(),
  queryOptions: vi.fn(),
}));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    githubBrowse: {
      getBranches: { queryOptions: mocks.queryOptions },
    },
  }),
}));

const REPO = {
  defaultBranch: "trunk",
  id: "repo-1",
  name: "web",
  owner: "acme",
} as unknown as UiRepoDetailed;

const OTHER_REPO = {
  ...REPO,
  defaultBranch: "main",
  id: "repo-2",
  name: "api",
};

mocks.queryOptions.mockImplementation((input: unknown, options?: { enabled?: boolean }) => ({
  enabled: options?.enabled,
  queryFn: () => mocks.getBranches(input),
  queryKey: ["githubBrowse", "getBranches", input],
}));

type WrapperProps = { children: ReactNode; searchParams?: string };

function wrapperFor(searchParams = "") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return function Wrapper({ children }: WrapperProps) {
    return createElement(
      NuqsTestingAdapter,
      {
        hasMemory: true,
        onUrlUpdate: mocks.onUrlUpdate,
        searchParams,
      } as never,
      createElement(QueryClientProvider, { client }, children),
    );
  };
}

function renderBranch(searchParams = "") {
  return renderHook((props: { repo: UiRepoDetailed }) => useRepoBranch(props.repo), {
    initialProps: { repo: REPO },
    wrapper: wrapperFor(searchParams),
  });
}

function renderBranches() {
  return renderHook(() => useRepoBranches(REPO), { wrapper: wrapperFor() });
}

function lastBranchParam(): string | null {
  const lastUpdate = mocks.onUrlUpdate.mock.calls.at(-1)?.[0] as
    | { searchParams: URLSearchParams }
    | undefined;

  return lastUpdate?.searchParams.get("branch") ?? null;
}

function setBranchPickerOpen(open: boolean) {
  const { result } = renderHook(() => useRepoBranchActions());

  act(() => {
    result.current.setOpen(open);
  });
}

describe("useRepoBranch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setBranchPickerOpen(false);
  });

  it("falls back to the repository default branch when the url has none", () => {
    const { result } = renderBranch();

    expect(result.current.branch).toBe("trunk");
  });

  it("reads the branch selected in the url", () => {
    const { result } = renderBranch("?branch=feature");

    expect(result.current.branch).toBe("feature");
  });

  it("writes the chosen branch back to the url", async () => {
    const { result } = renderBranch();

    act(() => {
      void result.current.setBranch("develop");
    });

    await waitFor(() => expect(result.current.branch).toBe("develop"));
    expect(lastBranchParam()).toBe("develop");
  });

  it("follows the new repository default branch when the url stays clean", () => {
    const { result, rerender } = renderBranch();

    expect(result.current.branch).toBe("trunk");

    rerender({ repo: OTHER_REPO });

    expect(result.current.branch).toBe("main");
  });
});

describe("useRepoBranches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setBranchPickerOpen(false);
    mocks.getBranches.mockResolvedValue(["main", "develop"]);
  });

  it("does not request branches while the branch picker is closed", () => {
    renderBranches();

    expect(mocks.queryOptions).toHaveBeenCalledWith(
      { name: "web", owner: "acme" },
      { enabled: false },
    );
    expect(mocks.getBranches).not.toHaveBeenCalled();
  });

  it("requests branches for the repository once the picker opens", async () => {
    const { result } = renderBranches();

    setBranchPickerOpen(true);

    await waitFor(() => expect(result.current.branches).toEqual(["main", "develop"]));
    expect(mocks.getBranches).toHaveBeenCalledWith({ name: "web", owner: "acme" });
  });

  it("reports loading while the branch request is in flight", async () => {
    let resolve!: (value: string[]) => void;
    mocks.getBranches.mockReturnValue(
      new Promise<string[]>((res) => {
        resolve = res;
      }),
    );

    const { result } = renderBranches();

    setBranchPickerOpen(true);

    await waitFor(() => expect(result.current.isBranchesLoading).toBe(true));

    await act(async () => {
      resolve(["main"]);
    });

    await waitFor(() => expect(result.current.isBranchesLoading).toBe(false));
    expect(result.current.branches).toEqual(["main"]);
  });
});
