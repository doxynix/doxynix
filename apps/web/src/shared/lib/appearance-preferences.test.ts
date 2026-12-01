// @vitest-environment jsdom
import { runInThisContext } from "node:vm";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AppearanceInputSchema,
  AppearancePatchSchema,
  AppearancePreferencesSchema,
  appearanceBootstrapScript,
  applyAppearancePreferences,
  codeThemeTone,
  DEFAULT_APPEARANCE,
  getCodeTheme,
  isThemeMode,
  readAppearancePreferences,
  STORAGE_KEY,
  subscribeCodeTheme,
  withThemeTransition,
  writeAppearancePreferences,
} from "./appearance-preferences";

type TransitionHost = {
  animate?: (keyframes: unknown, options: unknown) => unknown;
  startViewTransition?: (callback: () => void) => unknown;
};

const THEME_TRANSITION_MS = 320;

function transitionHost(): TransitionHost {
  return document;
}

function stubViewTransition(implementation: (callback: () => void) => unknown): void {
  transitionHost().startViewTransition = implementation;
}

function resetThemeTransition(): void {
  delete transitionHost().startViewTransition;
  delete (document.documentElement as unknown as TransitionHost).animate;
  document.documentElement.removeAttribute("data-appearance-transition");
}

function dataAttributes(): string[] {
  return [...document.documentElement.attributes]
    .map((attribute) => attribute.name)
    .filter((name) => name.startsWith("data-"))
    .sort();
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetThemeTransition();
});

const APPLIED_ATTRIBUTES = [
  "data-radius",
  "data-text-scale",
  "data-theme",
  "data-border-contrast",
  "data-reduce-motion",
  "data-pointer-cursor",
  "data-underline-links",
] as const;

function resetDocumentElement() {
  for (const attribute of APPLIED_ATTRIBUTES) {
    document.documentElement.removeAttribute(attribute);
  }

  document.documentElement.removeAttribute("style");
}

function runBootstrapScript() {
  runInThisContext(appearanceBootstrapScript());
}

