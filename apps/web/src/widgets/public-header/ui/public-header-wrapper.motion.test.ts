// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const motion = vi.hoisted(() => ({
  reduced: true,
  useReducedMotion: vi.fn(() => motion.reduced),
}));

vi.mock("motion/react", () => ({
  motion: {
    div: (props: {
      animate?: unknown;
      children?: ReactNode;
      transition?: unknown;
      variants?: { hidden?: { y?: unknown } };
    }) =>
      createElement(
        "div",
        {
          "data-animate": JSON.stringify(props.animate),
          "data-hidden-y": JSON.stringify(props.variants?.hidden?.y),
          "data-testid": "public-header",
          "data-transition": JSON.stringify(props.transition),
        },
        props.children,
      ),
  },
  useMotionValueEvent: vi.fn(),
  useReducedMotion: motion.useReducedMotion,
  useScroll: () => ({ scrollY: { get: () => 0 } }),
}));

import { PublicHeaderWrapper } from "./public-header-wrapper";

describe("PublicHeaderWrapper motion contract", () => {
  beforeEach(() => {
    motion.reduced = true;
    motion.useReducedMotion.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it("drops the slide offset when the user prefers reduced motion", () => {
    render(createElement(PublicHeaderWrapper, null, "header"));

    expect(motion.useReducedMotion).toHaveBeenCalled();
    expect(screen.getByTestId("public-header").getAttribute("data-hidden-y")).toBe("0");
  });

  it("slides the header out when motion is allowed", () => {
    motion.reduced = false;
    render(createElement(PublicHeaderWrapper, null, "header"));

    expect(screen.getByTestId("public-header").getAttribute("data-hidden-y")).toBe('"-100%"');
  });
});
