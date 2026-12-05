// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const APPLIED_ATTRIBUTES = [
  "data-radius",
  "data-text-scale",
  "data-theme",
  "data-border-contrast",
  "data-reduce-motion",
  "data-pointer-cursor",
  "data-underline-links",
  "data-appearance-transition",
] as const;

let cleanupRoots: (() => void) | null = null;

async function load() {
  vi.resetModules();

  const React = await import("react");
  const server = await import("react-dom/server");
  const rtl = await import("@testing-library/react");
  const hooks = await import("./use-appearance-preferences");
  const lib = await import("@/shared/lib/appearance-preferences");

  cleanupRoots = rtl.cleanup;

  return { ...rtl, ...server, hooks, lib, React };
}

function resetDocumentElement() {
  for (const attribute of APPLIED_ATTRIBUTES) {
    document.documentElement.removeAttribute(attribute);
  }
}

function writeStored(storageKey: string, value: object) {
  localStorage.setItem(storageKey, JSON.stringify(value));
}

beforeEach(() => {
  localStorage.clear();
  resetDocumentElement();
});

afterEach(() => {
  cleanupRoots?.();
  cleanupRoots = null;
});

describe("useAppearancePreferences", () => {
  it("returns the defaults and reports ready after mount", async () => {
    const { hooks, lib, renderHook } = await load();

    const { result } = renderHook(() => hooks.useAppearancePreferences());

    expect(result.current.preferences).toEqual(lib.DEFAULT_APPEARANCE);
    expect(result.current.ready).toBe(true);
  });

  it("hydrates from stored preferences and applies them to the document", async () => {
    const { hooks, lib, renderHook } = await load();
    const stored = {
      ...lib.DEFAULT_APPEARANCE,
      radius: "soft" as const,
      textScale: "large" as const,
    };

    writeStored(lib.STORAGE_KEY, stored);

    const { result } = renderHook(() => hooks.useAppearancePreferences());

    expect(result.current.preferences).toEqual(stored);
    expect(document.documentElement.getAttribute("data-radius")).toBe("soft");
    expect(document.documentElement.getAttribute("data-text-scale")).toBe("large");
  });

  it("merges a partial update, persists the whole set and applies it", async () => {
    const { act, hooks, lib, renderHook } = await load();

    const { result } = renderHook(() => hooks.useAppearancePreferences());

    act(() => {
      result.current.update({ radius: "sharp", textScale: "large" });
    });

    expect(result.current.preferences).toEqual({
      ...lib.DEFAULT_APPEARANCE,
      radius: "sharp",
      textScale: "large",
    });
    expect(JSON.parse(localStorage.getItem(lib.STORAGE_KEY) ?? "{}")).toEqual(
      result.current.preferences,
    );
    expect(document.documentElement.getAttribute("data-radius")).toBe("sharp");
    expect(document.documentElement.getAttribute("data-text-scale")).toBe("large");
  });

  it("updates every subscribed component", async () => {
    const { act, hooks, renderHook } = await load();

    const first = renderHook(() => hooks.useAppearancePreferences());
    const second = renderHook(() => hooks.useAppearancePreferences());

    act(() => {
      first.result.current.update({ radius: "soft" });
    });

    expect(first.result.current.preferences.radius).toBe("soft");
    expect(second.result.current.preferences.radius).toBe("soft");
  });

  it("ignores storage events for unrelated keys", async () => {
    const { act, hooks, lib, renderHook } = await load();

    const { result } = renderHook(() => hooks.useAppearancePreferences());

    act(() => {
      result.current.update({ radius: "soft" });
    });

    writeStored("another-key", { radius: "sharp", textScale: "compact" });
    writeStored(lib.STORAGE_KEY, { ...lib.DEFAULT_APPEARANCE, radius: "sharp" });

    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "another-key" }));
    });

    expect(result.current.preferences.radius).toBe("soft");
    expect(document.documentElement.getAttribute("data-radius")).toBe("soft");
  });

  it("re-reads preferences on a matching storage event", async () => {
    const { act, hooks, lib, renderHook } = await load();

    const { result } = renderHook(() => hooks.useAppearancePreferences());
    const codeTheme = renderHook(() => hooks.useCodeTheme());

    act(() => {
      result.current.update({ radius: "soft" });
    });

    const external = {
      ...lib.DEFAULT_APPEARANCE,
      codeTheme: "one-light" as const,
      radius: "sharp" as const,
      theme: "forest" as const,
    };

    writeStored(lib.STORAGE_KEY, external);

    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: lib.STORAGE_KEY }));
    });

    expect(result.current.preferences.radius).toBe("sharp");
    expect(document.documentElement.getAttribute("data-radius")).toBe("sharp");
    expect(document.documentElement.getAttribute("data-theme")).toBe("forest");
    expect(codeTheme.result.current).toBe("one-light");
  });

  it("stops listening for storage events after unmount", async () => {
    const { act, hooks, lib, renderHook } = await load();

    const { result, unmount } = renderHook(() => hooks.useAppearancePreferences());

    act(() => {
      result.current.update({ radius: "soft" });
    });

    unmount();

    writeStored(lib.STORAGE_KEY, { ...lib.DEFAULT_APPEARANCE, radius: "sharp" });

    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: lib.STORAGE_KEY }));
    });

    expect(document.documentElement.getAttribute("data-radius")).toBe("soft");
  });

  it("republishes the code theme when it changes", async () => {
    const { act, hooks, lib, renderHook } = await load();

    const preferences = renderHook(() => hooks.useAppearancePreferences());
    const codeTheme = renderHook(() => hooks.useCodeTheme());

    expect(codeTheme.result.current).toBe(lib.DEFAULT_APPEARANCE.codeTheme);

    act(() => {
      preferences.result.current.update({ codeTheme: "one-light" });
    });

    expect(codeTheme.result.current).toBe("one-light");
    expect(JSON.parse(localStorage.getItem(lib.STORAGE_KEY) ?? "{}").codeTheme).toBe("one-light");
  });

  it("replaceAppearancePreferences persists, applies and notifies", async () => {
    const { act, hooks, lib, renderHook } = await load();

    const { result } = renderHook(() => hooks.useAppearancePreferences());

    act(() => {
      hooks.replaceAppearancePreferences({
        ...lib.DEFAULT_APPEARANCE,
        radius: "sharp",
        theme: "ocean",
      });
    });

    expect(result.current.preferences.radius).toBe("sharp");
    expect(result.current.preferences.theme).toBe("ocean");
    expect(JSON.parse(localStorage.getItem(lib.STORAGE_KEY) ?? "{}").theme).toBe("ocean");
    expect(document.documentElement.getAttribute("data-theme")).toBe("ocean");
    expect(document.documentElement.getAttribute("data-radius")).toBe("sharp");
  });

  it("only runs the theme transition when the theme mode actually changes", async () => {
    const { act, hooks, renderHook } = await load();

    const { result } = renderHook(() => hooks.useAppearancePreferences());

    act(() => {
      result.current.update({ radius: "soft" });
    });
    expect(document.documentElement.hasAttribute("data-appearance-transition")).toBe(false);

    act(() => {
      result.current.update({ theme: "forest" });
    });
    expect(document.documentElement.hasAttribute("data-appearance-transition")).toBe(true);
    expect(document.documentElement.getAttribute("data-theme")).toBe("forest");
  });

  it("applies the hydrated preferences only once per module", async () => {
    const { hooks, lib, renderHook } = await load();

    renderHook(() => hooks.useAppearancePreferences());

    document.documentElement.setAttribute("data-radius", "sharp");
    renderHook(() => hooks.useAppearancePreferences());

    expect(document.documentElement.getAttribute("data-radius")).toBe("sharp");
    expect(lib.DEFAULT_APPEARANCE.radius).not.toBe("sharp");
  });

  it("renders the server code theme before hydration", async () => {
    const { hooks, lib, React, renderToString } = await load();

    function Probe() {
      return React.createElement("span", null, hooks.useCodeTheme());
    }

    expect(renderToString(React.createElement(Probe))).toBe(
      `<span>${lib.DEFAULT_APPEARANCE.codeTheme}</span>`,
    );
  });

  it("renders the server snapshot before hydration", async () => {
    const { hooks, lib, React, renderToString } = await load();

    function Probe() {
      const { preferences, ready } = hooks.useAppearancePreferences();

      return React.createElement("span", null, `${preferences.theme}:${ready}`);
    }

    expect(renderToString(React.createElement(Probe))).toBe(
      `<span>${lib.DEFAULT_APPEARANCE.theme}:false</span>`,
    );
  });
});