describe("appearance preferences", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetDocumentElement();
  });

  it("falls back to defaults when storage is empty", () => {
    expect(readAppearancePreferences()).toEqual(DEFAULT_APPEARANCE);
  });

  it("ignores unknown values coming from storage", () => {
    window.localStorage.setItem(
      "doxynix-appearance",
      JSON.stringify({ accent: "neon", radius: 42, textScale: "huge" }),
    );

    expect(readAppearancePreferences()).toEqual(DEFAULT_APPEARANCE);
  });

  it("round-trips written preferences", () => {
    const preferences = {
      ...DEFAULT_APPEARANCE,
      radius: "soft" as const,
    };

    writeAppearancePreferences(preferences);

    expect(readAppearancePreferences()).toEqual(preferences);
  });

  it("applies radius, scale and motion to the document element", () => {
    applyAppearancePreferences({
      ...DEFAULT_APPEARANCE,
      pointerCursor: true,
      radius: "sharp",
      reduceMotion: true,
      textScale: "large",
      underlineLinks: true,
    });

    const root = document.documentElement;

    expect(root.getAttribute("data-radius")).toBe("sharp");
    expect(root.getAttribute("data-text-scale")).toBe("large");
    expect(root.hasAttribute("data-reduce-motion")).toBe(true);
    expect(root.hasAttribute("data-pointer-cursor")).toBe(true);
    expect(root.hasAttribute("data-underline-links")).toBe(true);
  });

  it("supports sidebar variants", () => {
    const preferences = {
      ...DEFAULT_APPEARANCE,
      sidebarVariant: "floating" as const,
    };

    writeAppearancePreferences(preferences);

    expect(readAppearancePreferences()).toEqual(preferences);
  });

  it("supports a collapsible sidebar mode", () => {
    const preferences = {
      ...DEFAULT_APPEARANCE,
      collapsible: "icon" as const,
    };

    writeAppearancePreferences(preferences);

    expect(readAppearancePreferences()).toEqual(preferences);
  });

  it("falls back to the default collapse mode for unknown values", () => {
    window.localStorage.setItem(
      "doxynix-appearance",
      JSON.stringify({ collapsible: "hidden", sidebarVariant: "glass" }),
    );

    const preferences = readAppearancePreferences();

    expect(preferences.collapsible).toBe(DEFAULT_APPEARANCE.collapsible);
    expect(preferences.sidebarVariant).toBe(DEFAULT_APPEARANCE.sidebarVariant);
  });

  it("removes behaviour toggles when they are off", () => {
    applyAppearancePreferences({
      ...DEFAULT_APPEARANCE,
      pointerCursor: true,
      underlineLinks: true,
    });
    applyAppearancePreferences({
      ...DEFAULT_APPEARANCE,
      pointerCursor: false,
      underlineLinks: false,
    });

    const root = document.documentElement;

    expect(root.hasAttribute("data-pointer-cursor")).toBe(false);
    expect(root.hasAttribute("data-underline-links")).toBe(false);
  });

  it("drops a legacy accent attribute", () => {
    document.documentElement.setAttribute("data-accent", "green");

    applyAppearancePreferences(DEFAULT_APPEARANCE);

    expect(document.documentElement.hasAttribute("data-accent")).toBe(false);
  });

  it("notifies code theme subscribers on write", () => {
    let calls = 0;
    const unsubscribe = subscribeCodeTheme(() => {
      calls += 1;
    });

    writeAppearancePreferences(DEFAULT_APPEARANCE);
    unsubscribe();
    writeAppearancePreferences(DEFAULT_APPEARANCE);

    expect(calls).toBe(1);
  });

  it("persists under the documented storage key", () => {
    writeAppearancePreferences({ ...DEFAULT_APPEARANCE, radius: "soft" });

    const stored = window.localStorage.getItem("doxynix-appearance");

    expect(stored).not.toBeNull();
    expect(JSON.parse(stored as string)).toMatchObject({ radius: "soft" });
  });
});

describe("appearance bootstrap script", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetDocumentElement();
  });

  it("applies every default before hydration", () => {
    runBootstrapScript();

    const root = document.documentElement;

    expect(root.getAttribute("data-radius")).toBe(DEFAULT_APPEARANCE.radius);
    expect(root.getAttribute("data-text-scale")).toBe(DEFAULT_APPEARANCE.textScale);
    expect(root.getAttribute("data-theme")).toBe(DEFAULT_APPEARANCE.theme);
    expect(root.getAttribute("data-border-contrast")).toBe(DEFAULT_APPEARANCE.borderContrast);
    expect(root.hasAttribute("data-reduce-motion")).toBe(DEFAULT_APPEARANCE.reduceMotion);
    expect(root.hasAttribute("data-pointer-cursor")).toBe(DEFAULT_APPEARANCE.pointerCursor);
    expect(root.hasAttribute("data-underline-links")).toBe(DEFAULT_APPEARANCE.underlineLinks);
  });

  it("prefers stored values over defaults", () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ borderContrast: "strong", pointerCursor: false, radius: "soft" }),
    );

    runBootstrapScript();

    const root = document.documentElement;

    expect(root.getAttribute("data-radius")).toBe("soft");
    expect(root.getAttribute("data-border-contrast")).toBe("strong");
    expect(root.hasAttribute("data-pointer-cursor")).toBe(false);
    expect(root.getAttribute("data-theme")).toBe(DEFAULT_APPEARANCE.theme);
  });

  it("falls back to defaults when storage is malformed", () => {
    window.localStorage.setItem(STORAGE_KEY, "not-json");

    expect(runBootstrapScript).not.toThrow();
    expect(document.documentElement.getAttribute("data-radius")).toBe(DEFAULT_APPEARANCE.radius);
  });

  it("matches the attributes applied after hydration", () => {
    const preferences = {
      ...DEFAULT_APPEARANCE,
      borderContrast: "strong" as const,
      pointerCursor: false,
      radius: "soft" as const,
      reduceMotion: true,
      textScale: "large" as const,
      theme: "ocean" as const,
      underlineLinks: true,
    };

    applyAppearancePreferences(preferences);
    const applied = APPLIED_ATTRIBUTES.map((attribute) =>
      document.documentElement.getAttribute(attribute),
    );

    resetDocumentElement();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    runBootstrapScript();

    expect(
      APPLIED_ATTRIBUTES.map((attribute) => document.documentElement.getAttribute(attribute)),
    ).toEqual(applied);
  });
});

