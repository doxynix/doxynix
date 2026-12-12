// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useIntersectionObserver } from "./use-intersection-observer";

type ObserverRecord = {
  callback: IntersectionObserverCallback;
  disconnected: boolean;
  instance: IntersectionObserver;
  observed: Element[];
  options: IntersectionObserverInit | undefined;
  unobserved: Element[];
};

let observers: ObserverRecord[] = [];

class FakeIntersectionObserver {
  readonly record: ObserverRecord;

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.record = {
      callback,
      disconnected: false,
      instance: this as unknown as IntersectionObserver,
      observed: [],
      options,
      unobserved: [],
    };
    observers.push(this.record);
  }

  disconnect() {
    this.record.disconnected = true;
  }

  observe(element: Element) {
    this.record.observed.push(element);
  }

  unobserve(element: Element) {
    this.record.unobserved.push(element);
  }
}

function fire(record: ObserverRecord, entries: IntersectionObserverEntry[]) {
  record.callback(entries, record.instance);
}

function entry(target: Element, isIntersecting: boolean): IntersectionObserverEntry {
  return { isIntersecting, target } as IntersectionObserverEntry;
}

describe("useIntersectionObserver", () => {
  beforeEach(() => {
    observers = [];
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("constructs one observer with the supplied options", () => {
    const options: IntersectionObserverInit = { rootMargin: "10px", threshold: 0.5 };

    renderHook(() => useIntersectionObserver(vi.fn(), options));

    expect(observers).toHaveLength(1);
    expect(observers[0]?.options).toEqual(options);
  });

  it("delegates observe and unobserve to the observer", () => {
    const { result } = renderHook(() => useIntersectionObserver(vi.fn()));
    const element = document.createElement("div");

    act(() => {
      result.current.observe(element);
    });
    expect(observers[0]?.observed).toEqual([element]);

    act(() => {
      result.current.unobserve(element);
    });
    expect(observers[0]?.unobserved).toEqual([element]);
  });

  it("forwards entries to the callback", () => {
    const callback = vi.fn();
    renderHook(() => useIntersectionObserver(callback));
    const element = document.createElement("div");
    const entries = [entry(element, true)];

    act(() => {
      fire(observers[0]!, entries);
    });

    expect(callback).toHaveBeenCalledWith(entries);
  });

  it("delivers to the newest callback without rebuilding the observer", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ callback }) => useIntersectionObserver(callback), {
      initialProps: { callback: first },
    });
    const element = document.createElement("div");

    rerender({ callback: second });
    expect(observers).toHaveLength(1);

    const entries = [entry(element, false)];
    act(() => {
      fire(observers[0]!, entries);
    });

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(entries);
  });

  it("disconnects on unmount and stops delegating", () => {
    const { result, unmount } = renderHook(() => useIntersectionObserver(vi.fn()));
    const element = document.createElement("div");

    act(() => {
      result.current.observe(element);
    });
    unmount();

    expect(observers[0]?.disconnected).toBe(true);

    act(() => {
      result.current.observe(document.createElement("section"));
    });
    expect(observers[0]?.observed).toEqual([element]);
  });
});
