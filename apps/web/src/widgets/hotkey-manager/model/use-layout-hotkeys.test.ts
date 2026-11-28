// @vitest-environment jsdom
import { type ComponentType, createElement, type PropsWithChildren } from "react";
import { fireEvent, renderHook } from "@testing-library/react";
import { HotkeysProvider } from "react-hotkeys-hook";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useLayoutHotkeys } from "./use-layout-hotkeys";

const mocks = vi.hoisted(() => ({
  toggle: vi.fn(),
  toggleSidebar: vi.fn(),
}));

vi.mock("@/shared/ui/core/sidebar", () => ({
  useSidebar: () => ({ toggleSidebar: mocks.toggleSidebar }),
}));

vi.mock("@/features/command-menu/model/use-command-menu.store", () => ({
  useCommandMenuActions: () => ({ toggle: mocks.toggle }),
}));

type ProviderProps = PropsWithChildren<{ initiallyActiveScopes?: string[] }>;

const Provider = HotkeysProvider as ComponentType<ProviderProps>;

function wrapper({ children }: ProviderProps) {
  return createElement(Provider, { initiallyActiveScopes: ["global"] }, children);
}

function pressCtrl(key: string, init: KeyboardEventInit = {}) {
  fireEvent.keyDown(document, { code: `Key${key.toUpperCase()}`, ctrlKey: true, key, ...init });
}

describe("useLayoutHotkeys", () => {
  beforeEach(() => {
    mocks.toggle.mockReset();
    mocks.toggleSidebar.mockReset();
  });

  it("toggles the sidebar on mod+b", () => {
    renderHook(() => useLayoutHotkeys(), { wrapper });

    pressCtrl("b");

    expect(mocks.toggleSidebar).toHaveBeenCalledTimes(1);
  });

  it("toggles the command menu on mod+k", () => {
    renderHook(() => useLayoutHotkeys(), { wrapper });

    pressCtrl("k");

    expect(mocks.toggle).toHaveBeenCalledTimes(1);
    expect(mocks.toggleSidebar).not.toHaveBeenCalled();
  });

  it("ignores keys that are not bound", () => {
    renderHook(() => useLayoutHotkeys(), { wrapper });

    pressCtrl("x");
    pressCtrl("b", { shiftKey: true });

    expect(mocks.toggleSidebar).not.toHaveBeenCalled();
    expect(mocks.toggle).not.toHaveBeenCalled();
  });

  it("does not toggle again for an auto-repeated keydown", () => {
    renderHook(() => useLayoutHotkeys(), { wrapper });

    pressCtrl("b", { repeat: true });

    expect(mocks.toggleSidebar).not.toHaveBeenCalled();
  });

  it("does not open the command menu on an auto-repeated keydown", () => {
    renderHook(() => useLayoutHotkeys(), { wrapper });

    pressCtrl("k", { repeat: true });

    expect(mocks.toggle).not.toHaveBeenCalled();
  });

  it("prevents the browser default for the bound chords", () => {
    renderHook(() => useLayoutHotkeys(), { wrapper });

    expect(fireEvent.keyDown(document, { code: "KeyB", ctrlKey: true, key: "b" })).toBe(false);
    expect(fireEvent.keyDown(document, { code: "KeyK", ctrlKey: true, key: "k" })).toBe(false);
  });

  it("fires while an input is focused", () => {
    renderHook(() => useLayoutHotkeys(), { wrapper });
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();

    fireEvent.keyDown(input, { code: "KeyB", ctrlKey: true, key: "b" });
    fireEvent.keyDown(input, { code: "KeyK", ctrlKey: true, key: "k" });

    expect(mocks.toggleSidebar).toHaveBeenCalledTimes(1);
    expect(mocks.toggle).toHaveBeenCalledTimes(1);
  });

  it("fires from a contenteditable element", () => {
    renderHook(() => useLayoutHotkeys(), { wrapper });
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    // jsdom does not implement isContentEditable, so mirror a browser explicitly.
    Object.defineProperty(editor, "isContentEditable", { value: true });
    document.body.append(editor);

    fireEvent.keyDown(editor, { code: "KeyB", ctrlKey: true, key: "b" });

    expect(mocks.toggleSidebar).toHaveBeenCalledTimes(1);
  });

  it("stays inert outside the global scope", () => {
    renderHook(() => useLayoutHotkeys(), {
      wrapper: ({ children }: ProviderProps) =>
        createElement(Provider, { initiallyActiveScopes: ["other"] }, children),
    });

    pressCtrl("b");

    expect(mocks.toggleSidebar).not.toHaveBeenCalled();
  });

  it("unregisters both hotkeys on unmount", () => {
    const { unmount } = renderHook(() => useLayoutHotkeys(), { wrapper });

    pressCtrl("b");
    expect(mocks.toggleSidebar).toHaveBeenCalledTimes(1);

    unmount();
    pressCtrl("b");
    pressCtrl("k");

    expect(mocks.toggleSidebar).toHaveBeenCalledTimes(1);
    expect(mocks.toggle).not.toHaveBeenCalled();
  });
});