describe("appearance schemas", () => {
  it("fills defaults for an empty object", () => {
    expect(AppearancePreferencesSchema.parse({})).toEqual(DEFAULT_APPEARANCE);
  });

  it("resets only the invalid fields", () => {
    const parsed = AppearancePreferencesSchema.parse({
      radius: "square",
      textScale: "large",
      theme: "neon",
    });

    expect(parsed.radius).toBe(DEFAULT_APPEARANCE.radius);
    expect(parsed.theme).toBe(DEFAULT_APPEARANCE.theme);
    expect(parsed.textScale).toBe("large");
  });

  it("strips unknown keys", () => {
    expect(AppearancePreferencesSchema.parse({ accent: "neon" })).toEqual(DEFAULT_APPEARANCE);
  });

  it("rejects invalid input instead of coercing it", () => {
    expect(AppearanceInputSchema.safeParse({ radius: "square" }).success).toBe(false);
  });

  it("requires every field on input", () => {
    expect(AppearanceInputSchema.safeParse({}).success).toBe(false);
  });

  it("accepts a partial patch", () => {
    expect(AppearancePatchSchema.parse({ radius: "soft" })).toEqual({ radius: "soft" });
  });

  it("falls back when a stored enum field is an empty string", () => {
    const parsed = AppearancePreferencesSchema.parse({
      borderContrast: "",
      collapsible: "",
      sidebarVariant: "",
    });

    expect(parsed.borderContrast).toBe(DEFAULT_APPEARANCE.borderContrast);
    expect(parsed.collapsible).toBe(DEFAULT_APPEARANCE.collapsible);
    expect(parsed.sidebarVariant).toBe(DEFAULT_APPEARANCE.sidebarVariant);
  });
});

describe("single-key shortcuts preference", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("is enabled by default", () => {
    expect(readAppearancePreferences().singleKeyShortcuts).toBe(true);
  });

  it("round-trips a disabled value", () => {
    writeAppearancePreferences({ ...DEFAULT_APPEARANCE, singleKeyShortcuts: false });

    expect(readAppearancePreferences().singleKeyShortcuts).toBe(false);
  });
});

describe("theme mode guard", () => {
  it("accepts only the documented modes", () => {
    expect(["light", "dark", "system"].every((value) => isThemeMode(value))).toBe(true);
    expect(isThemeMode("sepia")).toBe(false);
    expect(isThemeMode(undefined)).toBe(false);
  });
});

describe("code theme helpers", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("classifies light, dark and unknown code themes", () => {
    expect(codeThemeTone("github-light-default")).toBe("light");
    expect(codeThemeTone("github-dark-default")).toBe("dark");
    expect(codeThemeTone("does-not-exist")).toBe("dark");
  });

  it("reads the persisted code theme", () => {
    writeAppearancePreferences({ ...DEFAULT_APPEARANCE, codeTheme: "one-light" });

    expect(getCodeTheme()).toBe("one-light");
  });
});

