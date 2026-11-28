// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isNearBottom, useAutoScroll } from "./use-auto-scroll";

type ObserverRecord = {
  callback: ResizeObserverCallback;
  disconnected: boolean;
  observed: Element[];
};

let observers: ObserverRecord[] = [];

class FakeResizeObserver {
  readonly record: ObserverRecord;

  constructor(callback: ResizeObserverCallback) {
    this.record = { callback, disconnected: false, observed: [] };
    observers.push(this.record);
  }

  observe(element: Element) {
    this.record.observed.push(element);
  }

  unobserve() {}

  disconnect() {
    this.record.disconnected = true;
  }
}

type ScrollMetrics = {
  clientHeight?: number;
  scrollHeight?: number;
  scrollTop?: number;
};

function createContainer(metrics: ScrollMetrics = {}) {
  const { clientHeight = 400, scrollHeight = 1000, scrollTop = 600 } = metrics;
  const root = document.createElement("div");
  const viewport = document.createElement("div");
  const content = document.createElement("div");
  const scrollTo = vi.fn();

  viewport.setAttribute("data-radix-scroll-area-viewport", "");
  viewport.append(content);
  root.append(viewport);

  Object.defineProperties(viewport, {
    clientHeight: { configurable: true, value: clientHeight },
    scrollHeight: { configurable: true, value: scrollHeight },
    scrollTop: { configurable: true, value: scrollTop, writable: true },
  });
  viewport.scrollTo = scrollTo;

  return {
    content,
    root,
    scrollTo,
    setScrollHeight: (value: number) => {
      Object.defineProperty(viewport, "scrollHeight", { configurable: true, value });
    },
    setScrollTop: (value: number) => {
      viewport.scrollTop = value;
    },
    viewport,
  };
}

function dispatchScroll(container: HTMLElement) {
  act(() => {
    container.dispatchEvent(new Event("scroll"));
  });
}

function scrollUp(container: ReturnType<typeof createContainer>) {
  container.setScrollTop(100);
  dispatchScroll(container.viewport);
  act(() => {
    vi.advanceTimersByTime(100);
  });
}

function renderAutoScroll(container: HTMLElement | null, deps: unknown[] = [0]) {
  return renderHook(
    ({ dependency }) => {
      const api = useAutoScroll<HTMLDivElement>([dependency]);

      api.scrollRef.current = container as HTMLDivElement | null;

      return api;
    },
    { initialProps: { dependency: deps[0] ?? 0 } },
  );
}

