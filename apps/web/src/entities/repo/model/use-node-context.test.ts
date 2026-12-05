// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, skipToken } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useNodeContext } from "./use-node-context";

const mocks = vi.hoisted(() => ({
  fetchContext: vi.fn(),
  queryOptions: vi.fn(),
}));

vi.mock("@/shared/api/trpc", () => ({
  useTRPC: () => ({
    analysis: {
      getNodeContext: { queryOptions: mocks.queryOptions },
    },
  }),
}));

mocks.queryOptions.mockImplementation((input: unknown) => ({
  queryFn: input === skipToken ? skipToken : () => mocks.fetchContext(input),
  queryKey: ["analysis", "getNodeContext", input === skipToken ? "skip" : input],
}));

const CONTEXT = { filePath: "src/index.ts", summary: "entry point" };

type Props = { aid?: string; nodeId?: null | string; repoId: string };

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return createElement(QueryClientProvider, { client }, children);
}

function renderContext(initialProps: Props) {
  return renderHook((props: Props) => useNodeContext(props), {
    initialProps,
    wrapper,
  });
}

describe("useNodeContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchContext.mockResolvedValue(CONTEXT);
  });

  it("skips the request when no node is selected", () => {
    const { result } = renderContext({ aid: "analysis-1", nodeId: null, repoId: "repo-1" });

    expect(mocks.queryOptions).toHaveBeenCalledWith(skipToken);
    expect(mocks.fetchContext).not.toHaveBeenCalled();
    expect(result.current.data).toBeUndefined();
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("skips the request when the node id is undefined", () => {
    renderContext({ repoId: "repo-1" });

    expect(mocks.queryOptions).toHaveBeenCalledWith(skipToken);
    expect(mocks.fetchContext).not.toHaveBeenCalled();
  });

  it("requests the context for the selected node and analysis", async () => {
    const { result } = renderContext({
      aid: "analysis-1",
      nodeId: "node-9",
      repoId: "repo-1",
    });

    await waitFor(() => expect(result.current.data).toEqual(CONTEXT));
    expect(mocks.fetchContext).toHaveBeenCalledWith({
      aid: "analysis-1",
      nodeId: "node-9",
      repoId: "repo-1",
    });
  });

  it("passes an absent analysis id through as undefined", async () => {
    const props: Props = { nodeId: "node-9", repoId: "repo-1" };
    const { result } = renderContext(props);

    await waitFor(() => expect(result.current.data).toEqual(CONTEXT));
    expect(mocks.fetchContext).toHaveBeenCalledWith({
      aid: undefined,
      nodeId: "node-9",
      repoId: "repo-1",
    });
  });

  it("switches the request when the selected node changes", async () => {
    mocks.fetchContext.mockImplementation((input: { nodeId: string }) =>
      Promise.resolve({ ...CONTEXT, nodeId: input.nodeId }),
    );

    const { result, rerender } = renderContext({
      aid: "analysis-1",
      nodeId: "node-9",
      repoId: "repo-1",
    });

    await waitFor(() => expect(result.current.data).toEqual({ ...CONTEXT, nodeId: "node-9" }));

    rerender({ aid: "analysis-1", nodeId: "node-10", repoId: "repo-1" });

    await waitFor(() => expect(result.current.data).toEqual({ ...CONTEXT, nodeId: "node-10" }));
    expect(mocks.fetchContext).toHaveBeenLastCalledWith({
      aid: "analysis-1",
      nodeId: "node-10",
      repoId: "repo-1",
    });
  });
});
