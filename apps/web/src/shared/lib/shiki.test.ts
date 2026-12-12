import { describe, expect, it, vi } from "vitest";

import { highlightCode } from "@/shared/lib/shiki";

const unstableCacheMock = vi.hoisted(() => vi.fn((fn: () => Promise<string>) => fn));

vi.mock("next/cache", () => ({ unstable_cache: unstableCacheMock }));

describe("highlightCode", () => {
  it("highlights code and returns shiki HTML", async () => {
    const html = await highlightCode("const a = 1;");

    expect(html).toContain("<pre");
    expect(html).toContain("shiki");
  });

  it("maps dark/light tones to the auto code themes", async () => {
    const dark = await highlightCode("const a = 1;");
    const light = await highlightCode("const a = 1;", "typescript", "light");

    expect(dark).toContain("github-dark-default");
    expect(light).toContain("github-light-default");
  });

  it("resolves aliases like py, golang and fortran", async () => {
    const py = await highlightCode("print('hi')", "py");
    const python = await highlightCode("print('hi')", "python");
    const golang = await highlightCode("package main", "golang");
    const go = await highlightCode("package main", "go");
    const fortran = await highlightCode("program hello", "fortran");
    const fortranFree = await highlightCode("program hello", "fortran-free-form");

    expect(py).toBe(python);
    expect(golang).toBe(go);
    expect(fortran).toBe(fortranFree);
    expect(py).not.toBe(go);
  });

  it("does not fall back to plain text for an unknown alias", async () => {
    const py = await highlightCode("print('hi')", "py");
    const plain = await highlightCode("print('hi')", "not-a-real-language");

    expect(py).not.toBe(plain);
  });

  it("uses the text grammar for an unknown language without throwing", async () => {
    const unknown = await highlightCode("plain text", "not-a-real-language");
    const text = await highlightCode("plain text", "text");

    expect(unknown).toBe(text);
  });

  it("defaults to TypeScript", async () => {
    const withDefault = await highlightCode("const a = 1;");
    const explicit = await highlightCode("const a = 1;", "typescript");

    expect(withDefault).toBe(explicit);
  });

  it("keys the cache by code, so different snippets do not collide", async () => {
    const first = await highlightCode("const a = 1;", "ts");
    const second = await highlightCode("const b = 2;", "ts");

    expect(first).not.toBe(second);
  });

  it("highlights niche languages like fortran and go", async () => {
    const fortran = await highlightCode(
      "program hello\n  print *, 'hi'\nend program hello",
      "fortran",
    );
    const go = await highlightCode("package main\n\nfunc main() {}", "go");

    expect(fortran).toContain("<pre");
    expect(go).toContain("<pre");
  });

  it("does not throw for unknown languages and falls back to plain text", async () => {
    const html = await highlightCode("some text", "klingon");

    expect(html).toContain("<pre");
  });

  it("passes cache key parts to unstable_cache", async () => {
    await highlightCode("const c = 3;", "typescript", "light");

    expect(unstableCacheMock).toHaveBeenCalledWith(
      expect.any(Function),
      expect.arrayContaining(["github-light-default", "typescript"]),
      expect.any(Object),
    );
  });
});