beforeEach(() => {
  observers = [];
  vi.useFakeTimers();
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("isNearBottom", () => {
  it("should accurately detect when the scroll position is within the 15px threshold from the bottom", () => {
    expect(isNearBottom(500, 0, 400)).toBe(false);
    expect(isNearBottom(500, 480, 20)).toBe(true);
    expect(isNearBottom(500, 491, 10)).toBe(true);
    expect(isNearBottom(1000, 900, 85)).toBe(false);
    expect(isNearBottom(1000, 901, 85)).toBe(true);
  });
});

describe("useAutoScroll", () => {
  it("pins the viewport to the latest content on mount", () => {
    const container = createContainer();
    const { result } = renderAutoScroll(container.root);

    expect(container.scrollTo).toHaveBeenCalledWith({ behavior: "instant", top: 1000 });
    expect(result.current.showScrollButton).toBe(false);
  });

  it("follows new content while the viewport is at the bottom", () => {
    const container = createContainer();
    const { rerender } = renderAutoScroll(container.root);

    container.setScrollHeight(1200);
    container.scrollTo.mockClear();

    rerender({ dependency: 1 });

    expect(container.scrollTo).toHaveBeenCalledWith({ behavior: "instant", top: 1200 });
  });

  it("does not yank the viewport back when the user scrolled up", () => {
    const container = createContainer();
    const { result, rerender } = renderAutoScroll(container.root);

    scrollUp(container);

    expect(result.current.showScrollButton).toBe(true);

    container.scrollTo.mockClear();
    container.setScrollHeight(1400);
    rerender({ dependency: 1 });

    expect(container.scrollTo).not.toHaveBeenCalled();
  });

  it("resumes following once the user returns to the bottom", () => {
    const container = createContainer();
    const { result, rerender } = renderAutoScroll(container.root);

    scrollUp(container);
    expect(result.current.showScrollButton).toBe(true);

    container.setScrollTop(600);
    dispatchScroll(container.viewport);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current.showScrollButton).toBe(false);

    container.scrollTo.mockClear();
    container.setScrollHeight(1500);
    rerender({ dependency: 1 });

    expect(container.scrollTo).toHaveBeenCalledWith({ behavior: "instant", top: 1500 });
  });

  it("throttles scroll checks into one pending timer", () => {
    const container = createContainer();
    renderAutoScroll(container.root);

    dispatchScroll(container.viewport);
    dispatchScroll(container.viewport);
    dispatchScroll(container.viewport);

    expect(vi.getTimerCount()).toBe(1);

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(vi.getTimerCount()).toBe(0);
  });

  it("honours a custom throttle window", () => {
    const container = createContainer();
    const { result } = renderHook(() => {
      const api = useAutoScroll<HTMLDivElement>([0], { throttleMs: 50 });

      api.scrollRef.current = container.root;

      return api;
    });

    container.setScrollTop(100);
    dispatchScroll(container.viewport);

    act(() => {
      vi.advanceTimersByTime(49);
    });
    expect(result.current.showScrollButton).toBe(false);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.showScrollButton).toBe(true);
  });

  it("ignores a scroll check whose container was detached mid-throttle", () => {
    const container = createContainer();
    const { result } = renderAutoScroll(container.root);

    dispatchScroll(container.viewport);
    container.root.replaceChildren();

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(result.current.showScrollButton).toBe(false);
  });

  it("moves the scroll listener when the selector changes", () => {
    const root = document.createElement("div");
    const first = document.createElement("div");
    const second = document.createElement("div");

    first.className = "first-viewport";
    second.className = "second-viewport";
    for (const [viewport, height] of [
      [first, 1000],
      [second, 2000],
    ] as const) {
      Object.defineProperties(viewport, {
        clientHeight: { configurable: true, value: 400 },
        scrollHeight: { configurable: true, value: height },
        scrollTop: { configurable: true, value: height, writable: true },
      });
      viewport.scrollTo = vi.fn();
      root.append(viewport);
    }

    const firstRemove = vi.spyOn(first, "removeEventListener");
    const { result, rerender } = renderHook(
      ({ selector }) => {
        const api = useAutoScroll<HTMLDivElement>([0], { selector });

        api.scrollRef.current = root;

        return api;
      },
      { initialProps: { selector: ".first-viewport" } },
    );

    rerender({ selector: ".second-viewport" });

    expect(firstRemove).toHaveBeenCalledWith("scroll", expect.any(Function));

    second.scrollTop = 100;
    dispatchScroll(second);

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(result.current.showScrollButton).toBe(true);
  });

  it("scrollToBottom scrolls smoothly and resumes auto-scroll", () => {
    const container = createContainer();
    const { result, rerender } = renderAutoScroll(container.root);

    scrollUp(container);
    expect(result.current.showScrollButton).toBe(true);
    container.scrollTo.mockClear();

    act(() => {
      result.current.scrollToBottom();
    });

    expect(container.scrollTo).toHaveBeenCalledWith({ behavior: "smooth", top: 1000 });
    expect(result.current.showScrollButton).toBe(false);

    container.scrollTo.mockClear();
    container.setScrollHeight(1300);
    rerender({ dependency: 1 });

    expect(container.scrollTo).toHaveBeenCalledWith({ behavior: "instant", top: 1300 });
  });

  it("follows content resized from underneath while pinned", () => {
    const container = createContainer();
    renderAutoScroll(container.root);

    expect(observers[0]?.observed).toEqual([container.content]);

    container.scrollTo.mockClear();
    act(() => {
      observers[0]?.callback([], {} as ResizeObserver);
    });

    expect(container.scrollTo).toHaveBeenCalledWith({ behavior: "instant", top: 1000 });
  });

  it("ignores resize notifications after the user scrolls up", () => {
    const container = createContainer();
    const viewport = renderAutoScroll(container.root);

    scrollUp(container);
    container.scrollTo.mockClear();

    act(() => {
      observers[0]?.callback([], {} as ResizeObserver);
    });

    expect(container.scrollTo).not.toHaveBeenCalled();
    expect(viewport.result.current.showScrollButton).toBe(true);
  });

  it("observes the container itself when it has no child content", () => {
    const root = document.createElement("div");
    const viewport = document.createElement("div");

    viewport.setAttribute("data-radix-scroll-area-viewport", "");
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 400 },
    });
    viewport.scrollTo = vi.fn();
    root.append(viewport);

    renderAutoScroll(root);

    expect(observers[0]?.observed).toEqual([viewport]);
  });

  it("resolves a custom selector inside the scroll root", () => {
    const root = document.createElement("div");
    const viewport = document.createElement("div");
    const scrollTo = vi.fn();

    viewport.className = "custom-viewport";
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, value: 300 },
      scrollHeight: { configurable: true, value: 900 },
    });
    viewport.scrollTo = scrollTo;
    root.append(viewport);

    renderHook(() => {
      const api = useAutoScroll<HTMLDivElement>([0], { selector: ".custom-viewport" });

      api.scrollRef.current = root;

      return api;
    });

    expect(scrollTo).toHaveBeenCalledWith({ behavior: "instant", top: 900 });
  });

  it("stays inert when no scroll container is attached", () => {
    const { result } = renderHook(() => useAutoScroll<HTMLDivElement>([0]));

    expect(result.current.showScrollButton).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    act(() => {
      expect(() => result.current.scrollToBottom()).not.toThrow();
    });
    expect(result.current.showScrollButton).toBe(false);
  });

  it("removes the scroll listener and clears the throttle timer on unmount", () => {
    const container = createContainer();
    const removeListener = vi.spyOn(container.viewport, "removeEventListener");
    const { unmount } = renderAutoScroll(container.root);

    dispatchScroll(container.viewport);
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith("scroll", expect.any(Function));
  });

  it("disconnects the resize observer on unmount", () => {
    const container = createContainer();
    const { unmount } = renderAutoScroll(container.root);

    unmount();

    expect(observers[0]?.disconnected).toBe(true);
  });
});
