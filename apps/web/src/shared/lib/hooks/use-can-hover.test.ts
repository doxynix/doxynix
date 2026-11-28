// @vitest-environment jsdom
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useCanHover } from "./use-can-hover";

type Listener = (event: MediaQueryListEvent) => void;

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");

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
    if (query !== "(hover: hover)") {
      return { matches: false, media: query } as MediaQueryList;
    }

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

function HoverProbe() {
  return createElement("span", null, String(useCanHover()));
}

afterEach(() => {
  vi.restoreAllMocks();

  if (originalMatchMedia) {
    Object.defineProperty(window, "matchMedia", originalMatchMedia);
  } else {
    Reflect.deleteProperty(window, "matchMedia");
  }
});

describe("useCanHover", () => {
  it("reads the initial hover capability", () => {
    const media = installMatchMedia(true);

    const { result } = renderHook(() => useCanHover());

    expect(result.current).toBe(true);
    expect(media.matchMedia).toHaveBeenCalledWith("(hover: hover)");
  });

  it("reports false for a touch-only device", () => {
    installMatchMedia(false);

    const { result } = renderHook(() => useCanHover());

    expect(result.current).toBe(false);
  });

  it("updates when the hover media query changes", () => {
    const media = installMatchMedia(true);
    const { result } = renderHook(() => useCanHover());

    media.change(false);
    expect(result.current).toBe(false);

    media.change(true);
    expect(result.current).toBe(true);
  });

  it("removes the media listener on unmount", () => {
    const media = installMatchMedia(true);
    const { unmount } = renderHook(() => useCanHover());

    expect(media.listeners.size).toBe(1);

    unmount();

    expect(media.listeners.size).toBe(0);
    expect(media.mql.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
  });

  it("assumes hover on the server", () => {
    expect(renderToString(createElement(HoverProbe))).toBe("<span>true</span>");
  });
});
