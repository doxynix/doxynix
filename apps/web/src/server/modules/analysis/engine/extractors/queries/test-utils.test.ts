import { describe, expect, it } from "vitest";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { parseFixture } from "./test-utils";

describe("parseFixture", () => {
  it("returns the parsed tree for a source fixture", async () => {
    const parser = await createParser();
    try {
      const grammar = getSpecByExt(".js");
      if (grammar == null) {
        throw new Error("missing grammar spec for .js");
      }
      parser.setLanguage(await loadLanguage(".js", grammar));
      const tree = parseFixture(parser, "const x = 1;");
      try {
        expect(tree.rootNode.type).toBe("program");
      } finally {
        tree.delete();
      }
    } finally {
      parser.delete();
    }
  });

  it("throws instead of returning null for an oversized source", async () => {
    const parser = await createParser();
    try {
      expect(() => parseFixture(parser, "x".repeat(5_000_001))).toThrow(/no tree/iu);
    } finally {
      parser.delete();
    }
  });
});
