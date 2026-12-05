import { describe, expect, it } from "vitest";
import { type Node, Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { swiftQuerySpec } from "./swift";
import { parseFixture } from "./test-utils";

const EXT = ".swift";

const SOURCE = [
  "import Foundation",
  "",
  "public func visible() {",
  "    helper()",
  "    if true { }",
  "    for i in [1] { }",
  "    while false { }",
  "    repeat { } while false",
  "    switch 1 { default: break }",
  "    do { } catch { }",
  "}",
  "",
  "func hidden() { }",
  "public class User { }",
  "open class Base { }",
  "protocol Repo { }",
  "enum Role { case admin }",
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

function captureNode(captures: QueryCapture[], name: string): Node {
  const found = captures.find((capture) => capture.name === name);
  if (found == null) {
    throw new Error(`missing capture ${name}`);
  }
  return found.node;
}

describe("swiftQuerySpec", () => {
  it("captures Swift functions, types, imports and calls", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(swiftQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "visible",
        "hidden",
        "User",
        "Base",
        "Repo",
        "Role",
      ]);
      expect(texts(capture(swiftQuerySpec.imports), "import.source")).toEqual(["Foundation"]);
      expect(texts(capture(swiftQuerySpec.calls), "call.name")).toEqual(["helper"]);
    });
  });

  it("captures every Swift complexity branch", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(capture(swiftQuerySpec.complexity)).toHaveLength(6);
    });
  });

  it("treats public and open declarations as exported", async () => {
    await withCaptures(SOURCE, (capture) => {
      const symbols = capture(swiftQuerySpec.symbols);
      const hidden = symbols.find(
        (symbolCapture) =>
          symbolCapture.name === "symbol.function" && symbolCapture.node.text.startsWith("func "),
      );
      const base = symbols.find(
        (symbolCapture) =>
          symbolCapture.name === "symbol.class" && symbolCapture.node.text.startsWith("open "),
      );
      if (hidden == null || base == null) {
        throw new Error("missing Swift declarations");
      }

      expect(swiftQuerySpec.isExported?.(captureNode(symbols, "symbol.function"), "visible")).toBe(
        true,
      );
      expect(swiftQuerySpec.isExported?.(hidden.node, "hidden")).toBe(false);
      expect(swiftQuerySpec.isExported?.(base.node, "Base")).toBe(true);
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        swiftQuerySpec.symbols,
        swiftQuerySpec.imports,
        swiftQuerySpec.calls,
        swiftQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