describe("stored preference fallbacks", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetDocumentElement();
  });

  it("keeps every valid field when a single stored field is invalid", () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ codeTheme: "one-light", radius: "square", theme: "neon" }),
    );

    const preferences = readAppearancePreferences();

    expect(preferences.codeTheme).toBe("one-light");
    expect(preferences.radius).toBe(DEFAULT_APPEARANCE.radius);
    expect(preferences.theme).toBe(DEFAULT_APPEARANCE.theme);
    expect(preferences.textScale).toBe(DEFAULT_APPEARANCE.textScale);
  });

  it("keeps a stored strong border contrast", () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ borderContrast: "strong" }));

    expect(readAppearancePreferences().borderContrast).toBe("strong");
  });

  it("falls back to defaults for unparsable JSON", () => {
    window.localStorage.setItem(STORAGE_KEY, "{not json");

    expect(readAppearancePreferences()).toEqual(DEFAULT_APPEARANCE);
  });

  it("falls back to defaults when reading storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });

    expect(readAppearancePreferences()).toEqual(DEFAULT_APPEARANCE);
  });

  it("swallows a write failure without publishing a theme change", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    let calls = 0;
    const unsubscribe = subscribeCodeTheme(() => {
      calls += 1;
    });

    expect(() => writeAppearancePreferences(DEFAULT_APPEARANCE)).not.toThrow();

    unsubscribe();
    expect(calls).toBe(0);
  });
});

describe("preferences without a document", () => {
  it("reads defaults and no-ops a write when window is missing", () => {
    vi.stubGlobal("window", undefined);

    expect(readAppearancePreferences()).toEqual(DEFAULT_APPEARANCE);
    expect(() => writeAppearancePreferences(DEFAULT_APPEARANCE)).not.toThrow();
  });

  it("skips attribute application when document is missing", () => {
    vi.stubGlobal("document", undefined);

    expect(() => applyAppearancePreferences(DEFAULT_APPEARANCE)).not.toThrow();
  });

  it("applies the callback without a document", () => {
    const apply = vi.fn();
    vi.stubGlobal("document", undefined);

    withThemeTransition(apply);

    expect(apply).toHaveBeenCalledTimes(1);
  });
});

describe("applied attributes", () => {
  beforeEach(() => {
    resetDocumentElement();
  });

  it("sets exactly the documented data attributes with every toggle on", () => {
    applyAppearancePreferences({
      ...DEFAULT_APPEARANCE,
      pointerCursor: true,
      reduceMotion: true,
      underlineLinks: true,
    });

    expect(dataAttributes()).toEqual([
      "data-border-contrast",
      "data-pointer-cursor",
      "data-radius",
      "data-reduce-motion",
      "data-text-scale",
      "data-theme",
      "data-underline-links",
    ]);
  });

  it("removes every toggle attribute when the toggles are off", () => {
    applyAppearancePreferences({
      ...DEFAULT_APPEARANCE,
      pointerCursor: false,
      reduceMotion: false,
      underlineLinks: false,
    });

    expect(dataAttributes()).toEqual([
      "data-border-contrast",
      "data-radius",
      "data-text-scale",
      "data-theme",
    ]);
  });
});

describe("bootstrap script escaping", () => {
  it("carries no raw angle bracket that could close the script tag", () => {
    const script = appearanceBootstrapScript();

    expect(script).not.toContain("<");
    expect(script).not.toContain("</script");
  });
});

