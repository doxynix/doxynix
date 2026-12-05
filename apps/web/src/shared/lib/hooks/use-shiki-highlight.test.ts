// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_APPEARANCE, STORAGE_KEY } from "@/shared/lib/appearance-preferences";

import {
  useShikiHighlight,
  useShikiHtml,
  useShikiTheme,
  useShikiTokenLines,
} from "./use-shiki-highlight";

const { highlight, tokenizeLines } = vi.hoisted(() => ({
  highlight: vi.fn(),
  tokenizeLines: vi.fn(),
}));

const themeState = vi.hoisted(() => ({ resolvedTheme: "dark" as "dark" | "light" | undefined }));

vi.mock("@/shared/lib/client-shiki", () => ({
  clientShiki: { highlight, tokenizeLines },
}));

vi.mock("next-themes", () => ({
  useTheme: () => themeState,
}));

const htmlFor = (code: string, lang: string) => `<pre data-lang="${lang}">${code}</pre>`;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });

  return { promise, resolve };
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  themeState.resolvedTheme = "dark";
  highlight.mockReset();
  tokenizeLines.mockReset();
  highlight.mockImplementation((code: string, lang: string) =>
    Promise.resolve(htmlFor(code, lang)),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useShikiHighlight", () => {
  it("renders pending and highlights only after the delay", async () => {
    const { result } = renderHook(() => useShikiHighlight("const a = 1;", "ts", "dark"));

    expect(result.current.html).toBeNull();
    expect(result.current.pending).toBe(true);

    act(() => {
      vi.advanceTimersByTime(119);
    });
    expect(highlight).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });

    expect(highlight).toHaveBeenCalledWith("const a = 1;", "ts", "dark");
    expect(result.current.html).toBe(htmlFor("const a = 1;", "ts"));
    expect(result.current.pending).toBe(false);
  });

  it("highlights again when the language changes", async () => {
    const { result, rerender } = renderHook(
      ({ lang }) => useShikiHighlight("print(1)", lang, "dark"),
      { initialProps: { lang: "py" } },
    );

    await act(async () => {
      vi.advanceTimersByTime(120);
    });
    expect(result.current.html).toBe(htmlFor("print(1)", "py"));

    rerender({ lang: "ruby" });

    expect(result.current.html).toBeNull();
    expect(result.current.pending).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(highlight).toHaveBeenLastCalledWith("print(1)", "ruby", "dark");
    expect(result.current.html).toBe(htmlFor("print(1)", "ruby"));
  });

  it("does not re-highlight when re-rendered with the same input", async () => {
    const { result, rerender } = renderHook(({ code }) => useShikiHighlight(code, "ts", "dark"), {
      initialProps: { code: "const a = 1;" },
    });

    await act(async () => {
      vi.advanceTimersByTime(120);
    });
    expect(highlight).toHaveBeenCalledTimes(1);

    rerender({ code: "const a = 1;" });
    rerender({ code: "const a = 1;" });

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(highlight).toHaveBeenCalledTimes(1);
    expect(result.current.html).toBe(htmlFor("const a = 1;", "ts"));
    expect(result.current.pending).toBe(false);
  });

  it("drops stale markup as soon as the input changes", async () => {
    const { result, rerender } = renderHook(({ code }) => useShikiHighlight(code, "ts", "dark"), {
      initialProps: { code: "old" },
    });

    await act(async () => {
      vi.advanceTimersByTime(120);
    });
    expect(result.current.html).toBe(htmlFor("old", "ts"));

    rerender({ code: "new" });

    expect(result.current.html).toBeNull();
    expect(result.current.pending).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(result.current.html).toBe(htmlFor("new", "ts"));
  });

  it("settles to no markup when the highlighter cannot handle the language", async () => {
    highlight.mockResolvedValue(null);

    const { result } = renderHook(() => useShikiHighlight("%%%", "totally-made-up", "dark"));

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(result.current.html).toBeNull();
    expect(result.current.pending).toBe(false);
  });

  it("settles to no markup when the highlighter rejects", async () => {
    highlight.mockRejectedValue(new Error("highlighter crashed"));

    const { result } = renderHook(() => useShikiHighlight("code()", "ts", "dark"));

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(result.current.html).toBeNull();
    expect(result.current.pending).toBe(false);
  });

  it("does not highlight while disabled, then catches up when enabled", async () => {
    const { result, rerender } = renderHook(
      ({ enabled }) => useShikiHighlight("code()", "ts", "dark", { enabled }),
      { initialProps: { enabled: false } },
    );

    act(() => {
      vi.advanceTimersByTime(120);
    });

    expect(highlight).not.toHaveBeenCalled();
    expect(result.current.pending).toBe(false);
    expect(result.current.html).toBeNull();

    rerender({ enabled: true });

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(highlight).toHaveBeenCalledTimes(1);
    expect(result.current.html).toBe(htmlFor("code()", "ts"));
  });

  it("does not highlight empty code", async () => {
    const { result } = renderHook(() => useShikiHighlight("", "ts", "dark"));

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(highlight).not.toHaveBeenCalled();
    expect(result.current.pending).toBe(false);
    expect(result.current.html).toBeNull();
  });

  it("clears a pending highlight timer on unmount", async () => {
    const { unmount } = renderHook(() => useShikiHighlight("code()", "ts", "dark"));

    expect(vi.getTimerCount()).toBe(1);

    unmount();

    expect(vi.getTimerCount()).toBe(0);

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(highlight).not.toHaveBeenCalled();
  });

  it("does not publish a result that resolves after unmount", async () => {
    const pending = deferred<string | null>();

    highlight.mockReturnValue(pending.promise);

    const { unmount } = renderHook(() => useShikiHighlight("code()", "ts", "dark"));

    await act(async () => {
      vi.advanceTimersByTime(120);
    });
    expect(highlight).toHaveBeenCalledTimes(1);

    unmount();

    await act(async () => {
      pending.resolve("<pre>late</pre>");
      await pending.promise;
    });

    expect(highlight).toHaveBeenCalledTimes(1);
  });
});

