// @vitest-environment jsdom
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useModifierKey } from "./use-modifier-key";

function withUserAgent(userAgent: string) {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
}

function currentModifier() {
  return renderHook(() => useModifierKey()).result.current;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useModifierKey", () => {
  it("uses the command glyph on macOS", () => {
    withUserAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15",
    );

    expect(currentModifier()).toBe("⌘");
  });

  it("uses the command glyph on iPhone", () => {
    withUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile/15E148");

    expect(currentModifier()).toBe("⌘");
  });

  it("uses the command glyph on iPad", () => {
    withUserAgent(
      "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
    );

    expect(currentModifier()).toBe("⌘");
  });

  it("uses the command glyph on iPod", () => {
    withUserAgent(
      "Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15",
    );

    expect(currentModifier()).toBe("⌘");
  });

  it("falls back to Ctrl on Windows", () => {
    withUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
    );

    expect(currentModifier()).toBe("Ctrl");
  });

  it("falls back to Ctrl on Linux", () => {
    withUserAgent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0");

    expect(currentModifier()).toBe("Ctrl");
  });

  it("matches the platform token case-insensitively", () => {
    withUserAgent("MACINTOSH-CUSTOM-AGENT");

    expect(currentModifier()).toBe("⌘");
  });

  it("renders Ctrl on the server before the platform is known", () => {
    withUserAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15",
    );

    function Probe() {
      return createElement("span", null, useModifierKey());
    }

    expect(renderToString(createElement(Probe))).toBe("<span>Ctrl</span>");
  });
});