describe("withThemeTransition", () => {
  beforeEach(() => {
    resetDocumentElement();
    resetThemeTransition();
  });

  it("defers to the reduced-motion media query", () => {
    const apply = vi.fn();
    const viewTransition = vi.fn();
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    stubViewTransition(viewTransition);

    withThemeTransition(apply);

    expect(apply).toHaveBeenCalledTimes(1);
    expect(viewTransition).not.toHaveBeenCalled();
    expect(document.documentElement.hasAttribute("data-appearance-transition")).toBe(false);
  });

  it("defers to the data-reduce-motion attribute", () => {
    const apply = vi.fn();
    const viewTransition = vi.fn();
    document.documentElement.setAttribute("data-reduce-motion", "");
    stubViewTransition(viewTransition);

    withThemeTransition(apply);

    expect(apply).toHaveBeenCalledTimes(1);
    expect(viewTransition).not.toHaveBeenCalled();
  });

  it("runs the callback inside a view transition and animates the new root", async () => {
    const apply = vi.fn();
    const animate = vi.fn();
    const viewTransition = vi.fn((callback: () => void) => {
      callback();
      return { ready: Promise.resolve() };
    });
    Object.defineProperty(document.documentElement, "animate", {
      configurable: true,
      value: animate,
    });
    stubViewTransition(viewTransition);

    withThemeTransition(apply);
    await Promise.resolve();
    await Promise.resolve();

    expect(viewTransition).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.calls[0]?.[0]).toEqual([
      { opacity: 0, scale: 0.995 },
      { opacity: 1, scale: 1 },
    ]);
    expect(animate.mock.calls[0]?.[1]).toMatchObject({
      duration: THEME_TRANSITION_MS,
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
      fill: "forwards",
      pseudoElement: "::view-transition-new(root)",
    });
    expect(document.documentElement.hasAttribute("data-appearance-transition")).toBe(false);
  });

  it("queries the reduced-motion media feature", () => {
    vi.useFakeTimers();
    const matchMedia = vi
      .spyOn(window, "matchMedia")
      .mockReturnValue({ matches: false } as MediaQueryList);

    withThemeTransition(() => undefined);

    expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  });

  it("does not re-apply when startViewTransition returns nothing", () => {
    const apply = vi.fn();
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);
    stubViewTransition((callback) => {
      callback();
      return undefined;
    });

    withThemeTransition(apply);

    expect(apply).toHaveBeenCalledTimes(1);
    expect(document.documentElement.hasAttribute("data-appearance-transition")).toBe(false);
  });

  it("tolerates a view transition object without a ready promise", () => {
    const apply = vi.fn();
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);
    stubViewTransition((callback) => {
      callback();
      return {};
    });

    withThemeTransition(apply);

    expect(apply).toHaveBeenCalledTimes(1);
    expect(document.documentElement.hasAttribute("data-appearance-transition")).toBe(false);
  });

  it("falls back to the attribute transition when the view transition rejects", async () => {
    const apply = vi.fn();
    const animate = vi.fn();
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);
    Object.defineProperty(document.documentElement, "animate", {
      configurable: true,
      value: animate,
    });
    stubViewTransition((callback) => {
      callback();
      return { ready: Promise.reject(new Error("view transition aborted")) };
    });

    withThemeTransition(apply);
    await Promise.resolve();
    await Promise.resolve();

    expect(apply).toHaveBeenCalledTimes(1);
    expect(animate).not.toHaveBeenCalled();
  });

  it("falls back to the attribute transition when startViewTransition throws", () => {
    vi.useFakeTimers();
    const apply = vi.fn();
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);
    stubViewTransition(() => {
      throw new Error("unsupported");
    });

    withThemeTransition(apply);

    expect(apply).toHaveBeenCalledTimes(1);
    expect(document.documentElement.hasAttribute("data-appearance-transition")).toBe(true);

    vi.advanceTimersByTime(THEME_TRANSITION_MS - 1);
    expect(document.documentElement.hasAttribute("data-appearance-transition")).toBe(true);

    vi.advanceTimersByTime(1);
    expect(document.documentElement.hasAttribute("data-appearance-transition")).toBe(false);
  });

  it("uses the attribute transition when the browser has no view transitions", () => {
    vi.useFakeTimers();
    const apply = vi.fn();
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);

    withThemeTransition(apply);

    expect(apply).toHaveBeenCalledTimes(1);
    expect(document.documentElement.hasAttribute("data-appearance-transition")).toBe(true);

    vi.advanceTimersByTime(THEME_TRANSITION_MS);

    expect(document.documentElement.hasAttribute("data-appearance-transition")).toBe(false);
  });
});
