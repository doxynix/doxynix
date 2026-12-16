import { describe, expect, it } from "vitest";

import { countTokens } from "./tokenizer";

describe("countTokens", () => {
  describe("blank input", () => {
    it.each(["", "   ", "\n\t "])("returns 0 for %j", async (text) => {
      await expect(countTokens(text)).resolves.toBe(0);
    });
  });

  describe("heuristic estimation", () => {
    // breaks when: whitespace-only input stops being rejected or the estimator returns 0
    it("returns a positive integer for ASCII text", async () => {
      const tokens = await countTokens("const value = 1;");

      expect(Number.isInteger(tokens)).toBe(true);
      expect(tokens).toBeGreaterThan(0);
    });

    // breaks when: CJK stops being priced above ASCII per character
    it("prices CJK text above the same number of ASCII characters", async () => {
      const cjk = await countTokens("中".repeat(12));
      const ascii = await countTokens("a".repeat(12));

      expect(cjk).toBeGreaterThan(ascii);
    });

    // breaks when: the estimator starts depending on mutable state or inputs beyond the text
    it("is deterministic for the same input", async () => {
      const sample = "Привет мир, тестирование подсчета токенов";

      await expect(countTokens(sample)).resolves.toBe(await countTokens(sample));
    });
  });
});
