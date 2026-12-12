import type * as ShikiThemesModule from "shiki/themes";
import { describe, expect, it, vi } from "vitest";

import { clientShiki } from "./client-shiki";

const PLAIN_LANGS = ["text", "txt", "plaintext", "plain"];

describe("clientShiki", () => {
  it("resolves to null when the highlighter cannot be created", async () => {
    delete (globalThis as { doxynixClientShiki?: unknown }).doxynixClientShiki;
    vi.resetModules();
    vi.doMock("shiki/core", () => ({
      createHighlighterCore: () => {
        throw new Error("engine unavailable");
      },
    }));

    try {
      const { clientShiki: isolated } = await import("./client-shiki");

      await expect(isolated.highlight("const a = 1;", "javascript", "dark")).resolves.toBeNull();
      await expect(
        isolated.tokenizeLines("const a = 1;", "javascript", "dark"),
      ).resolves.toBeNull();
    } finally {
      vi.doUnmock("shiki/core");
      vi.resetModules();
    }
  });

  it("highlights common languages via the core bundle", async () => {
    const html = await clientShiki.highlight("const a = 1;", "javascript", "dark");

    expect(html).toContain("<pre");
    expect(html).toContain("shiki");
  });

  it("returns null for unknown languages instead of throwing", async () => {
    const html = await clientShiki.highlight("some text", "klingon", "dark");

    expect(html).toBeNull();
  });

  it("loads niche languages on demand (fortran, go)", async () => {
    const fortran = await clientShiki.highlight(
      "program hello\n  print *, 'hi'\nend program hello",
      "fortran",
      "dark",
    );
    expect(fortran).toContain("<pre");

    const go = await clientShiki.highlight("package main\n\nfunc main() {}", "go", "dark");
    expect(go).toContain("<pre");
  });

  it("resolves the golang alias to the go grammar", async () => {
    const html = await clientShiki.highlight("package main\n\nfunc main() {}", "golang", "dark");

    expect(html).toContain("<pre");
    expect(html).toContain("package");
  });

  it("resolves shiki aliases like py and js", async () => {
    const py = await clientShiki.highlight("print('hi')", "py", "dark");
    const js = await clientShiki.highlight("const c = 2;", "js", "dark");

    expect(py).toContain("<pre");
    expect(js).toContain("<pre");
  });

  it("maps light theme to github-light", async () => {
    const html = await clientShiki.highlight("const a = 1;", "typescript", "light");

    expect(html).toContain("github-light");
  });

  it("renders a named code theme", async () => {
    const html = await clientShiki.highlight("const a = 1;", "typescript", "nord");

    expect(html).toContain("nord");
  });

  it("falls back to github-dark when the requested theme cannot be loaded", async () => {
    // breaks when SYSTEM_FALLBACKS.dark stops naming a loadable theme
    const html = await clientShiki.highlight("const a = 1;", "javascript", "not-a-theme" as never);

    expect(html).toContain("github-dark");
    expect(html).not.toContain("not-a-theme");
  });

  it("falls back to github-light when a light theme cannot be loaded", async () => {
    // breaks when SYSTEM_FALLBACKS.light stops naming a loadable theme
    vi.resetModules();
    vi.doMock("shiki/themes", async (importOriginal) => {
      const actual = await importOriginal<typeof ShikiThemesModule>();
      const bundledThemes = { ...actual.bundledThemes };
      delete (bundledThemes as Record<string, unknown>)["ayu-light"];

      return { ...actual, bundledThemes };
    });

    try {
      const { clientShiki: isolated } = await import("./client-shiki");
      const html = await isolated.highlight("const a = 1;", "typescript", "ayu-light");

      expect(html).toContain("github-light");
      expect(html).not.toContain("ayu-light");
    } finally {
      vi.doUnmock("shiki/themes");
      vi.resetModules();
    }
  });

  it.each(PLAIN_LANGS)("treats %s as source text without loading a grammar", async (lang) => {
    const html = await clientShiki.highlight("just text", lang, "dark");

    expect(html).toContain("<pre");
    expect(html).toContain("just text");
  });

  it("shares one load across concurrent requests for the same theme and language", async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () => clientShiki.highlight("fn main() {}", "rust", "poimandres")),
    );

    for (const html of results) {
      expect(html).toContain("poimandres");
    }
  });

  it("tokenizes code into per-line tokens", async () => {
    const lines = await clientShiki.tokenizeLines(
      "const a = 1;\nconst b = 2;",
      "javascript",
      "dark",
    );

    expect(lines).toHaveLength(2);
    expect(lines?.[0]?.map((token) => token.content).join("")).toContain("const a = 1;");
  });

  it("returns null when tokenizing an unknown language", async () => {
    const lines = await clientShiki.tokenizeLines("some text", "klingon", "dark");

    expect(lines).toBeNull();
  });
});
