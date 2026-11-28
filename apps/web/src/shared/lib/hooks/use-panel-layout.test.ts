// @vitest-environment jsdom
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { usePanelLayout } from "./use-panel-layout";

const storageKey = (groupId: string) => `react-resizable-panels:${groupId}`;

function storedLayout(groupId: string) {
  const raw = localStorage.getItem(storageKey(groupId));

  return raw == null ? null : JSON.parse(raw);
}

beforeEach(() => {
  localStorage.clear();
});

describe("usePanelLayout", () => {
  it("starts without a default layout when nothing is stored", () => {
    const { result } = renderHook(() => usePanelLayout("repo-code"));

    expect(result.current.defaultLayout).toBeUndefined();
  });

  it("persists a layout caused by user interaction under the group key", () => {
    const { result } = renderHook(() => usePanelLayout("repo-code"));

    act(() => {
      result.current.onLayoutChanged(
        { "left-panel": 60, "right-panel": 40 },
        {
          isUserInteraction: true,
        },
      );
    });

    expect(storedLayout("repo-code")).toEqual({ "left-panel": 60, "right-panel": 40 });
  });

  it("ignores layout changes that the user did not cause", () => {
    const { result } = renderHook(() => usePanelLayout("repo-code"));

    act(() => {
      result.current.onLayoutChanged(
        { "left-panel": 80, "right-panel": 20 },
        {
          isUserInteraction: false,
        },
      );
    });

    expect(localStorage.length).toBe(0);
  });

  it("saves the requested layout rather than the constraint-validated one", () => {
    const { result } = renderHook(() => usePanelLayout("repo-code"));

    act(() => {
      result.current.onLayoutChanged(
        { "left-panel": 50, "right-panel": 50 },
        {
          isUserInteraction: true,
          requestedLayout: { "left-panel": 70, "right-panel": 30 },
        },
      );
    });

    expect(storedLayout("repo-code")).toEqual({ "left-panel": 70, "right-panel": 30 });
  });

  it("reads a stored layout back on mount", () => {
    localStorage.setItem(storageKey("repo-map"), JSON.stringify({ content: 65, "map-panel": 35 }));

    const { result } = renderHook(() => usePanelLayout("repo-map"));

    expect(result.current.defaultLayout).toEqual({ content: 65, "map-panel": 35 });
  });

  it("keeps layouts separate per group id", () => {
    localStorage.setItem(storageKey("agent"), JSON.stringify({ chat: 40, preview: 60 }));

    const { result: agent } = renderHook(() => usePanelLayout("agent"));
    const { result: repo } = renderHook(() => usePanelLayout("repo-code"));

    expect(agent.current.defaultLayout).toEqual({ chat: 40, preview: 60 });
    expect(repo.current.defaultLayout).toBeUndefined();
  });

  it("falls back to no layout when the stored value has the wrong shape", () => {
    localStorage.setItem(storageKey("repo-code"), JSON.stringify({ "left-panel": "wide" }));

    const { result } = renderHook(() => usePanelLayout("repo-code"));

    expect(result.current.defaultLayout).toBeUndefined();
  });

  it("drops a corrupt stored value instead of crashing the render", () => {
    localStorage.setItem(storageKey("repo-code"), "not-json");

    const { result } = renderHook(() => usePanelLayout("repo-code"));

    expect(result.current.defaultLayout).toBeUndefined();
    expect(localStorage.getItem(storageKey("repo-code"))).toBeNull();
  });

  it("returns no stored layout during server rendering", () => {
    localStorage.setItem(storageKey("repo-code"), JSON.stringify({ content: 65 }));

    function Probe() {
      const { defaultLayout } = usePanelLayout("repo-code");

      return createElement("span", null, String(defaultLayout?.content));
    }

    vi.stubGlobal("window", undefined);
    try {
      expect(renderToString(createElement(Probe))).toBe("<span>undefined</span>");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("does not persist layouts while window is unavailable", () => {
    const { result } = renderHook(() => usePanelLayout("repo-code"));

    vi.stubGlobal("window", undefined);
    try {
      act(() => {
        result.current.onLayoutChanged({ content: 100 }, { isUserInteraction: true });
      });
    } finally {
      vi.unstubAllGlobals();
    }

    expect(localStorage.length).toBe(0);
  });
});
