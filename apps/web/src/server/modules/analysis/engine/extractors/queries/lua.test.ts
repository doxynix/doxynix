import { describe, expect, it } from "vitest";
import { Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { luaQuerySpec } from "./lua";
import { parseFixture } from "./test-utils";

const EXT = ".lua";

const SOURCE = [
  "local function f() end",
  "function M.g() end",
  "function M:m() end",
  'local m = require("m")',
  "if x then end",
  "for i = 1, 2 do end",
  "while x do end",
  "repeat until x",
].join("\n");

type Capture = (querySource: string | undefined) => QueryCapture[];

async function withCaptures<T>(source: string, run: (capture: Capture) => T): Promise<T> {
  const parser = await createParser();
  try {
    const grammar = getSpecByExt(EXT);
    if (grammar == null) {
      throw new Error(`missing grammar spec for ${EXT}`);
    }
    const language = await loadLanguage(EXT, grammar);
    parser.setLanguage(language);
    const tree = parseFixture(parser, source);
    try {
      return run((querySource) => {
        if (querySource == null) {
          throw new Error("missing query source");
        }
        const query = new Query(language, querySource);
        try {
          return query.captures(tree.rootNode);
        } finally {
          query.delete();
        }
      });
    } finally {
      tree.delete();
    }
  } finally {
    parser.delete();
  }
}

function texts(captures: QueryCapture[], selector: string | RegExp): string[] {
  return captures
    .filter((capture) =>
      typeof selector === "string" ? capture.name === selector : selector.test(capture.name),
    )
    .map((capture) => capture.node.text);
}

describe("luaQuerySpec", () => {
  it("captures Lua functions, methods, requires and calls", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(luaQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "f",
        "g",
        "m",
      ]);
      expect(texts(capture(luaQuerySpec.imports), "import.source")).toEqual(['"m"']);
      expect(texts(capture(luaQuerySpec.imports), "import.require")).toEqual(["require"]);
      expect(texts(capture(luaQuerySpec.calls), "call.name")).toEqual(["require"]);
    });
  });

  it("captures every Lua complexity branch", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(capture(luaQuerySpec.complexity)).toHaveLength(4);
    });
  });

  it("treats Lua functions as exported", async () => {
    await withCaptures(SOURCE, (capture) => {
      const firstSymbol = capture(luaQuerySpec.symbols)[0];
      if (firstSymbol == null) {
        throw new Error("missing symbol capture");
      }

      expect(luaQuerySpec.isExported?.(firstSymbol.node, "f")).toBe(true);
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        luaQuerySpec.symbols,
        luaQuerySpec.imports,
        luaQuerySpec.calls,
        luaQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
