// @vitest-environment jsdom
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useMounted } from "./use-mounted";

function MountedProbe() {
  return createElement("span", null, String(useMounted()));
}

describe("useMounted", () => {
  it("is true once the component is mounted on the client", () => {
    const { result } = renderHook(() => useMounted());

    expect(result.current).toBe(true);
  });

  it("stays true across re-renders", () => {
    const { result, rerender } = renderHook(() => useMounted());

    rerender();

    expect(result.current).toBe(true);
  });

  it("is false during server rendering", () => {
    expect(renderToString(createElement(MountedProbe))).toBe("<span>false</span>");
  });
});
