import { describe, expect, it } from "vitest";

import { normalizeLanguageName } from "@/server/utils/language-metadata";

// The real linguist dataset has several languages claiming the same extension. The map must resolve
// to the primary language, not to whichever entry the module happened to iterate first.
describe("language-metadata extension collisions", () => {
  it.each([
    ["md", "Markdown"],
    ["markdown", "Markdown"],
    ["html", "HTML"],
    ["yml", "YAML"],
    ["yaml", "YAML"],
    ["txt", "Text"],
    ["rs", "Rust"],
    ["php", "PHP"],
    ["m", "Objective-C"],
  ])("resolves .%s to %s", (extension, name) => {
    expect(normalizeLanguageName(extension)).toBe(name);
    expect(normalizeLanguageName(`.${extension}`)).toBe(name);
  });

  it("strips the dot from an unknown extension", () => {
    expect(normalizeLanguageName(".xyz")).toBe("XYZ");
  });
});
