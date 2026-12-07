// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as ShortcutsModule from "@/shared/config/shortcuts";

import { createMapCommands, resolveMapCommand, useRepoMapHotkeys } from "./use-repo-map-hotkeys";

const mocks = vi.hoisted(() => ({
  fitView: vi.fn(),
  focusSelected: vi.fn(),
  singleKeyShortcuts: true,
  toggleControls: vi.fn(),
  useHotkeys: vi.fn(),
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
}));

vi.mock("react-hotkeys-hook", () => ({ useHotkeys: mocks.useHotkeys }));
vi.mock("./use-map-commands", () => ({
  useMapCommands: () => ({
    fitView: mocks.fitView,
    focusSelected: mocks.focusSelected,
    zoomIn: mocks.zoomIn,
    zoomOut: mocks.zoomOut,
  }),
}));
vi.mock("./use-repo-map.store", () => ({
  useMapControlsActions: () => ({ toggleControls: mocks.toggleControls }),
}));
vi.mock("@/shared/lib/hooks/use-single-key-shortcuts", () => ({
  useSingleKeyShortcuts: () => mocks.singleKeyShortcuts,
}));

const HANDLERS = [
  { handler: "fitView", hotkey: "f>v" },
  { handler: "focusSelected", hotkey: "f>s" },
  { handler: "toggleControls", hotkey: "t>c" },
  { handler: "zoomIn", hotkey: "z>i" },
  { handler: "zoomOut", hotkey: "z>o" },
] as const;

type HotkeyHandler = (event: KeyboardEvent, handler: { hotkey: string }) => void;

function registeredHandler(): HotkeyHandler {
  const call = mocks.useHotkeys.mock.calls[0];
  if (call == null) {
    throw new Error("useHotkeys was not registered");
  }

  return call[1] as HotkeyHandler;
}

function registeredOptions(): Record<string, unknown> {
  const call = mocks.useHotkeys.mock.calls[0];
  if (call == null) {
    throw new Error("useHotkeys was not registered");
  }

  return call[2] as Record<string, unknown>;
}

function pressHotkey(hotkey: string) {
  const event = { stopPropagation: vi.fn() } as unknown as KeyboardEvent;
  registeredHandler()(event, { hotkey });

  return event;
}

describe("resolveMapCommand", () => {
  it("resolves map commands accurately by prefix and key code", () => {
    expect(resolveMapCommand("f", "KeyS")).toBe("focusSelected");
    expect(resolveMapCommand("f", "KeyV")).toBe("fitView");
    expect(resolveMapCommand("t", "KeyC")).toBe("toggleControls");
    expect(resolveMapCommand("z", "KeyI")).toBe("zoomIn");
    expect(resolveMapCommand("z", "KeyO")).toBe("zoomOut");
  });

  it("returns null for unsupported combinations and non-character keys", () => {
    expect(resolveMapCommand("f", "KeyX")).toBeNull();
    expect(resolveMapCommand("unknown", "KeyS")).toBeNull();
    expect(resolveMapCommand("f", "Enter")).toBeNull();
    expect(resolveMapCommand("z", "Escape")).toBeNull();
  });
});

describe("createMapCommands", () => {
  it("maps every map sequence to its command", () => {
    const commands = createMapCommands();

    expect(commands.get("f>s")).toBe("focusSelected");
    expect(commands.get("f>v")).toBe("fitView");
    expect(commands.get("t>c")).toBe("toggleControls");
    expect(commands.get("z>i")).toBe("zoomIn");
    expect(commands.get("z>o")).toBe("zoomOut");
  });

  it("registers every map command exactly once", () => {
    expect(createMapCommands().size).toBe(5);
  });

  it("returns the exact sequence-to-command map", () => {
    expect(createMapCommands()).toStrictEqual(
      new Map([
        ["f>v", "fitView"],
        ["f>s", "focusSelected"],
        ["t>c", "toggleControls"],
        ["z>i", "zoomIn"],
        ["z>o", "zoomOut"],
      ]),
    );
  });
});

describe("createMapCommands with an unparseable sequence", () => {
  afterEach(() => {
    vi.doUnmock("@/shared/config/shortcuts");
    vi.resetModules();
  });

  it("skips a command whose keys do not parse as a two-key sequence", async () => {
    vi.resetModules();
    vi.doMock("@/shared/config/shortcuts", async (importOriginal) => {
      const actual = await importOriginal<typeof ShortcutsModule>();

      return {
        ...actual,
        SHORTCUTS: {
          ...actual.SHORTCUTS,
          zoomOut: { ...actual.SHORTCUTS.zoomOut, keys: "mod+o" },
        },
      };
    });

    const fresh = await import("./use-repo-map-hotkeys");

    expect(fresh.createMapCommands()).toStrictEqual(
      new Map([
        ["f>v", "fitView"],
        ["f>s", "focusSelected"],
        ["t>c", "toggleControls"],
        ["z>i", "zoomIn"],
      ]),
    );
  });
});

describe("useRepoMapHotkeys", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.singleKeyShortcuts = true;
  });

  it("registers the map sequences under the global scope", () => {
    renderHook(() => useRepoMapHotkeys());

    expect(mocks.useHotkeys).toHaveBeenCalledWith("f>v,f>s,t>c,z>i,z>o", expect.any(Function), {
      enabled: true,
      enableOnFormTags: false,
      preventDefault: true,
      scopes: "global",
      sequenceTimeoutMs: 1000,
    });
  });

  it("disables the hotkeys when single-key shortcuts are turned off", () => {
    mocks.singleKeyShortcuts = false;

    renderHook(() => useRepoMapHotkeys());

    expect(registeredOptions()).toStrictEqual({
      enabled: false,
      enableOnFormTags: false,
      preventDefault: true,
      scopes: "global",
      sequenceTimeoutMs: 1000,
    });
  });

  it.each(HANDLERS)("routes the $hotkey sequence to $handler", ({ handler, hotkey }) => {
    renderHook(() => useRepoMapHotkeys());

    const event = pressHotkey(hotkey);

    expect(mocks[handler]).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);

    for (const other of HANDLERS.filter((entry) => entry.handler !== handler)) {
      expect(mocks[other.handler]).not.toHaveBeenCalled();
    }
  });

  it("ignores a hotkey that is not in the command table", () => {
    renderHook(() => useRepoMapHotkeys());

    const event = pressHotkey("x>q");

    for (const { handler } of HANDLERS) {
      expect(mocks[handler]).not.toHaveBeenCalled();
    }
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });
});
