// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCopyToClipboard } from "./use-copy-to-clipboard";

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("sonner", () => ({
  toast: { error: toastError },
}));

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

function installClipboard(writeText: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  toastError.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();

  if (originalClipboard) {
    Object.defineProperty(navigator, "clipboard", originalClipboard);
  } else {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

describe("useCopyToClipboard", () => {
  it("writes the exact text to the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    installClipboard(writeText);

    const { result } = renderHook(() => useCopyToClipboard());
    const text = "line one\nline two — ünïcode ✂️";

    await act(async () => {
      await result.current.copy(text);
    });

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(text);
  });

  it("flips copied on for the default 2000ms window", async () => {
    installClipboard(vi.fn().mockResolvedValue(undefined));

    const { result } = renderHook(() => useCopyToClipboard());

    await act(async () => {
      await result.current.copy("value");
    });
    expect(result.current.isCopied).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(result.current.isCopied).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.isCopied).toBe(false);
  });

  it("honours a custom timeout", async () => {
    installClipboard(vi.fn().mockResolvedValue(undefined));

    const { result } = renderHook(() => useCopyToClipboard(500));

    await act(async () => {
      await result.current.copy("value");
    });

    act(() => {
      vi.advanceTimersByTime(499);
    });
    expect(result.current.isCopied).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.isCopied).toBe(false);
  });

  it("does not throw when the clipboard rejects, and resets copied", async () => {
    const failure = new Error("denied");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(failure);

    installClipboard(writeText);

    const { result } = renderHook(() => useCopyToClipboard());

    await act(async () => {
      await result.current.copy("first");
    });
    expect(result.current.isCopied).toBe(true);

    await act(async () => {
      await expect(result.current.copy("second")).resolves.toBeUndefined();
    });

    expect(result.current.isCopied).toBe(false);
    expect(toastError).toHaveBeenCalledWith("copy_failed");
    expect(consoleError).toHaveBeenCalledWith("Failed to copy:", failure);
  });

  it("reports an unavailable clipboard without attempting a write", async () => {
    Reflect.deleteProperty(navigator, "clipboard");

    const { result } = renderHook(() => useCopyToClipboard());

    await act(async () => {
      await expect(result.current.copy("value")).resolves.toBeUndefined();
    });

    expect(toastError).toHaveBeenCalledWith("clipboard_unavailable");
    expect(result.current.isCopied).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
