// @vitest-environment jsdom
import { type ComponentType, createElement, type PropsWithChildren } from "react";
import { fireEvent, renderHook } from "@testing-library/react";
import { HotkeysProvider } from "react-hotkeys-hook";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useShortLinksHotkey } from "./use-short-links-hotkey";

const mocks = vi.hoisted(() => ({
  setOpen: vi.fn(),
}));

vi.mock("./use-short-links-dialog.store", () => ({
  useShortLinksDialogActions: () => ({ setOpen: mocks.setOpen }),
}));

type ProviderProps = PropsWithChildren<{ initiallyActiveScopes?: string[] }>;

const Provider = HotkeysProvider as ComponentType<ProviderProps>;

function wrapperFor(scopes: string[]) {
  return function Wrapper({ children }: PropsWithChildren) {
    return createElement(Provider, { initiallyActiveScopes: scopes }, children);
  };
}

function pressShortLinks(options: { repeat?: boolean } = {}) {
  return fireEvent.keyDown(document, {
    code: "Slash",
    ctrlKey: true,
    key: "/",
    repeat: options.repeat ?? false,
  });
}

describe("useShortLinksHotkey", () => {
  beforeEach(() => {
    mocks.setOpen.mockReset();
  });

  it("opens the short-links dialog for mod+/", () => {
    renderHook(() => useShortLinksHotkey(), { wrapper: wrapperFor(["global"]) });

    pressShortLinks();

    expect(mocks.setOpen).toHaveBeenCalledWith(true);
  });

  it("ignores a held repeat keystroke", () => {
    renderHook(() => useShortLinksHotkey(), { wrapper: wrapperFor(["global"]) });

    pressShortLinks({ repeat: true });
    expect(mocks.setOpen).not.toHaveBeenCalled();

    pressShortLinks();

    expect(mocks.setOpen).toHaveBeenCalledTimes(1);
  });

  it("ignores the keystroke while a form field has focus", () => {
    renderHook(() => useShortLinksHotkey(), { wrapper: wrapperFor(["global"]) });
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();

    fireEvent.keyDown(input, { code: "Slash", ctrlKey: true, key: "/" });

    expect(mocks.setOpen).not.toHaveBeenCalled();
    input.remove();
  });

  it("ignores the keystroke outside the global scope", () => {
    renderHook(() => useShortLinksHotkey(), { wrapper: wrapperFor([]) });

    pressShortLinks();

    expect(mocks.setOpen).not.toHaveBeenCalled();
  });

  it("stops opening after unmount", () => {
    const { unmount } = renderHook(() => useShortLinksHotkey(), {
      wrapper: wrapperFor(["global"]),
    });

    unmount();
    pressShortLinks();

    expect(mocks.setOpen).not.toHaveBeenCalled();
  });
});
