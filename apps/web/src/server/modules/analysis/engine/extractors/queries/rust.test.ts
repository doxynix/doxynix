import { describe, expect, it } from "vitest";
import { type Node, Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { rustQuerySpec } from "./rust";
import { parseFixture } from "./test-utils";

const EXT = ".rs";

const SOURCE = [
  "use std::fmt;",
  "use crate::repo::Repo;",
  "",
  "pub struct User { name: String }",
  "enum Role { Admin }",
  "trait Repo { fn find(&self); }",
  "mod inner { }",
  "const MAX: u32 = 1;",
  "static FLAG: bool = true;",
  "",
  '#[get("/users")]',
  "pub fn handler(u: User) {",
  "    helper();",
  "    u.run();",
  "    if true { }",
  "}",
  "",
  "fn main() { handler(User { name: String::new() }); }",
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

describe("rustQuerySpec", () => {
  it("captures Rust items, imports, routes and entrypoints", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(rustQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "User",
        "Role",
        "Repo",
        "inner",
        "MAX",
        "FLAG",
        "handler",
        "main",
      ]);
      expect(texts(capture(rustQuerySpec.imports), "import.source")).toEqual([
        "std::fmt",
        "crate::repo::Repo",
      ]);
      expect(texts(capture(rustQuerySpec.routes), "route.method")).toEqual(["get"]);
      expect(texts(capture(rustQuerySpec.routes), "route.path")).toEqual(['"/users"']);
      expect(texts(capture(rustQuerySpec.entrypoints), "entrypoint.runtime")).toEqual(["main"]);
    });
  });

  it("captures Rust calls and complexity branches", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(rustQuerySpec.calls), "call.name")).toEqual(["helper", "handler"]);
      expect(texts(capture(rustQuerySpec.calls), "call.method")).toEqual(["run"]);
      expect(texts(capture(rustQuerySpec.calls), "call.object")).toEqual(["u"]);
      expect(capture(rustQuerySpec.complexity)).toHaveLength(1);
    });
  });

  it("treats visibility modifiers as exported", async () => {
    await withCaptures(SOURCE, (capture) => {
      const symbols = capture(rustQuerySpec.symbols);

      expect(rustQuerySpec.isExported?.(captureNode(symbols, "symbol.struct"), "User")).toBe(true);
      expect(
        rustQuerySpec.isExported?.(
          captureNode(capture(rustQuerySpec.symbols), "symbol.enum"),
          "Role",
        ),
      ).toBe(false);
    });
  });

  it("normalizes the captured route attribute to an HTTP method", async () => {
    expect(rustQuerySpec.normalizeRouteMethod?.("get")).toBe("GET");
    await withCaptures(SOURCE, (capture) => {
      const rawMethod = texts(capture(rustQuerySpec.routes), "route.method")[0];

      expect(rustQuerySpec.normalizeRouteMethod?.(rawMethod ?? "")).toBe("GET");
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        rustQuerySpec.symbols,
        rustQuerySpec.imports,
        rustQuerySpec.routes,
        rustQuerySpec.entrypoints,
        rustQuerySpec.calls,
        rustQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
