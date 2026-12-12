// @vitest-environment jsdom
import { type ComponentType, createElement, type PropsWithChildren } from "react";
import { act, fireEvent, renderHook } from "@testing-library/react";
import { HotkeysProvider, useHotkeysContext } from "react-hotkeys-hook";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useLayoutHotkeys } from "./use-layout-hotkeys";
import { useOverlayHotkeyScope } from "./use-overlay-hotkey-scope";

const mocks = vi.hoisted(() => ({
  state: {
    commandMenu: false,
    createRepo: false,
    shortcuts: false,
    shortLinks: false,
  },
  toggle: vi.fn(),
  toggleSidebar: vi.fn(),
}));

vi.mock("@/features/command-menu/model/use-command-menu.store", () => ({
  useCommandMenuActions: () => ({ toggle: mocks.toggle }),
  useCommandMenuIsOpen: () => mocks.state.commandMenu,
}));

vi.mock("@/entities/repo/model/use-create-repo-dialog.store", () => ({
  useCreateRepoOpen: () => mocks.state.createRepo,
}));

vi.mock("@/features/short-links/model/use-short-links-dialog.store", () => ({
  useShortLinksDialogIsOpen: () => mocks.state.shortLinks,
}));

vi.mock("@/features/shortcuts/model/use-shortcuts-dialog.store", () => ({
  useShortcutsDialogIsOpen: () => mocks.state.shortcuts,
}));

vi.mock("@/shared/ui/core/sidebar", () => ({
  useSidebar: () => ({ toggleSidebar: mocks.toggleSidebar }),
}));

const OVERLAYS = ["commandMenu", "createRepo", "shortLinks", "shortcuts"] as const;

type OverlayKey = (typeof OVERLAYS)[number];

type ProviderProps = PropsWithChildren<{ initiallyActiveScopes?: string[] }>;

const Provider = HotkeysProvider as ComponentType<ProviderProps>;

function wrapper({ children }: ProviderProps) {
  return createElement(Provider, { initiallyActiveScopes: ["global"] }, children);
}

function renderScope() {
  return renderHook(
    () => {
      const { activeScopes } = useHotkeysContext();
      useOverlayHotkeyScope();

      return activeScopes;
    },
    { wrapper },
  );
}

function sendKeyTo(key: string) {
  fireEvent.keyDown(document, { code: `Key${key.toUpperCase()}`, ctrlKey: true, key });
}

describe("useOverlayHotkeyScope", () => {
  beforeEach(() => {
    mocks.state.commandMenu = false;
    mocks.state.createRepo = false;
    mocks.state.shortLinks = false;
    mocks.state.shortcuts = false;
    mocks.toggle.mockReset();
    mocks.toggleSidebar.mockReset();
  });

  it("leaves the global scope enabled when no overlay is open", () => {
    const { result } = renderScope();

    expect(result.current).toEqual(["global"]);
  });

  it.each(OVERLAYS)("disables the global scope while %s is open", (overlay: OverlayKey) => {
    const { rerender, result } = renderScope();

    mocks.state[overlay] = true;
    rerender();

    expect(result.current).toEqual([]);
  });

  it("restores the global scope after the overlay closes", () => {
    const { rerender, result } = renderScope();

    mocks.state.createRepo = true;
    rerender();
    expect(result.current).toEqual([]);

    mocks.state.createRepo = false;
    rerender();
    expect(result.current).toEqual(["global"]);
  });

  it("keeps the scope disabled until the last overlay closes", () => {
    const { rerender, result } = renderScope();

    mocks.state.commandMenu = true;
    mocks.state.shortcuts = true;
    rerender();
    expect(result.current).toEqual([]);

    mocks.state.commandMenu = false;
    rerender();
    expect(result.current).toEqual([]);

    mocks.state.shortcuts = false;
    rerender();
    expect(result.current).toEqual(["global"]);
  });

  it("re-enables a global scope that was disabled elsewhere", () => {
    const { result } = renderHook(
      () => {
        const { activeScopes } = useHotkeysContext();
        useOverlayHotkeyScope();

        return activeScopes;
      },
      {
        wrapper: ({ children }: ProviderProps) =>
          createElement(Provider, { initiallyActiveScopes: [] }, children),
      },
    );

    expect(result.current).toEqual(["global"]);
  });

  it("suspends global hotkeys while an overlay is open and resumes after it closes", () => {
    const { rerender } = renderHook(
      () => {
        useLayoutHotkeys();
        useOverlayHotkeyScope();
      },
      { wrapper },
    );

    sendKeyTo("b");
    expect(mocks.toggleSidebar).toHaveBeenCalledTimes(1);

    act(() => {
      mocks.state.commandMenu = true;
    });
    rerender();
    sendKeyTo("b");
    expect(mocks.toggleSidebar).toHaveBeenCalledTimes(1);

    act(() => {
      mocks.state.commandMenu = false;
    });
    rerender();
    sendKeyTo("b");
    expect(mocks.toggleSidebar).toHaveBeenCalledTimes(2);
  });
});
