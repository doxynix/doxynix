import { describe, expect, it } from "vitest";
import { type Node, Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { goQuerySpec } from "./go";
import { parseFixture } from "./test-utils";

const EXT = ".go";

const SOURCE = [
  "package main",
  "",
  "import (",
  '    "fmt"',
  '    "github.com/gin-gonic/gin"',
  ")",
  "",
  "type User struct { Name string }",
  "type Repo interface { Find(id string) *User }",
  "",
  "func main() {",
  "    r := gin.Default()",
  '    r.GET("/users", handler)',
  '    fmt.Println("x")',
  "}",
  "",
  "func handler(c *gin.Context) {",
  "    if true { }",
  "    for i := 0; i < 3; i++ { }",
  "    switch 1 {",
  "    case 1:",
  "    case 2:",
  "    }",
  "    helper()",
  "}",
  "",
  "func (u *User) Run() { }",
  "func hidden() {}",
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
  return new Set(
    texts(capture(goQuerySpec.imports), "import.source").map((source) =>
      source.replaceAll(/^"|"$/gu, ""),
    ),
  );
}

describe("goQuerySpec", () => {
  it("captures Go types, functions, imports, routes and entrypoints", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(goQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "User",
        "Repo",
        "main",
        "handler",
        "Run",
        "hidden",
      ]);
      expect(texts(capture(goQuerySpec.imports), "import.source")).toEqual([
        '"fmt"',
        '"github.com/gin-gonic/gin"',
      ]);
      expect(texts(capture(goQuerySpec.entrypoints), "entrypoint.runtime")).toEqual(["main"]);
      expect(texts(capture(goQuerySpec.routes), "route.receiver")).toEqual(["r"]);
      expect(texts(capture(goQuerySpec.routes), "route.method")).toEqual(["GET"]);
      expect(texts(capture(goQuerySpec.routes), "route.path")).toEqual(['"/users"']);
    });
  });

  it("captures Go calls and complexity branches", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(goQuerySpec.calls), "call.name")).toEqual(["helper"]);
      expect(texts(capture(goQuerySpec.calls), "call.method")).toEqual([
        "Default",
        "GET",
        "Println",
      ]);
      expect(texts(capture(goQuerySpec.calls), "call.object")).toEqual(["gin", "r", "fmt"]);
      expect(capture(goQuerySpec.complexity)).toHaveLength(4);
    });
  });

  it("treats capitalized identifiers as exported", async () => {
    await withCaptures(SOURCE, (capture) => {
      const symbols = capture(goQuerySpec.symbols);

      expect(goQuerySpec.isExported?.(captureNode(symbols, "symbol.struct"), "User")).toBe(true);
      expect(goQuerySpec.isExported?.(captureNode(symbols, "symbol.function"), "hidden")).toBe(
        false,
      );
    });
  });

  it("detects Gin and Echo from the modules the imports query produces", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(goQuerySpec.detectFramework?.(importedModules(capture))).toBe("Gin");
    });
    await withCaptures('package main\n\nimport "github.com/labstack/echo/v4"\n', (capture) => {
      expect(goQuerySpec.detectFramework?.(importedModules(capture))).toBe("Echo");
    });
    await withCaptures('package main\n\nimport "fmt"\n', (capture) => {
      expect(goQuerySpec.detectFramework?.(importedModules(capture))).toBeUndefined();
    });
  });

  it("normalizes the captured router method to upper case", async () => {
    expect(goQuerySpec.normalizeRouteMethod?.("get")).toBe("GET");
    await withCaptures(SOURCE, (capture) => {
      const rawMethod = texts(capture(goQuerySpec.routes), "route.method")[0];

      expect(goQuerySpec.normalizeRouteMethod?.(rawMethod ?? "")).toBe("GET");
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        goQuerySpec.symbols,
        goQuerySpec.imports,
        goQuerySpec.routes,
        goQuerySpec.entrypoints,
        goQuerySpec.calls,
        goQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
