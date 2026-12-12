import { describe, expect, it } from "vitest";
import { Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { objcQuerySpec } from "./objc";
import { parseFixture } from "./test-utils";

const EXT = ".m";

const SOURCE = [
  '#import "X.h"',
  "#include <stdio.h>",
  "@import UIKit;",
  "",
  "@interface User : NSObject",
  "- (void)run:(int)a;",
  "@end",
  "",
  "@implementation User",
  "- (void)run:(int)a {",
  "    helper(a);",
  "    if (a) { }",
  "    for (int i = 0; i < 2; i++) { }",
  "    while (a) { }",
  "    do { } while (a);",
  "    switch (a) { default: break; }",
  "}",
  "@end",
  "",
  "@interface User (Cat)",
  "@end",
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

describe("objcQuerySpec", () => {
  it("captures Objective-C interfaces, categories, methods and imports", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(objcQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "User",
        "run",
        "User",
        "run",
        "User",
        "Cat",
      ]);
      expect(texts(capture(objcQuerySpec.imports), "import.source")).toEqual([
        '"X.h"',
        "<stdio.h>",
        "UIKit",
      ]);
      expect(texts(capture(objcQuerySpec.calls), "call.name")).toEqual(["helper"]);
    });
  });

  it("captures every Objective-C complexity branch", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(capture(objcQuerySpec.complexity)).toHaveLength(5);
    });
  });

  it("treats Objective-C declarations as exported", async () => {
    await withCaptures(SOURCE, (capture) => {
      const firstSymbol = capture(objcQuerySpec.symbols)[0];
      if (firstSymbol == null) {
        throw new Error("missing symbol capture");
      }

      expect(objcQuerySpec.isExported?.(firstSymbol.node, "User")).toBe(true);
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        objcQuerySpec.symbols,
        objcQuerySpec.imports,
        objcQuerySpec.calls,
        objcQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
