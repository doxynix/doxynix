// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCopyToClipboard } from "./use-copy-to-clipboard";

const { toastError, useTranslations } = vi.hoisted(() => ({
  toastError: vi.fn(),
  useTranslations: vi.fn(() => (key: string) => key),
}));

vi.mock("next-intl", () => ({ useTranslations }));

vi.mock("sonner", () => ({
  toast: { error: toastError },
}));

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });

  return { promise, resolve };
}

function installClipboard(writeText: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  toastError.mockClear();
  useTranslations.mockClear();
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

  it("reads its copy from the Common namespace", () => {
    renderHook(() => useCopyToClipboard());

    expect(useTranslations).toHaveBeenCalledWith("Common");
  });

  it("does nothing during server-side execution", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    installClipboard(writeText);

    const { result } = renderHook(() => useCopyToClipboard());

    vi.stubGlobal("window", undefined);
    try {
      await expect(result.current.copy("value")).resolves.toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }

    expect(writeText).not.toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("restarts the reset window instead of letting the first timer fire", async () => {
    installClipboard(vi.fn().mockResolvedValue(undefined));

    const { result } = renderHook(() => useCopyToClipboard());

    await act(async () => {
      await result.current.copy("first");
    });

    act(() => {
      vi.advanceTimersByTime(1500);
    });

    await act(async () => {
      await result.current.copy("second");
    });

    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(result.current.isCopied).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1400);
    });
    expect(result.current.isCopied).toBe(false);
  });

  it("clears the pending reset timer on unmount", async () => {
    installClipboard(vi.fn().mockResolvedValue(undefined));

    const { result, unmount } = renderHook(() => useCopyToClipboard());

    await act(async () => {
      await result.current.copy("value");
    });
    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts in the not-copied state", () => {
    installClipboard(vi.fn().mockResolvedValue(undefined));

    const { result } = renderHook(() => useCopyToClipboard());

    expect(result.current.isCopied).toBe(false);
  });

  it("keeps only the latest reset timer when copies overlap", async () => {
    const first = deferred<void>();
    const second = deferred<void>();
    const writeText = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    installClipboard(writeText);

    const { result } = renderHook(() => useCopyToClipboard());
    let firstCopy!: Promise<void>;
    let secondCopy!: Promise<void>;

    act(() => {
      firstCopy = result.current.copy("first");
      secondCopy = result.current.copy("second");
    });

    await act(async () => {
      first.resolve();
      await firstCopy;
    });

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    await act(async () => {
      second.resolve();
      await secondCopy;
    });

    act(() => {
      vi.advanceTimersByTime(1001);
    });
    expect(result.current.isCopied).toBe(true);

    act(() => {
      vi.advanceTimersByTime(999);
    });
    expect(result.current.isCopied).toBe(false);
  });

  it("clears a previously copied state when the clipboard disappears", async () => {
    installClipboard(vi.fn().mockResolvedValue(undefined));

    const { result } = renderHook(() => useCopyToClipboard());

    await act(async () => {
      await result.current.copy("first");
    });
    expect(result.current.isCopied).toBe(true);

    Reflect.deleteProperty(navigator, "clipboard");

    await act(async () => {
      await result.current.copy("second");
    });

    expect(result.current.isCopied).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(toastError).toHaveBeenCalledWith("clipboard_unavailable");
  });
});
