import { beforeEach, describe, expect, it, vi } from "vitest";

const { appLog } = vi.hoisted(() => ({
  appLog: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: appLog }));

type Encode = (text: string) => number[];

const defaultEncode: Encode = () => [1];

async function loadTokenizer({
  encode = defaultEncode,
  failToInitialise = false,
}: {
  encode?: Encode;
  failToInitialise?: boolean;
} = {}) {
  vi.resetModules();
  const encoder = vi.fn(encode);

  vi.doMock("@lenml/tokenizer-gemma2", () => ({
    fromPreTrained: () => {
      if (failToInitialise) {
        throw new Error("wasm grammar unavailable");
      }
      return { encode: encoder };
    },
  }));

  const { countTokens } = await import("./tokenizer");
  return { countTokens, encoder };
}

describe("countTokens", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("blank input", () => {
    it.each(["", "   ", "\n\t "])(
      "returns 0 for %j without consulting the tokenizer",
      async (text) => {
        const { countTokens, encoder } = await loadTokenizer();

        await expect(countTokens(text)).resolves.toBe(0);
        expect(encoder).not.toHaveBeenCalled();
      },
    );
  });

  describe("native tokenizer", () => {
    it("returns the encoded length, not the character heuristic", async () => {
      // breaks when: countTokens stops delegating to `encode` (the heuristic would answer 11)
      const { countTokens } = await loadTokenizer({ encode: () => [1, 2, 3] });

      await expect(countTokens("a".repeat(40))).resolves.toBe(3);
    });

    it("hands the raw text to the encoder without normalizing unicode or code", async () => {
      const { countTokens, encoder } = await loadTokenizer();
      const unicode = "const π = 3.14; // 中文 👨‍👩‍👧‍👦";

      await expect(countTokens(unicode)).resolves.toBe(1);
      expect(encoder).toHaveBeenCalledWith(unicode);
    });
  });

  describe("heuristic fallback", () => {
    it("uses the ASCII divisor when native initialisation fails", async () => {
      const { countTokens, encoder } = await loadTokenizer({ failToInitialise: true });

      await expect(countTokens("a".repeat(38))).resolves.toBe(10);
      await expect(countTokens("abcd")).resolves.toBe(2);
      expect(encoder).not.toHaveBeenCalled();
    });

    it("prices CJK, Cyrillic and mixed text at their own rates", async () => {
      const { countTokens } = await loadTokenizer({ failToInitialise: true });

      await expect(countTokens("中文分词测试")).resolves.toBe(5);
      await expect(countTokens("Привет")).resolves.toBe(3);
      await expect(countTokens("abc中")).resolves.toBe(2);
    });

    it("prices Devanagari and Thai as complex scripts, not ASCII", async () => {
      const { countTokens } = await loadTokenizer({ failToInitialise: true });

      await expect(countTokens("नमस्ते")).resolves.toBe(3);
      await expect(countTokens("\u0E2A\u0E27\u0E31\u0E2A\u0E14\u0E35")).resolves.toBe(3);
    });

    it("falls back to the heuristic when the native encoder throws, and stays usable", async () => {
      let calls = 0;
      const { countTokens } = await loadTokenizer({
        encode: () => {
          calls += 1;
          throw new Error("native encode crashed");
        },
      });

      await expect(countTokens("abcd")).resolves.toBe(2);
      await expect(countTokens("abcd")).resolves.toBe(2);
      expect(calls).toBe(2);
    });

    it("is deterministic for the same input", async () => {
      const { countTokens } = await loadTokenizer({ failToInitialise: true });
      const sample = "Привет мир, тестирование подсчета токенов";

      await expect(countTokens(sample)).resolves.toBe(await countTokens(sample));
    });
  });
});
