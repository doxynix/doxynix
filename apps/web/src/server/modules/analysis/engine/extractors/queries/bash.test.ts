import { describe, expect, it } from "vitest";
import { Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { bashQuerySpec } from "./bash";
import { parseFixture } from "./test-utils";

const EXT = ".sh";

const SOURCE = [
  "source lib.sh",
  ". ./env.sh",
  "f() { echo x; }",
  "if true; then echo y; fi",
  "for i in 1 2; do echo $i; done",
  "while false; do :; done",
  "case $1 in a) echo a;; esac",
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

describe("bashQuerySpec", () => {
  it("captures bash functions, sourced files and calls", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(bashQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual(["f"]);
      expect(texts(capture(bashQuerySpec.imports), "import.command")).toEqual(["source", "."]);
      expect(texts(capture(bashQuerySpec.imports), "import.source")).toEqual([
        "lib.sh",
        "./env.sh",
      ]);
      expect(texts(capture(bashQuerySpec.calls), "call.name")).toEqual([
        "source",
        ".",
        "echo",
        "true",
        "echo",
        "echo",
        "false",
        ":",
        "echo",
      ]);
    });
  });

  it("captures every bash complexity branch", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(capture(bashQuerySpec.complexity)).toHaveLength(4);
    });
  });

  it("treats bash functions as exported", async () => {
    await withCaptures(SOURCE, (capture) => {
      const firstSymbol = capture(bashQuerySpec.symbols)[0];
      if (firstSymbol == null) {
        throw new Error("missing symbol capture");
      }

      expect(bashQuerySpec.isExported?.(firstSymbol.node, "f")).toBe(true);
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        bashQuerySpec.symbols,
        bashQuerySpec.imports,
        bashQuerySpec.calls,
        bashQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
