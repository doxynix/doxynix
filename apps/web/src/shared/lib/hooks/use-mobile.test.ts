// @vitest-environment jsdom
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useIsMobile } from "./use-mobile";

type Listener = (event: MediaQueryListEvent) => void;

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");
const originalInnerWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
}

function installMatchMedia(matches: boolean) {
  const listeners = new Set<Listener>();
  const mql = {
    addEventListener: vi.fn((type: string, listener: Listener) => {
      if (type === "change") {
        listeners.add(listener);
      }
    }),
    addListener: vi.fn(),
    dispatchEvent: vi.fn(),
    matches,
    media: "",
    onchange: null,
    removeEventListener: vi.fn((type: string, listener: Listener) => {
      if (type === "change") {
        listeners.delete(listener);
      }
    }),
    removeListener: vi.fn(),
  };
  const matchMedia = vi.fn((query: string) => {
    mql.media = query;

    return mql as unknown as MediaQueryList;
  });

  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: matchMedia,
    writable: true,
  });

  return {
    change(nextMatches: boolean) {
      mql.matches = nextMatches;
      act(() => {
        for (const listener of listeners) {
          listener({ matches: nextMatches, media: mql.media } as MediaQueryListEvent);
        }
      });
    },
    listeners,
    matchMedia,
    mql,
  };
}

function MobileProbe() {
  return createElement("span", null, String(useIsMobile()));
}

beforeEach(() => {
  setViewportWidth(1024);
});

afterEach(() => {
  vi.restoreAllMocks();

  if (originalMatchMedia) {
    Object.defineProperty(window, "matchMedia", originalMatchMedia);
  } else {
    Reflect.deleteProperty(window, "matchMedia");
  }

  if (originalInnerWidth) {
    Object.defineProperty(window, "innerWidth", originalInnerWidth);
  }
});

describe("useIsMobile", () => {
  it("starts true below the 768px breakpoint", () => {
    const media = installMatchMedia(true);

    setViewportWidth(500);

    const { result } = renderHook(() => useIsMobile());

    expect(result.current).toBe(true);
    expect(media.matchMedia).toHaveBeenCalledWith("(max-width: 767px)");
  });

  it("starts false at and above the breakpoint", () => {
    installMatchMedia(false);

    setViewportWidth(768);

    const { result } = renderHook(() => useIsMobile());

    expect(result.current).toBe(false);
  });

  it("updates when the media query changes", () => {
    const media = installMatchMedia(false);

    setViewportWidth(1024);

    const { result } = renderHook(() => useIsMobile());

    expect(result.current).toBe(false);

    setViewportWidth(420);
    media.change(true);

    expect(result.current).toBe(true);

    setViewportWidth(1024);
    media.change(false);

    expect(result.current).toBe(false);
  });

  it("removes the media listener on unmount", () => {
    const media = installMatchMedia(false);
    const { unmount } = renderHook(() => useIsMobile());

    expect(media.listeners.size).toBe(1);

    unmount();

    expect(media.listeners.size).toBe(0);
    expect(media.mql.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
  });

  it("renders the non-mobile server snapshot during SSR", () => {
    setViewportWidth(320);

    expect(renderToString(createElement(MobileProbe))).toBe("<span>false</span>");
  });
});