describe("useShikiTokenLines", () => {
  it("tokenizes with the resolved app tone", async () => {
    themeState.resolvedTheme = "light";
    tokenizeLines.mockResolvedValue([[{ content: "a" }]]);

    const { result } = renderHook(() => useShikiTokenLines("a", "ts"));

    expect(result.current).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(tokenizeLines).toHaveBeenCalledWith("a", "ts", "light");
    expect(result.current).toEqual([[{ content: "a" }]]);
  });

  it("honours an explicit code theme that matches the app tone", async () => {
    themeState.resolvedTheme = "light";
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_APPEARANCE, codeTheme: "one-light" }),
    );
    tokenizeLines.mockResolvedValue([[{ content: "a" }]]);

    renderHook(() => useShikiTokenLines("a", "ts"));

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(tokenizeLines).toHaveBeenCalledWith("a", "ts", "one-light");
  });

  it("does not tokenize while disabled", async () => {
    themeState.resolvedTheme = "light";
    tokenizeLines.mockResolvedValue([[{ content: "a" }]]);

    const { result } = renderHook(() => useShikiTokenLines("a", "ts", false));

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(tokenizeLines).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
  });
});

describe("useShikiHtml", () => {
  it("highlights with the resolved app tone by default", async () => {
    themeState.resolvedTheme = "light";

    const { result } = renderHook(() => useShikiHtml("code()", "ts"));

    expect(result.current).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(highlight).toHaveBeenCalledWith("code()", "ts", "light");
    expect(result.current).toBe(htmlFor("code()", "ts"));
  });

  it("stays empty when disabled", async () => {
    const { result } = renderHook(() => useShikiHtml("code()", "ts", false));

    await act(async () => {
      vi.advanceTimersByTime(120);
    });

    expect(highlight).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
  });
});

describe("useShikiTheme", () => {
  it("uses the app tone when the code theme is auto", () => {
    themeState.resolvedTheme = "light";
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_APPEARANCE, codeTheme: "auto" }));

    const { result } = renderHook(() => useShikiTheme());

    expect(result.current).toBe("light");
  });

  it("uses the dark app tone when the code theme is auto", () => {
    themeState.resolvedTheme = "dark";
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_APPEARANCE, codeTheme: "auto" }));

    const { result } = renderHook(() => useShikiTheme());

    expect(result.current).toBe("dark");
  });

  it("uses a matching explicit code theme", () => {
    themeState.resolvedTheme = "light";
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_APPEARANCE, codeTheme: "one-light" }),
    );

    const { result } = renderHook(() => useShikiTheme());

    expect(result.current).toBe("one-light");
  });

  it("falls back to the app tone for a code theme of the opposite tone", () => {
    themeState.resolvedTheme = "dark";
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_APPEARANCE, codeTheme: "one-light" }),
    );

    const { result } = renderHook(() => useShikiTheme());

    expect(result.current).toBe("dark");
  });
});
