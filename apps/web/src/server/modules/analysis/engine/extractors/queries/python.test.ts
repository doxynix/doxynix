import { describe, expect, it } from "vitest";
import { type Node, Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { pythonQuerySpec } from "./python";
import { parseFixture } from "./test-utils";

const EXT = ".py";

const SOURCE = [
  "import os",
  "import numpy as np",
  "from fastapi import FastAPI",
  "from . import local",
  "",
  "flag = a and b or c",
  "",
  '@app.get("/users")',
  "def handler(a: int) -> str:",
  "    helper(a)",
  "    obj.run(a)",
  "    return str(a)",
  "",
  "def public():",
  "    pass",
  "",
  "def _private():",
  "    pass",
  "",
  "class User:",
  "    def run(self, x):",
  "        if x:",
  "            return x",
  "        for i in x:",
  "            pass",
  "        while x:",
  "            break",
  "        try:",
  "            pass",
  "        except ValueError:",
  "            pass",
  '        with open("f") as handle:',
  "            pass",
  "        return 1 if x else 0",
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

function importedModules(capture: Capture): Set<string> {
  return new Set(texts(capture(pythonQuerySpec.imports), "import.source"));
}

describe("pythonQuerySpec", () => {
  it("captures Python functions, classes, imports and decorated routes", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(pythonQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "handler",
        "public",
        "_private",
        "User",
        "run",
      ]);
      expect(texts(capture(pythonQuerySpec.imports), "import.source")).toEqual([
        "os",
        "numpy",
        "fastapi",
        ".",
      ]);
      expect(texts(capture(pythonQuerySpec.routes), "route.path")).toEqual(["/users"]);
      expect(texts(capture(pythonQuerySpec.routes), "route.method")).toEqual(["get"]);
      expect(texts(capture(pythonQuerySpec.routes), "route.receiver")).toEqual(["app"]);
    });
  });

  it("captures Python calls and complexity branches", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(pythonQuerySpec.calls), "call.name")).toEqual(["helper", "str", "open"]);
      expect(texts(capture(pythonQuerySpec.calls), "call.method")).toEqual(["get", "run"]);
      expect(texts(capture(pythonQuerySpec.calls), "call.object")).toEqual(["app", "obj"]);
      expect(capture(pythonQuerySpec.complexity)).toHaveLength(9);
    });
  });

  it("treats module-level names as exported and private or nested names as not exported", async () => {
    await withCaptures(SOURCE, (capture) => {
      const symbols = capture(pythonQuerySpec.symbols);
      const exported = (name: string) =>
        pythonQuerySpec.isExported?.(captureNode(symbols, name), name);

      expect(exported("symbol.function")).toBe(true);
      expect(
        pythonQuerySpec.isExported?.(captureNode(symbols, "symbol.function"), "_private"),
      ).toBe(false);
      expect(pythonQuerySpec.isExported?.(captureNode(symbols, "symbol.class"), "User")).toBe(true);

      const method = symbols.find(
        (symbolCapture) =>
          symbolCapture.name === "symbol.function" && symbolCapture.node.text.includes("def run"),
      );
      if (method == null) {
        throw new Error("missing nested method capture");
      }
      expect(pythonQuerySpec.isExported?.(method.node, "run")).toBe(false);
    });
  });

  it("detects the Python framework from the modules the imports query produces", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(pythonQuerySpec.detectFramework?.(importedModules(capture))).toBe("FastAPI");
    });
    await withCaptures("import flask\n", (capture) => {
      expect(pythonQuerySpec.detectFramework?.(importedModules(capture))).toBe("Flask");
    });
    await withCaptures("import django\n", (capture) => {
      expect(pythonQuerySpec.detectFramework?.(importedModules(capture))).toBe("Django");
    });
    await withCaptures("import os\n", (capture) => {
      expect(pythonQuerySpec.detectFramework?.(importedModules(capture))).toBeUndefined();
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        pythonQuerySpec.symbols,
        pythonQuerySpec.imports,
        pythonQuerySpec.routes,
        pythonQuerySpec.calls,
        pythonQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
