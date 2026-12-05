// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UiRepoDetailed } from "./repo.types";
import type { FileTuple } from "./repo-setup.types";
import { useRepoTreeData } from "./use-repo-tree-data";

const mocks = vi.hoisted(() => ({
  getRepoFiles: vi.fn(),
  onUrlUpdate: vi.fn(),
  queryOptions: vi.fn(),
}));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    githubBrowse: {
      getRepoFiles: { queryOptions: mocks.queryOptions },
    },
  }),
}));

const REPO = {
  defaultBranch: "main",
  id: "repo-1",
  name: "web",
  owner: "acme",
} as unknown as UiRepoDetailed;

const FILES: FileTuple[] = [
  ["README.md", 1, "sha-readme", 1],
  ["src/index.ts", 1, "sha-index", 1],
  ["src/utils/format.ts", 1, "sha-format", 0],
  ["docs/guide.md", 1, "sha-guide", 0],
];

const FEATURE_FILES: FileTuple[] = [["feature.md", 1, "sha-feature", 0]];

mocks.queryOptions.mockImplementation((input: unknown) => ({
  queryFn: () => mocks.getRepoFiles(input),
  queryKey: ["githubBrowse", "getRepoFiles", input],
}));

type WrapperProps = { children: ReactNode };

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

type Props = { branch: string; repo: UiRepoDetailed };

function renderTree(initialProps: Props, searchParams = "") {
  return renderHook((props: Props) => useRepoTreeData(props.repo, props.branch), {
    initialProps,
    wrapper: wrapperFor(searchParams),
  });
}

function lastSearchParam(): string | null {
  const lastUpdate = mocks.onUrlUpdate.mock.calls.at(-1)?.[0] as
    | { searchParams: URLSearchParams }
    | undefined;

  return lastUpdate?.searchParams.get("search") ?? null;
}

function rootIds(treeData: { id: string }[]): string[] {
  return treeData.map((node) => node.id);
}

describe("useRepoTreeData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getRepoFiles.mockResolvedValue(FILES);
  });

  it("reads files for the repository on the requested branch", async () => {
    const { result } = renderTree({ branch: "feature", repo: REPO });

    await waitFor(() => expect(result.current.files).toEqual(FILES));
    expect(mocks.getRepoFiles).toHaveBeenCalledWith({
      branch: "feature",
      name: "web",
      owner: "acme",
    });
  });

  it("builds a folder-first tree from the file tuples", async () => {
    const { result } = renderTree({ branch: "main", repo: REPO });

    await waitFor(() => expect(result.current.treeData).toHaveLength(3));
    expect(rootIds(result.current.treeData)).toEqual(["docs", "src", "README.md"]);
    expect(result.current.treeData[0]?.children?.map((node) => node.id)).toEqual(["docs/guide.md"]);
    expect(result.current.treeData[1]?.children?.map((node) => node.id)).toEqual([
      "src/utils",
      "src/index.ts",
    ]);
  });

  it("reports a search match when any path contains the url term", async () => {
    const { result } = renderTree({ branch: "main", repo: REPO }, "?search=format");

    await waitFor(() => expect(result.current.files).toEqual(FILES));
    expect(result.current.searchTerm).toBe("format");
    expect(result.current.hasSearchMatches).toBe(true);
  });

  it("reports no match for a term that appears in no path", async () => {
    const { result } = renderTree({ branch: "main", repo: REPO }, "?search=missing");

    await waitFor(() => expect(result.current.files).toEqual(FILES));
    expect(result.current.hasSearchMatches).toBe(false);
  });

  it("treats an empty search as matching everything", async () => {
    const { result } = renderTree({ branch: "main", repo: REPO });

    await waitFor(() => expect(result.current.files).toEqual(FILES));
    expect(result.current.searchTerm).toBe("");
    expect(result.current.hasSearchMatches).toBe(true);
  });

  it("round-trips a typed search term through the url", async () => {
    const { result } = renderTree({ branch: "main", repo: REPO });

    await waitFor(() => expect(result.current.files).toEqual(FILES));

    act(() => {
      void result.current.setSearchTerm("index");
    });

    await waitFor(() => expect(result.current.searchTerm).toBe("index"));
    expect(result.current.hasSearchMatches).toBe(true);
    expect(lastSearchParam()).toBe("index");
  });

  it("requests the new branch and replaces the tree", async () => {
    mocks.getRepoFiles.mockImplementation((input: { branch: string }) =>
      Promise.resolve(input.branch === "feature" ? FEATURE_FILES : FILES),
    );

    const { result, rerender } = renderTree({ branch: "main", repo: REPO });

    await waitFor(() => expect(result.current.treeData).toHaveLength(3));

    rerender({ branch: "feature", repo: REPO });

    await waitFor(() => expect(rootIds(result.current.treeData)).toEqual(["feature.md"]));
    expect(mocks.getRepoFiles).toHaveBeenLastCalledWith({
      branch: "feature",
      name: "web",
      owner: "acme",
    });
  });

  it("reports loading while the file list is in flight", async () => {
    let resolve!: (value: FileTuple[]) => void;
    mocks.getRepoFiles.mockReturnValue(
      new Promise<FileTuple[]>((res) => {
        resolve = res;
      }),
    );

    const { result } = renderTree({ branch: "main", repo: REPO });

    await waitFor(() => expect(result.current.isLoading).toBe(true));

    await act(async () => {
      resolve(FILES);
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.files).toEqual(FILES);
  });

  it("returns an empty tree before files arrive", () => {
    const { result } = renderTree({ branch: "main", repo: REPO });

    expect(result.current.files).toBeUndefined();
    expect(result.current.treeData).toEqual([]);
  });
});
