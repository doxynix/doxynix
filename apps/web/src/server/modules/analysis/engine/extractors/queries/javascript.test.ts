import { describe, expect, it } from "vitest";
import { Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { javascriptQuerySpec } from "./javascript";
import { parseFixture } from "./test-utils";

const EXT = ".js";

const SOURCE = [
  'import express from "express";',
  'import * as ns from "ns";',
  'import { a, b } from "named";',
  'import "side";',
  'const z = require("./z");',
  'const d = import("./dyn");',
  'export { a } from "./re";',
  "",
  "export function greet(name) { return name; }",
  "export class Svc { run() { helper(); obj.go(); new Svc(); } }",
  "const arrow = () => 1;",
  "const fn = function () {};",
  "",
  "export function work(items) {",
  "  if (true) { }",
  "  for (const i of items) { }",
  "  for (const k in items) { }",
  "  while (false) { }",
  "  do { } while (false);",
  "  switch (1) { default: break; }",
  "  try { } catch { }",
  "  const v = true ? 1 : 0;",
  "  const w = true && false;",
  "  const x = true || false;",
  "}",
  "",
  'app.get("/users", h);',
  "serve();",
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

function importedModules(capture: Capture): Set<string> {
  return new Set(texts(capture(javascriptQuerySpec.imports), "import.source"));
}

describe("javascriptQuerySpec", () => {
  it("captures JavaScript declarations", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(javascriptQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "greet",
        "Svc",
        "run",
        "arrow",
        "fn",
        "work",
      ]);
    });
  });

  it("captures every import form and re-export", async () => {
    await withCaptures(SOURCE, (capture) => {
      const imports = capture(javascriptQuerySpec.imports);

      // Several import arms can match the same statement, so the collector dedupes the sources.
      expect([...new Set(texts(imports, "import.source"))]).toEqual([
        "express",
        "ns",
        "named",
        "side",
        "./z",
        "./dyn",
      ]);
      expect(texts(imports, "import.default")).toEqual(["express"]);
      expect(texts(imports, "import.namespace")).toEqual(["ns"]);
      expect(texts(imports, "import.named")).toEqual(["a", "b"]);
      expect(texts(imports, "import.require.fn")).toEqual(["require"]);
      expect(texts(imports, "import.dynamic")).toEqual(['import("./dyn")']);
      expect(texts(capture(javascriptQuerySpec.exports), "export.name")).toEqual([
        "a",
        "greet",
        "Svc",
        "work",
      ]);
    });
  });

  it("captures routes, runtime entrypoints, calls and complexity", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(javascriptQuerySpec.routes), "route.receiver")).toEqual(["app"]);
      expect(texts(capture(javascriptQuerySpec.routes), "route.method")).toEqual(["get"]);
      expect(texts(capture(javascriptQuerySpec.routes), "route.path")).toEqual(["/users"]);
      expect(texts(capture(javascriptQuerySpec.entrypoints), "entrypoint.runtime")).toEqual([
        "serve",
      ]);
      expect(texts(capture(javascriptQuerySpec.calls), "call.name")).toEqual([
        "require",
        "helper",
        "serve",
      ]);
      expect(texts(capture(javascriptQuerySpec.calls), "call.method")).toEqual(["go", "get"]);
      expect(texts(capture(javascriptQuerySpec.calls), "call.object")).toEqual(["obj", "app"]);
      expect(texts(capture(javascriptQuerySpec.calls), "call.constructor")).toEqual(["Svc"]);
      expect(capture(javascriptQuerySpec.complexity)).toHaveLength(10);
    });
  });

  it("detects the JavaScript framework from the modules the imports query produces", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(javascriptQuerySpec.detectFramework?.(importedModules(capture))).toBe("Express");
    });
    await withCaptures('import fastify from "fastify";\n', (capture) => {
      expect(javascriptQuerySpec.detectFramework?.(importedModules(capture))).toBe("Fastify");
    });
    await withCaptures('import cors from "fastify/cors";\n', (capture) => {
      expect(javascriptQuerySpec.detectFramework?.(importedModules(capture))).toBe("Fastify");
    });
    await withCaptures('import x from "x";\n', (capture) => {
      expect(javascriptQuerySpec.detectFramework?.(importedModules(capture))).toBeUndefined();
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        javascriptQuerySpec.symbols,
        javascriptQuerySpec.imports,
        javascriptQuerySpec.exports,
        javascriptQuerySpec.routes,
        javascriptQuerySpec.entrypoints,
        javascriptQuerySpec.calls,
        javascriptQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
