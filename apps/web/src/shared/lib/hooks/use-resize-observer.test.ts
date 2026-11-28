// @vitest-environment jsdom
import { useEffect } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useResizeObserver } from "./use-resize-observer";

type ObserverRecord = {
  callback: ResizeObserverCallback;
  disconnected: boolean;
  instance: ResizeObserver;
  observed: Element[];
};

let observers: ObserverRecord[] = [];

class FakeResizeObserver {
  readonly record: ObserverRecord;

  constructor(callback: ResizeObserverCallback) {
    this.record = {
      callback,
      disconnected: false,
      instance: this,
      observed: [],
    };
    observers.push(this.record);
  }

  disconnect() {
    this.record.disconnected = true;
  }

  observe(element: Element) {
    this.record.observed.push(element);
  }

  unobserve() {}
}

function domRect(width: number, height: number): DOMRect {
  return {
    bottom: height,
    height,
    left: 0,
    right: width,
    toJSON: () => ({}),
    top: 0,
    width,
    x: 0,
    y: 0,
  };
}

function withSize(node: HTMLElement, width: number, height: number) {
  vi.spyOn(node, "getBoundingClientRect").mockReturnValue(domRect(width, height));
}

function fire(record: ObserverRecord, width: number, height: number) {
  record.callback([{ contentRect: { height, width } } as ResizeObserverEntry], record.instance);
}

describe("useResizeObserver", () => {
  beforeEach(() => {
    observers = [];
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("starts at zero size before an element is attached", () => {
    const { result } = renderHook(() => useResizeObserver<HTMLDivElement>());

    expect(result.current[1]).toEqual({ height: 0, width: 0 });
    expect(observers).toHaveLength(0);
  });

  it("measures the node immediately and starts observing it", () => {
    const { result } = renderHook(() => useResizeObserver<HTMLDivElement>());
    const node = document.createElement("div");
    withSize(node, 120, 40);

    act(() => {
      result.current[0](node);
    });

    expect(result.current[1]).toEqual({ height: 40, width: 120 });
    expect(observers).toHaveLength(1);
    expect(observers[0]?.observed).toEqual([node]);
  });

  it("updates the size from the observer's contentRect", () => {
    const { result } = renderHook(() => useResizeObserver<HTMLDivElement>());
    const node = document.createElement("div");
    withSize(node, 120, 40);
    act(() => {
      result.current[0](node);
    });

    act(() => {
      fire(observers[0]!, 300, 90);
    });

    expect(result.current[1]).toEqual({ height: 90, width: 300 });
  });

  it("does not notify size consumers when the reported size is unchanged", () => {
    let effectRuns = 0;
    const { result } = renderHook(() => {
      const [ref, size] = useResizeObserver<HTMLDivElement>();

      useEffect(() => {
        effectRuns += 1;
      }, [size]);

      return { ref, size };
    });
    const node = document.createElement("div");
    withSize(node, 120, 40);
    act(() => {
      result.current.ref(node);
    });
    const runsAfterAttach = effectRuns;

    act(() => {
      fire(observers[0]!, 120, 40);
    });

    expect(effectRuns).toBe(runsAfterAttach);

    act(() => {
      fire(observers[0]!, 121, 40);
    });
    expect(effectRuns).toBe(runsAfterAttach + 1);
    expect(result.current.size).toEqual({ height: 40, width: 121 });
  });

  it("disconnects the observer when the node detaches", () => {
    const { result } = renderHook(() => useResizeObserver<HTMLDivElement>());
    const node = document.createElement("div");
    withSize(node, 80, 20);

    let cleanup: () => void = () => {};
    act(() => {
      cleanup = result.current[0](node);
    });

    act(() => {
      cleanup();
    });

    expect(observers[0]?.disconnected).toBe(true);
  });

  it("disconnects the previous observer when a different node is attached", () => {
    const { result } = renderHook(() => useResizeObserver<HTMLDivElement>());
    const first = document.createElement("div");
    const second = document.createElement("section");
    withSize(first, 10, 10);
    withSize(second, 20, 20);

    let cleanup: () => void = () => {};
    act(() => {
      cleanup = result.current[0](first);
    });
    act(() => {
      cleanup();
      result.current[0](second);
    });

    expect(observers).toHaveLength(2);
    expect(observers[0]?.disconnected).toBe(true);
    expect(observers[1]?.observed).toEqual([second]);
    expect(result.current[1]).toEqual({ height: 20, width: 20 });
  });

  it("ignores a null node", () => {
    const { result } = renderHook(() => useResizeObserver<HTMLDivElement>());

    let cleanup: () => void = () => {};
    act(() => {
      cleanup = result.current[0](null);
    });

    expect(observers).toHaveLength(0);
    expect(() => cleanup()).not.toThrow();
  });
});
