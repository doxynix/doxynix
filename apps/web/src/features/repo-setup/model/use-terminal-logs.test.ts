// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useTerminalLogs } from "./use-terminal-logs";

const LOGS = [
  "info:::10:00:00:::starting build",
  "error:::10:00:01:::boom happened",
  "warn:::10:00:02:::careful now",
  "success:::10:00:03:::done",
];

const mocks = vi.hoisted(() => ({ onUrlUpdate: vi.fn() }));

function renderLogs(searchParams?: string) {
  return renderHook(() => useTerminalLogs(LOGS), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(
        NuqsTestingAdapter,
        { hasMemory: true, onUrlUpdate: mocks.onUrlUpdate, searchParams } as never,
        children,
      ),
  });
}

describe("useTerminalLogs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("defaults to the all filter with no search and shows every parsed log", () => {
    const { result } = renderLogs();

    expect(result.current.filter).toBe("all");
    expect(result.current.search).toBe("");
    expect(result.current.filteredLogs).toHaveLength(4);
    expect(result.current.counts).toEqual({ all: 4, error: 1, info: 1, success: 1, warn: 1 });
  });

  it("reads the level filter from the url and keeps the counts unfiltered", () => {
    const { result } = renderLogs("?logFilter=error");

    expect(result.current.filter).toBe("error");
    expect(result.current.filteredLogs).toEqual([
      { id: "log-1", level: "error", message: "boom happened", timestamp: "10:00:01" },
    ]);
    expect(result.current.counts).toEqual({ all: 4, error: 1, info: 1, success: 1, warn: 1 });
  });

  it("falls back to all for an unknown level in the url", () => {
    const { result } = renderLogs("?logFilter=trace");

    expect(result.current.filter).toBe("all");
    expect(result.current.filteredLogs).toHaveLength(4);
  });

  it("applies the url search to the message text", () => {
    const { result } = renderLogs("?search=careful");

    expect(result.current.search).toBe("careful");
    expect(result.current.filteredLogs).toHaveLength(1);
    expect(result.current.filteredLogs[0]?.message).toBe("careful now");
  });

  it("combines the level filter and the search", () => {
    const { result } = renderLogs("?logFilter=info&search=starting");

    expect(result.current.filteredLogs).toHaveLength(1);
    expect(result.current.filteredLogs[0]?.level).toBe("info");
  });

  it("writes the selected level back to the url query", async () => {
    const { result } = renderLogs("?logFilter=all");

    act(() => {
      void result.current.setFilter("warn");
    });

    await waitFor(() => expect(result.current.filter).toBe("warn"));
    expect(result.current.filteredLogs).toHaveLength(1);
    expect(result.current.filteredLogs[0]?.level).toBe("warn");

    const lastUpdate = mocks.onUrlUpdate.mock.calls.at(-1)?.[0] as
      | { searchParams: URLSearchParams }
      | undefined;

    expect(lastUpdate?.searchParams.get("logFilter")).toBe("warn");
  });
});
