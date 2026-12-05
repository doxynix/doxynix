import { describe, expect, it } from "vitest";
import { Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { rubyQuerySpec } from "./ruby";
import { parseFixture } from "./test-utils";

const EXT = ".rb";

const SOURCE = [
  'require "foo"',
  "",
  "module Demo",
  "  class User",
  "    def run(x)",
  "      helper(x)",
  "      if x",
  "        x",
  "      end",
  "      unless x",
  "        x",
  "      end",
  "      while x",
  "        x",
  "      end",
  "      until x",
  "        x",
  "      end",
  "      for i in [1]",
  "        x",
  "      end",
  "      case x",
  "      when 1",
  "        x",
  "      else",
  "        x",
  "      end",
  "      begin",
  "        x",
  "      rescue",
  "        x",
  "      end",
  "    end",
  "    def self.build",
  "    end",
  "  end",
  "end",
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

describe("rubyQuerySpec", () => {
  it("captures Ruby modules, classes, methods, imports and calls", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(rubyQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "Demo",
        "User",
        "run",
        "build",
      ]);
      expect(texts(capture(rubyQuerySpec.imports), "import.source")).toEqual(['"foo"']);
      expect(texts(capture(rubyQuerySpec.calls), "call.name")).toEqual(["require", "helper"]);
    });
  });

  it("captures every Ruby complexity branch", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(capture(rubyQuerySpec.complexity)).toHaveLength(7);
    });
  });

  it("treats every Ruby definition as exported", async () => {
    await withCaptures(SOURCE, (capture) => {
      const firstSymbol = capture(rubyQuerySpec.symbols)[0];
      if (firstSymbol == null) {
        throw new Error("missing symbol capture");
      }

      expect(rubyQuerySpec.isExported?.(firstSymbol.node, "Demo")).toBe(true);
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        rubyQuerySpec.symbols,
        rubyQuerySpec.imports,
        rubyQuerySpec.calls,
        rubyQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
