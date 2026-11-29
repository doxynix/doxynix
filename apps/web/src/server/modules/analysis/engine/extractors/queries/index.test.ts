import { describe, expect, it } from "vitest";
import { Query } from "web-tree-sitter";

import {
  getSpecByExt,
  loadLanguage,
  TREE_SITTER_SUPPORTED_EXTENSIONS,
} from "@/server/core/tree-sitter";

import { QUERY_SPECS } from "./index";
import { javascriptQuerySpec } from "./javascript";
import { typescriptQuerySpec } from "./typescript";

const EXTENSIONS = [...TREE_SITTER_SUPPORTED_EXTENSIONS].sort();

describe("QUERY_SPECS", () => {
  it("registers a query spec for every extension the grammar loader supports", () => {
    expect(Object.keys(QUERY_SPECS).sort()).toEqual(EXTENSIONS);
  });

  it("shares the JavaScript spec across its extensions", () => {
    for (const ext of [".cjs", ".js", ".jsx", ".mjs"]) {
      expect(QUERY_SPECS[ext]).toBe(javascriptQuerySpec);
      expect(getSpecByExt(ext)).toBeDefined();
    }
  });

  it("shares the TypeScript spec across its extensions", () => {
    for (const ext of [".cts", ".mts", ".ts", ".tsx"]) {
      expect(QUERY_SPECS[ext]).toBe(typescriptQuerySpec);
      expect(getSpecByExt(ext)).toBeDefined();
    }
  });

  it.each(EXTENSIONS)("loads the grammar and compiles the symbols query for %s", async (ext) => {
    const grammar = getSpecByExt(ext);
    const querySpec = QUERY_SPECS[ext];
    if (grammar == null || querySpec == null) {
      throw new Error(`missing grammar or query spec for ${ext}`);
    }

    expect(querySpec.symbols.trim().length).toBeGreaterThan(0);

    const language = await loadLanguage(ext, grammar);
    const query = new Query(language, querySpec.symbols);
    try {
      expect(query.patternCount()).toBeGreaterThan(0);
    } finally {
      query.delete();
    }
  });
});
