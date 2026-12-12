// @vitest-environment jsdom
import { type ComponentProps, createElement } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppTooltip } from "@/shared/ui/kit/app-tooltip";

import { TooltipProvider } from "./tooltip";

class StubResizeObserver {
  disconnect() {}
  observe() {}
  unobserve() {}
}

const originalMatchMedia = window.matchMedia;

function hoverCapable() {
  window.matchMedia = (query: string) =>
    ({
      addEventListener: () => undefined,
      dispatchEvent: () => false,
      matches: true,
      media: query,
      onchange: null,
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList;
}

function renderTooltip({ content, delay }: { content: string; delay?: number }) {
  // The prop type requires `children`, but createElement supplies it as the third argument.
  const tooltip = createElement(
    AppTooltip,
    { content, delay } as ComponentProps<typeof AppTooltip>,
    createElement("button", { type: "button" }, "trigger"),
  );

  return render(createElement(TooltipProvider, null, tooltip));
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("tooltip motion", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("ResizeObserver", StubResizeObserver);
    hoverCapable();
  });

  afterEach(() => {
    cleanup();
    window.matchMedia = originalMatchMedia;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("waits the 300 ms default before showing the tooltip", () => {
    renderTooltip({ content: "help" });
    fireEvent.pointerMove(screen.getByRole("button", { name: "trigger" }), {
      pointerType: "mouse",
    });

    advance(299);
    expect(screen.queryByRole("tooltip")).toBeNull();

    advance(1);
    expect(screen.getByRole("tooltip").textContent).toBe("help");
  });

  it("honours a caller-supplied delay instead of the default", () => {
    renderTooltip({ content: "help", delay: 1000 });
    fireEvent.pointerMove(screen.getByRole("button", { name: "trigger" }), {
      pointerType: "mouse",
    });

    advance(999);
    expect(screen.queryByRole("tooltip")).toBeNull();

    advance(1);
    expect(screen.getByRole("tooltip").textContent).toBe("help");
  });

  it("scales from the popper origin Radix computes for the trigger", () => {
    renderTooltip({ content: "help" });
    fireEvent.pointerMove(screen.getByRole("button", { name: "trigger" }), {
      pointerType: "mouse",
    });
    advance(300);

    const tooltip = screen.getByRole("tooltip");

    expect(tooltip.style.getPropertyValue("--radix-tooltip-content-transform-origin")).toBe(
      "var(--radix-popper-transform-origin)",
    );
    expect(tooltip.className).toContain("origin-(--radix-tooltip-content-transform-origin)");
  });
});
