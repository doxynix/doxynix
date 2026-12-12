// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { calculateScrollStep, easeInOutCubic, smoothScrollTo } from "./scroll";

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");
const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");

function createTarget(top: number): HTMLElement {
  const target = document.createElement("div");
  target.id = "target";
  document.body.append(target);
  vi.spyOn(target, "getBoundingClientRect").mockReturnValue({ top } as DOMRect);
  return target;
}

function setScrollY(value: number): void {
  Object.defineProperty(window, "scrollY", { configurable: true, value });
}

function installMatchMedia(matches: boolean) {
  const matchMedia = vi.fn((_query: string) => ({ matches }));
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: matchMedia,
    writable: true,
  });
  return matchMedia;
}

function installAnimationFrames() {
  const queue: FrameRequestCallback[] = [];
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn((callback: FrameRequestCallback) => {
      queue.push(callback);
      return queue.length;
    }),
  );

  return {
    pending: () => queue.length,
    run: (time: number) => queue.shift()?.(time),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";

  if (originalMatchMedia) {
    Object.defineProperty(window, "matchMedia", originalMatchMedia);
  } else {
    Reflect.deleteProperty(window, "matchMedia");
  }

  if (originalScrollY) {
    Object.defineProperty(window, "scrollY", originalScrollY);
  } else {
    Reflect.deleteProperty(window, "scrollY");
  }
});

describe("easeInOutCubic", () => {
  it("should return 0 at the start of progress", () => {
    expect(easeInOutCubic(0)).toBe(0);
  });

  it("should ease in below the midpoint", () => {
    expect(easeInOutCubic(0.25)).toBe(0.0625);
  });

  it("should return 0.5 at exact midpoint", () => {
    expect(easeInOutCubic(0.5)).toBe(0.5);
  });

  it("should ease out above the midpoint", () => {
    expect(easeInOutCubic(0.75)).toBe(0.9375);
  });

  it("should return 1 at the end of progress", () => {
    expect(easeInOutCubic(1)).toBe(1);
  });
});

describe("calculateScrollStep", () => {
  it("should compute correct intermediate position at half duration", () => {
    const result = calculateScrollStep(1000, 1400, 800, 100, 400);
    expect(result.position).toBe(300);
    expect(result.isFinished).toBe(false);
  });

  it("should mark operation as finished when duration bound is met", () => {
    const result = calculateScrollStep(1000, 1800, 800, 100, 400);
    expect(result.position).toBe(500);
    expect(result.isFinished).toBe(true);
  });

  it("should clip position to distance max cap when duration overflows", () => {
    const result = calculateScrollStep(1000, 2500, 800, 100, 400);
    expect(result.position).toBe(500);
    expect(result.isFinished).toBe(true);
  });
});

describe("smoothScrollTo", () => {
  it("does nothing when window is unavailable", () => {
    vi.stubGlobal("window", undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const getElementById = vi.spyOn(document, "getElementById");

    expect(() => smoothScrollTo("target")).not.toThrow();
    expect(getElementById).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("scrolls when matchMedia is unavailable", () => {
    createTarget(300);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: undefined,
      writable: true,
    });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(window.history, "replaceState").mockImplementation(() => {});

    expect(() => smoothScrollTo("target", 80, 0)).not.toThrow();
    expect(scrollTo).toHaveBeenCalledWith(0, 220);
  });

  it("warns and does not scroll when the target is missing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});

    smoothScrollTo("missing");

    expect(warn).toHaveBeenCalledWith("Element with id #missing not found");
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("scrolls immediately and records the hash when duration is not positive", () => {
    createTarget(300);
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const replaceState = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});

    smoothScrollTo("target", 80, 0);

    expect(scrollTo).toHaveBeenCalledWith(0, 220);
    expect(replaceState).toHaveBeenCalledWith(null, "", "#target");
  });

  it("adds the current scroll offset before subtracting the offset", () => {
    createTarget(300);
    setScrollY(100);
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(window.history, "replaceState").mockImplementation(() => {});

    smoothScrollTo("target", 80, 0);

    expect(scrollTo).toHaveBeenCalledWith(0, 320);
  });

  it("never scrolls above the top of the page", () => {
    createTarget(10);
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(window.history, "replaceState").mockImplementation(() => {});

    smoothScrollTo("target", 80, 0);

    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it("scrolls immediately when reduced motion is preferred", () => {
    createTarget(300);
    const matchMedia = installMatchMedia(true);
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const replaceState = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});

    smoothScrollTo("target", 80, 800);

    expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    expect(scrollTo).toHaveBeenCalledWith(0, 220);
    expect(replaceState).toHaveBeenCalledWith(null, "", "#target");
  });

  it("animates through intermediate positions and writes the hash at the end", () => {
    createTarget(300);
    setScrollY(100);
    const frames = installAnimationFrames();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const replaceState = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});

    smoothScrollTo("target", 80, 800);

    expect(frames.pending()).toBe(1);

    frames.run(1000);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 100);
    expect(frames.pending()).toBe(1);

    frames.run(1400);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 210);
    expect(frames.pending()).toBe(1);

    frames.run(1800);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 320);
    expect(replaceState).toHaveBeenCalledWith(null, "", "#target");
    expect(frames.pending()).toBe(0);
  });
});
