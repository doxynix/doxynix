// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { DEFAULT_APPEARANCE, STORAGE_KEY } from "@/shared/lib/appearance-preferences";

import {
  replaceAppearancePreferences,
  useAppearancePreferences,
} from "./use-appearance-preferences";
import { useSingleKeyShortcuts } from "./use-single-key-shortcuts";

describe("useSingleKeyShortcuts", () => {
  beforeEach(() => {
    replaceAppearancePreferences(DEFAULT_APPEARANCE);
  });

  it("returns true for the default preferences", () => {
    const { result } = renderHook(() => useSingleKeyShortcuts());

    expect(result.current).toBe(true);
  });

  it("follows a preference update made from this tab", () => {
    const { result } = renderHook(() => {
      const enabled = useSingleKeyShortcuts();

      return { enabled, update: useAppearancePreferences().update };
    });

    act(() => {
      result.current.update({ singleKeyShortcuts: false });
    });

    expect(result.current.enabled).toBe(false);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}")).toMatchObject({
      singleKeyShortcuts: false,
    });
  });

  it("reflects a preference written by another tab", () => {
    const { result } = renderHook(() => useSingleKeyShortcuts());
    expect(result.current).toBe(true);

    act(() => {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...DEFAULT_APPEARANCE, singleKeyShortcuts: false }),
      );
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
    });

    expect(result.current).toBe(false);
  });
});
