import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadPython: vi.fn(async () => ({ language: "python" })),
  loadTypeScript: vi.fn(async () => ({ language: "typescript" })),
}));

vi.mock("@codemirror/language-data", () => ({
  languages: [
    {
      alias: ["ts", "typescript"],
      extensions: ["ts", "mts"],
      load: mocks.loadTypeScript,
      name: "TypeScript",
    },
    { alias: ["py"], extensions: ["py"], load: mocks.loadPython, name: "Python" },
  ],
}));

import { loadLanguageExtension } from "./editor-language-loader";

describe("loadLanguageExtension", () => {
  it("loads the language that owns the file extension", async () => {
    await expect(loadLanguageExtension("src/app.ts")).resolves.toEqual({ language: "typescript" });
    expect(mocks.loadTypeScript).toHaveBeenCalledTimes(1);
  });

  it("matches case-insensitively and via aliases", async () => {
    await expect(loadLanguageExtension("scripts/RUN.PY")).resolves.toEqual({ language: "python" });
    await expect(loadLanguageExtension("scripts/thing.typescript")).resolves.toEqual({
      language: "typescript",
    });
    expect(mocks.loadPython).toHaveBeenCalledTimes(1);
    expect(mocks.loadTypeScript).toHaveBeenCalledTimes(1);
  });

  it("returns null for an unknown or missing extension", async () => {
    await expect(loadLanguageExtension("notes.txt")).resolves.toBeNull();
    await expect(loadLanguageExtension("Makefile")).resolves.toBeNull();
  });
});
