// @vitest-environment jsdom
import { type ComponentProps, createElement } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Marquee } from "./marquee";

const label = createElement("span", null, "x");
const plain: ComponentProps<typeof Marquee> = { children: label };
const reversed: ComponentProps<typeof Marquee> = { children: label, reverse: true };

describe("Marquee reverse", () => {
  afterEach(() => {
    cleanup();
  });

  // breaks when: the reverse prop stops feeding the track's class list
  it("reverses the animation direction when reverse is set", () => {
    const { container } = render(createElement(Marquee, reversed));
    const track = container.querySelector("span")?.parentElement;

    expect(track?.className).toContain("[animation-direction:reverse]");
  });

  it("keeps the animation direction when reverse is not set", () => {
    const { container } = render(createElement(Marquee, plain));
    const track = container.querySelector("span")?.parentElement;

    expect(track?.className).not.toContain("[animation-direction:reverse]");
  });
});
