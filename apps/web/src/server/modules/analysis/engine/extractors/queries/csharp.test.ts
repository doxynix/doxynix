import { describe, expect, it } from "vitest";
import { type Node, Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { csharpQuerySpec } from "./csharp";
import { parseFixture } from "./test-utils";

const EXT = ".cs";

const SOURCE = [
  "using System;",
  "using System.Collections.Generic;",
  "",
  "public class User {",
  "    private void Hidden() { }",
  "    public static void Main(string[] args) { Handler(); obj.Run(); new User(); }",
  '    [HttpGet("/users")]',
  "    public void Route() { if (true) { } }",
  "}",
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

describe("csharpQuerySpec", () => {
  it("captures C# classes, methods, imports, routes and entrypoints", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(csharpQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "User",
        "Hidden",
        "Main",
        "Route",
      ]);
      expect(texts(capture(csharpQuerySpec.imports), "import.source")).toEqual([
        "System",
        "System.Collections.Generic",
      ]);
      expect(texts(capture(csharpQuerySpec.entrypoints), "entrypoint.runtime")).toEqual(["Main"]);
      expect(texts(capture(csharpQuerySpec.routes), "route.method")).toEqual(["HttpGet"]);
      expect(texts(capture(csharpQuerySpec.routes), "route.path")).toEqual(['"/users"']);
    });
  });

  it("captures C# calls and complexity branches", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(csharpQuerySpec.calls), "call.name")).toEqual(["Handler"]);
      expect(texts(capture(csharpQuerySpec.calls), "call.method")).toEqual(["Run"]);
      expect(texts(capture(csharpQuerySpec.calls), "call.object")).toEqual(["obj"]);
      expect(texts(capture(csharpQuerySpec.calls), "call.constructor")).toEqual(["User"]);
      expect(capture(csharpQuerySpec.complexity)).toHaveLength(1);
    });
  });

  it("treats only public declarations as exported", async () => {
    await withCaptures(SOURCE, (capture) => {
      const symbols = capture(csharpQuerySpec.symbols);

      expect(csharpQuerySpec.isExported?.(captureNode(symbols, "symbol.class"), "User")).toBe(true);
      expect(
        csharpQuerySpec.isExported?.(
          captureNode(capture(csharpQuerySpec.symbols), "symbol.method"),
          "Hidden",
        ),
      ).toBe(false);
    });
  });

  it("normalizes HTTP attribute names to HTTP methods", async () => {
    expect(csharpQuerySpec.normalizeRouteMethod?.("HttpGet")).toBe("GET");
    expect(csharpQuerySpec.normalizeRouteMethod?.("HttpPost")).toBe("POST");
    expect(csharpQuerySpec.normalizeRouteMethod?.("Route")).toBe("ROUTE");
  });

  it("normalizes the method captured from an HTTP attribute", async () => {
    await withCaptures(SOURCE, (capture) => {
      const rawMethod = texts(capture(csharpQuerySpec.routes), "route.method")[0];

      expect(csharpQuerySpec.normalizeRouteMethod?.(rawMethod ?? "")).toBe("GET");
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        csharpQuerySpec.symbols,
        csharpQuerySpec.imports,
        csharpQuerySpec.routes,
        csharpQuerySpec.entrypoints,
        csharpQuerySpec.calls,
        csharpQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
