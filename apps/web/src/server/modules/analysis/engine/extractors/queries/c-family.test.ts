import { describe, expect, it } from "vitest";
import { type Node, Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { cQuerySpec } from "./c";
import { cppQuerySpec } from "./cpp";
import { parseFixture } from "./test-utils";

const C_SOURCE = [
  "#include <stdio.h>",
  '#include "local.h"',
  "",
  "static int helper(void) { return 0; }",
  "int main(void) {",
  "    helper();",
  "    if (1) { return 0; }",
  "    for (int i = 0; i < 2; i++) { }",
  "    while (0) { }",
  "    do { } while (0);",
  "    switch (1) { case 1: break; }",
  "    return 1 ? 0 : 1;",
  "}",
  "struct User { int id; };",
  "enum Role { ADMIN };",
].join("\n");

const CPP_SOURCE = [
  "#include <iostream>",
  '#include "local.h"',
  "",
  "namespace X {",
  "  class User { public: int run(int a) { return a; } };",
  "  static int util() { return 1; }",
  "}",
  "",
  "int main() {",
  "    helper();",
  "    obj.run();",
  "    if (true) { }",
  "    for (int i = 0; i < 2; i++) { }",
  "    while (false) { }",
  "    do { } while (false);",
  "    switch (1) { case 1: break; }",
  "    return true ? 1 : 0;",
  "}",
].join("\n");

type Capture = (querySource: string | undefined) => QueryCapture[];

async function withCaptures<T>(
  ext: string,
  source: string,
  run: (capture: Capture) => T,
): Promise<T> {
  const parser = await createParser();
  try {
    const grammar = getSpecByExt(ext);
    if (grammar == null) {
      throw new Error(`missing grammar spec for ${ext}`);
    }
    const language = await loadLanguage(ext, grammar);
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

describe("cQuerySpec", () => {
  it("captures C functions, structs, enums, imports, calls and complexity", async () => {
    await withCaptures(".c", C_SOURCE, (capture) => {
      expect(texts(capture(cQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "helper",
        "main",
        "User",
        "Role",
      ]);
      expect(texts(capture(cQuerySpec.imports), "import.source")).toEqual([
        "<stdio.h>",
        '"local.h"',
      ]);
      expect(texts(capture(cQuerySpec.calls), "call.name")).toEqual(["helper"]);
      expect(capture(cQuerySpec.complexity)).toHaveLength(7);
    });
  });

  it("treats non-static C definitions as exported", async () => {
    await withCaptures(".c", C_SOURCE, (capture) => {
      const symbols = capture(cQuerySpec.symbols);
      const helper = symbols.find(
        (symbolCapture) =>
          symbolCapture.name === "symbol.function" && symbolCapture.node.text.startsWith("static "),
      );
      if (helper == null) {
        throw new Error("missing static function capture");
      }

      expect(cQuerySpec.isExported?.(helper.node, "helper")).toBe(false);
      expect(cQuerySpec.isExported?.(captureNode(symbols, "symbol.struct"), "User")).toBe(true);
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures(".c", "", (capture) => {
      for (const querySource of [
        cQuerySpec.symbols,
        cQuerySpec.imports,
        cQuerySpec.calls,
        cQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});

describe("cppQuerySpec", () => {
  it("captures C++ namespaces, classes, methods, imports, calls and complexity", async () => {
    await withCaptures(".cpp", CPP_SOURCE, (capture) => {
      expect(texts(capture(cppQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "X",
        "User",
        "run",
        "util",
        "main",
      ]);
      expect(texts(capture(cppQuerySpec.imports), "import.source")).toEqual([
        "<iostream>",
        '"local.h"',
      ]);
      expect(texts(capture(cppQuerySpec.calls), "call.name")).toEqual(["helper"]);
      expect(texts(capture(cppQuerySpec.calls), "call.method")).toEqual(["run"]);
      expect(texts(capture(cppQuerySpec.calls), "call.object")).toEqual(["obj"]);
      expect(capture(cppQuerySpec.complexity)).toHaveLength(7);
    });
  });

  it("treats non-static C++ definitions as exported", async () => {
    await withCaptures(".cpp", CPP_SOURCE, (capture) => {
      const symbols = capture(cppQuerySpec.symbols);
      const util = symbols.find(
        (symbolCapture) =>
          symbolCapture.name === "symbol.function" && symbolCapture.node.text.startsWith("static "),
      );
      const main = symbols.find(
        (symbolCapture) =>
          symbolCapture.name === "symbol.function" && symbolCapture.node.text.includes("int main"),
      );
      if (util == null || main == null) {
        throw new Error("missing C++ function captures");
      }

      expect(cppQuerySpec.isExported?.(util.node, "util")).toBe(false);
      expect(cppQuerySpec.isExported?.(main.node, "main")).toBe(true);
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures(".cpp", "", (capture) => {
      for (const querySource of [
        cppQuerySpec.symbols,
        cppQuerySpec.imports,
        cppQuerySpec.calls,
        cppQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
