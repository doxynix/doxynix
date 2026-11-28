// @vitest-environment jsdom
import { type ComponentType, createElement, type PropsWithChildren } from "react";
import { fireEvent, renderHook, waitFor } from "@testing-library/react";
import { HotkeysProvider } from "react-hotkeys-hook";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_APPEARANCE } from "@/shared/lib/appearance-preferences";
import { replaceAppearancePreferences } from "@/shared/lib/hooks/use-appearance-preferences";

import {
  createActionCommands,
  processGlobalHotkeySequence,
  useGlobalActionsHotkeys,
} from "./use-actions-hotkeys";

const mocks = vi.hoisted(() => ({
  onAction: vi.fn(),
  setOpen: vi.fn(),
}));

vi.mock("@/entities/repo/model/use-create-repo-dialog.store", () => ({
  useCreateRepoActions: () => ({ setOpen: mocks.setOpen }),
}));

type ProviderProps = PropsWithChildren<{ initiallyActiveScopes?: string[] }>;

const Provider = HotkeysProvider as ComponentType<ProviderProps>;

function wrapper({ children }: ProviderProps) {
  return createElement(Provider, { initiallyActiveScopes: ["global"] }, children);
}

function press(code: string) {
  fireEvent.keyDown(document, { code, key: code.slice(3).toLowerCase() });
}

function pressCreateRepo() {
  press("KeyC");
  press("KeyR");
}

describe("processGlobalHotkeySequence", () => {
  it("should return ignore action when prefix is missing", () => {
    const result = processGlobalHotkeySequence(null, "KeyR");
    expect(result).toEqual({ action: "ignore" });
  });

  it("should successfully execute command on valid c + r sequence", () => {
    const result = processGlobalHotkeySequence("c", "KeyR");
    expect(result).toEqual({ action: "execute", command: "createRepo" });
  });

  it("should reset state when the second key is not an alphabetic letter", () => {
    const result = processGlobalHotkeySequence("c", "Digit1");
    expect(result).toEqual({ action: "reset" });
  });

  it("should reset state when prefix is valid but second letter is wrong", () => {
    const result = processGlobalHotkeySequence("c", "KeyX");
    expect(result).toEqual({ action: "reset" });
  });

  it("should reset state when an unrecognized prefix is provided", () => {
    const result = processGlobalHotkeySequence("x", "KeyR");
    expect(result).toEqual({ action: "reset" });
  });
});

describe("createActionCommands", () => {
  it("should map the create-repository sequence", () => {
    expect(createActionCommands().get("c>r")).toBe("createRepo");
  });

  it("should register every action exactly once", () => {
    expect(createActionCommands().size).toBe(1);
  });
});

describe("useGlobalActionsHotkeys", () => {
  beforeEach(() => {
    replaceAppearancePreferences(DEFAULT_APPEARANCE);
    mocks.onAction.mockReset();
    mocks.setOpen.mockReset();
  });

  it("opens the create-repo dialog after the c then r sequence", async () => {
    renderHook(() => useGlobalActionsHotkeys(mocks.onAction), { wrapper });

    pressCreateRepo();

    await waitFor(() => expect(mocks.setOpen).toHaveBeenCalledWith(true));
    expect(mocks.onAction).toHaveBeenCalledTimes(1);
  });

  it("stays closed for a wrong second key or a lone prefix", async () => {
    renderHook(() => useGlobalActionsHotkeys(mocks.onAction), { wrapper });

    press("KeyC");
    press("KeyX");
    press("KeyR");

    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(mocks.setOpen).not.toHaveBeenCalled();
    expect(mocks.onAction).not.toHaveBeenCalled();
  });

  it("stays closed while a form field has focus", async () => {
    renderHook(() => useGlobalActionsHotkeys(mocks.onAction), { wrapper });
    const input = document.createElement("input");
    document.body.append(input);
    input.focus();

    fireEvent.keyDown(input, { code: "KeyC", key: "c" });
    fireEvent.keyDown(input, { code: "KeyR", key: "r" });

    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(mocks.setOpen).not.toHaveBeenCalled();
  });

  it("stays closed when single-key shortcuts are disabled", async () => {
    replaceAppearancePreferences({ ...DEFAULT_APPEARANCE, singleKeyShortcuts: false });
    renderHook(() => useGlobalActionsHotkeys(mocks.onAction), { wrapper });

    pressCreateRepo();

    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(mocks.setOpen).not.toHaveBeenCalled();
    expect(mocks.onAction).not.toHaveBeenCalled();
  });

  it("still opens the dialog when no onAction callback is provided", async () => {
    renderHook(() => useGlobalActionsHotkeys(), { wrapper });

    pressCreateRepo();

    await waitFor(() => expect(mocks.setOpen).toHaveBeenCalledWith(true));
  });

  it("unregisters the sequence on unmount", async () => {
    const { unmount } = renderHook(() => useGlobalActionsHotkeys(mocks.onAction), { wrapper });

    unmount();
    pressCreateRepo();

    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(mocks.setOpen).not.toHaveBeenCalled();
    expect(mocks.onAction).not.toHaveBeenCalled();
  });
});
