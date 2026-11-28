// @vitest-environment jsdom
import { type ComponentType, createElement, type PropsWithChildren } from "react";
import { act, fireEvent, renderHook } from "@testing-library/react";
import { HotkeysProvider } from "react-hotkeys-hook";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { commandMenuItems } from "@/shared/config/navigation";
import { DEFAULT_APPEARANCE } from "@/shared/lib/appearance-preferences";
import { replaceAppearancePreferences } from "@/shared/lib/hooks/use-appearance-preferences";

const mocks = vi.hoisted(() => ({ onAction: vi.fn(), push: vi.fn() }));

vi.mock("@/shared/i18n/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

import {
  createNavigationRoutes,
  processNavigationSequence,
  resolveNavigationRoute,
  useNavigationHotkeys,
} from "./use-navigation-hotkeys";

type ProviderProps = PropsWithChildren<{ initiallyActiveScopes?: string[] }>;

const Provider = HotkeysProvider as ComponentType<ProviderProps>;

function wrapper({ children }: ProviderProps) {
  return createElement(Provider, { initiallyActiveScopes: ["global"] }, children);
}

function press(code: string) {
  fireEvent.keyDown(document, { code, key: code.slice(3).toLowerCase() });
}

function pressGoTo(code: string) {
  press("KeyG");
  press(code);
}

describe("resolveNavigationRoute", () => {
  it("should map every displayed g-sequence to its menu href", () => {
    expect(commandMenuItems.length).toBeGreaterThan(0);

    for (const item of commandMenuItems) {
      if (item.href == null || item.shortcut == null) {
        continue;
      }
      if (!item.shortcut.startsWith("G then ")) {
        continue;
      }

      const key = item.shortcut.slice("G then ".length);
      expect(resolveNavigationRoute("g", `Key${key}`)).toBe(item.href);
    }

    expect(resolveNavigationRoute("g", "KeyO")).toBe("/dashboard");
  });

  it("should return null for unknown keys or invalid prefix structures", () => {
    expect(resolveNavigationRoute("g", "KeyX")).toBeNull();
    expect(resolveNavigationRoute("x", "KeyC")).toBeNull();
    expect(resolveNavigationRoute("g", "Digit1")).toBeNull();
  });

  it("should ignore non-letter key codes whose tail matches a route letter", () => {
    expect(resolveNavigationRoute("g", "Help")).toBeNull();
    expect(processNavigationSequence("g", "Undo")).toEqual({ action: "reset" });
  });
});

describe("processNavigationSequence", () => {
  it("should return ignore action when prefix is absent", () => {
    const result = processNavigationSequence(null, "KeyR");

    expect(result).toEqual({ action: "ignore" });
  });

  it("should return execute action with target path for valid sequence", () => {
    const result = processNavigationSequence("g", "KeyR");

    expect(result).toEqual({ action: "execute", path: "/dashboard/repos" });
  });

  it("should return reset action when second key is invalid or unrecognized", () => {
    const result = processNavigationSequence("g", "KeyX");

    expect(result).toEqual({ action: "reset" });
  });

  it("should resolve the danger-zone sequence", () => {
    expect(processNavigationSequence("g", "KeyZ")).toEqual({
      action: "execute",
      path: "/dashboard/settings/danger-zone",
    });
  });

  it("should return reset action if second input is non-alphabetic", () => {
    const result = processNavigationSequence("g", "Digit2");

    expect(result).toEqual({ action: "reset" });
  });
});

describe("createNavigationRoutes", () => {
  it("should map every displayed g-sequence to its menu href", () => {
    const routes = createNavigationRoutes();

    expect(routes.size).toBeGreaterThan(0);

    for (const item of commandMenuItems) {
      if (item.href == null || item.shortcut == null) {
        continue;
      }
      if (!item.shortcut.startsWith("G then ")) {
        continue;
      }

      const key = item.shortcut.slice("G then ".length).toLowerCase();
      expect(routes.get(`g>${key}`)).toBe(item.href);
    }

    expect(routes.get("g>o")).toBe("/dashboard");
  });

  it("should not register sequences from other groups", () => {
    const routes = createNavigationRoutes();

    expect(routes.has("c>r")).toBe(false);
    expect(routes.has("f>v")).toBe(false);
  });
});

describe("useNavigationHotkeys", () => {
  beforeEach(() => {
    replaceAppearancePreferences(DEFAULT_APPEARANCE);
    mocks.onAction.mockReset();
    mocks.push.mockReset();
  });

  it("navigates to the repos page after the g then r sequence", () => {
    renderHook(() => useNavigationHotkeys(mocks.onAction), { wrapper });

    pressGoTo("KeyR");

    expect(mocks.push).toHaveBeenCalledWith("/dashboard/repos");
    expect(mocks.onAction).toHaveBeenCalledTimes(1);
  });

  it("navigates to the danger zone and the dashboard alias", () => {
    renderHook(() => useNavigationHotkeys(mocks.onAction), { wrapper });

    pressGoTo("KeyZ");
    pressGoTo("KeyO");

    expect(mocks.push.mock.calls).toEqual([["/dashboard/settings/danger-zone"], ["/dashboard"]]);
  });

  it("ignores an unbound second key and a lone prefix", () => {
    renderHook(() => useNavigationHotkeys(mocks.onAction), { wrapper });

    pressGoTo("KeyX");
    press("KeyR");

    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.onAction).not.toHaveBeenCalled();
  });

  it("does not navigate while a form field has focus", () => {
    renderHook(() => useNavigationHotkeys(mocks.onAction), { wrapper });
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();

    fireEvent.keyDown(input, { code: "KeyG", key: "g" });
    fireEvent.keyDown(input, { code: "KeyR", key: "r" });

    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("does not navigate when single-key shortcuts are disabled", () => {
    replaceAppearancePreferences({ ...DEFAULT_APPEARANCE, singleKeyShortcuts: false });
    renderHook(() => useNavigationHotkeys(mocks.onAction), { wrapper });

    pressGoTo("KeyR");

    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("stops navigating once the preference is switched off", () => {
    renderHook(() => useNavigationHotkeys(mocks.onAction), { wrapper });

    pressGoTo("KeyR");
    expect(mocks.push).toHaveBeenCalledTimes(1);

    act(() => {
      replaceAppearancePreferences({ ...DEFAULT_APPEARANCE, singleKeyShortcuts: false });
    });
    pressGoTo("KeyR");

    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it("still navigates when no onAction callback is provided", () => {
    renderHook(() => useNavigationHotkeys(), { wrapper });

    pressGoTo("KeyR");

    expect(mocks.push).toHaveBeenCalledWith("/dashboard/repos");
  });

  it("unregisters the sequences on unmount", () => {
    const { unmount } = renderHook(() => useNavigationHotkeys(mocks.onAction), { wrapper });

    unmount();
    pressGoTo("KeyR");

    expect(mocks.push).not.toHaveBeenCalled();
  });
});
