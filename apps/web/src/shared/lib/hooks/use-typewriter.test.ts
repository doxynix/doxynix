// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { nextTypingLength, useTypewriter } from "./use-typewriter";

describe("nextTypingLength", () => {
  it("should advance one plain character at a time", () => {
    expect(nextTypingLength("abc", 0)).toBe(1);
    expect(nextTypingLength("abc", 1)).toBe(2);
    expect(nextTypingLength("hello", 1)).toBe(2);
  });

  it("should skip a whole tag plus one character in a single tick", () => {
    expect(nextTypingLength("<b>hi", 0)).toBe(4);
  });

  it("should skip a whole HTML entity plus the following character", () => {
    expect(nextTypingLength("&amp;x", 0)).toBe(6);
  });

  it("should not fast-forward long or dangling entities", () => {
    expect(nextTypingLength("&abcdefghijkl;z", 0)).toBe(2);
    expect(nextTypingLength("< ", 0)).toBe(2);
  });

  it("should chain consecutive tags and entities in one tick", () => {
    expect(nextTypingLength("<b>&amp;</b>", 0)).toBe(12);
  });
});

describe("useTypewriter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts with nothing displayed", () => {
    const { result } = renderHook(() => useTypewriter("abc", 10));

    expect(result.current).toBe("");
  });

  it("reveals exactly one character per interval boundary", () => {
    const { result } = renderHook(() => useTypewriter("abc", 10));

    act(() => {
      vi.advanceTimersByTime(9);
    });
    expect(result.current).toBe("");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe("a");

    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(result.current).toBe("ab");

    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(result.current).toBe("abc");
  });

  it("stops the interval once the whole target is displayed", () => {
    const { result } = renderHook(() => useTypewriter("ab", 10));

    act(() => {
      vi.advanceTimersByTime(30);
    });
    expect(result.current).toBe("ab");
    expect(vi.getTimerCount()).toBe(0);

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current).toBe("ab");
  });

  it("clears the interval on unmount", () => {
    const { result, unmount } = renderHook(() => useTypewriter("hello", 10));

    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(result.current).toBe("h");
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not schedule anything for blank text", () => {
    const { result } = renderHook(() => useTypewriter("   ", 10));

    expect(vi.getTimerCount()).toBe(0);
    expect(result.current).toBe("");
  });

  it("starts over when the target is replaced", () => {
    const { result, rerender } = renderHook(({ text }) => useTypewriter(text, 10), {
      initialProps: { text: "abc" },
    });

    act(() => {
      vi.advanceTimersByTime(30);
    });
    expect(result.current).toBe("abc");

    rerender({ text: "xy" });
    expect(result.current).toBe("");

    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(result.current).toBe("x");

    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(result.current).toBe("xy");
  });

  it("keeps the typed prefix when the target is extended", () => {
    const { result, rerender } = renderHook(({ text }) => useTypewriter(text, 10), {
      initialProps: { text: "ab" },
    });

    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(result.current).toBe("ab");

    rerender({ text: "abc" });
    expect(result.current).toBe("ab");

    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(result.current).toBe("abc");
  });
});
