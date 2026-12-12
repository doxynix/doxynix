import { describe, expect, it } from "vitest";
import { type Node, Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { javaQuerySpec } from "./java";
import { parseFixture } from "./test-utils";

const EXT = ".java";

const SOURCE = [
  "import java.util.List;",
  "",
  "public class User {",
  "    private int hidden() { return 0; }",
  "    public static void main(String[] args) {",
  "        handler();",
  "        obj.run();",
  "        new User();",
  "    }",
  '    @GetMapping("/users")',
  '    public String route() { if (true) { return ""; } return ""; }',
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

describe("javaQuerySpec", () => {
  it("captures Java classes, methods, imports, routes and entrypoints", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(javaQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "User",
        "hidden",
        "main",
        "route",
      ]);
      expect(texts(capture(javaQuerySpec.imports), "import.source")).toEqual(["java.util.List"]);
      expect(texts(capture(javaQuerySpec.entrypoints), "entrypoint.runtime")).toEqual(["main"]);
      expect(texts(capture(javaQuerySpec.routes), "route.method")).toEqual(["GetMapping"]);
      expect(texts(capture(javaQuerySpec.routes), "route.path")).toEqual(['"/users"']);
    });
  });

  it("captures Java calls and complexity branches", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(javaQuerySpec.calls), "call.name")).toEqual(["handler", "run"]);
      expect(texts(capture(javaQuerySpec.calls), "call.method")).toEqual(["run"]);
      expect(texts(capture(javaQuerySpec.calls), "call.object")).toEqual(["obj"]);
      expect(texts(capture(javaQuerySpec.calls), "call.constructor")).toEqual(["User"]);
      expect(capture(javaQuerySpec.complexity)).toHaveLength(1);
    });
  });

  it("treats only public declarations as exported", async () => {
    await withCaptures(SOURCE, (capture) => {
      const symbols = capture(javaQuerySpec.symbols);

      expect(javaQuerySpec.isExported?.(captureNode(symbols, "symbol.class"), "User")).toBe(true);
      expect(
        javaQuerySpec.isExported?.(
          captureNode(capture(javaQuerySpec.symbols), "symbol.method"),
          "hidden",
        ),
      ).toBe(false);
    });
  });

  it("normalizes Spring mapping annotations to HTTP methods", async () => {
    expect(javaQuerySpec.normalizeRouteMethod?.("GetMapping")).toBe("GET");
    expect(javaQuerySpec.normalizeRouteMethod?.("PostMapping")).toBe("POST");
    expect(javaQuerySpec.normalizeRouteMethod?.("get")).toBe("GET");
  });

  it("normalizes the method captured from a Spring annotation", async () => {
    await withCaptures(SOURCE, (capture) => {
      const rawMethod = texts(capture(javaQuerySpec.routes), "route.method")[0];

      expect(javaQuerySpec.normalizeRouteMethod?.(rawMethod ?? "")).toBe("GET");
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        javaQuerySpec.symbols,
        javaQuerySpec.imports,
        javaQuerySpec.routes,
        javaQuerySpec.entrypoints,
        javaQuerySpec.calls,
        javaQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
