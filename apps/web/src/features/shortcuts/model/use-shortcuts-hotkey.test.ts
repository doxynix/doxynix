// @vitest-environment jsdom
import { type ComponentType, createElement, type PropsWithChildren } from "react";
import { fireEvent, renderHook } from "@testing-library/react";
import { HotkeysProvider } from "react-hotkeys-hook";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useShortcutsHotkey } from "./use-shortcuts-hotkey";

const mocks = vi.hoisted(() => ({
  toggle: vi.fn(),
}));

vi.mock("./use-shortcuts-dialog.store", () => ({
  useShortcutsDialogActions: () => ({ toggle: mocks.toggle }),
}));

type ProviderProps = PropsWithChildren<{ initiallyActiveScopes?: string[] }>;

const Provider = HotkeysProvider as ComponentType<ProviderProps>;

function wrapper({ children }: PropsWithChildren) {
  return createElement(Provider, {}, children);
}

function pressShortcutsHelp(options: { repeat?: boolean } = {}) {
  return fireEvent.keyDown(document, {
    code: "Slash",
    key: "?",
    repeat: options.repeat ?? false,
    shiftKey: true,
  });
}

describe("useShortcutsHotkey", () => {
  beforeEach(() => {
    mocks.toggle.mockReset();
  });

  it("toggles the shortcuts dialog for Shift+?", () => {
    renderHook(() => useShortcutsHotkey(), { wrapper });

    pressShortcutsHelp();

    expect(mocks.toggle).toHaveBeenCalledTimes(1);
  });

  it("ignores a held repeat keystroke", () => {
    renderHook(() => useShortcutsHotkey(), { wrapper });

    pressShortcutsHelp({ repeat: true });
    expect(mocks.toggle).not.toHaveBeenCalled();

    pressShortcutsHelp();

    expect(mocks.toggle).toHaveBeenCalledTimes(1);
  });

  it("ignores the keystroke while a form field has focus", () => {
    renderHook(() => useShortcutsHotkey(), { wrapper });
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();

    fireEvent.keyDown(input, { code: "Slash", key: "?", shiftKey: true });

    expect(mocks.toggle).not.toHaveBeenCalled();
    input.remove();
  });

  it("does nothing while the hotkey is disabled and works after enabling", () => {
    const { rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useShortcutsHotkey(enabled),
      {
        initialProps: { enabled: false },
        wrapper,
      },
    );

    pressShortcutsHelp();
    expect(mocks.toggle).not.toHaveBeenCalled();

    rerender({ enabled: true });
    pressShortcutsHelp();

    expect(mocks.toggle).toHaveBeenCalledTimes(1);
  });

  it("stops toggling after unmount", () => {
    const { unmount } = renderHook(() => useShortcutsHotkey(), { wrapper });

    unmount();
    pressShortcutsHelp();

    expect(mocks.toggle).not.toHaveBeenCalled();
  });
});
