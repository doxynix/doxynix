import { describe, expect, it } from "vitest";
import { type Node, Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { collectQuerySignals } from "../query-signals";
import { phpQuerySpec } from "./php";
import { parseFixture } from "./test-utils";

const EXT = ".php";

const SOURCE = [
  "<?php",
  "namespace App;",
  "",
  "use Foo\\Bar;",
  'require "x.php";',
  'include "y.php";',
  "",
  "interface Repo {}",
  "trait Log {}",
  "class User {",
  "    public function run(): void {",
  '        Bar::dispatch("/users");',
  "        helper();",
  "        $obj->call();",
  "        new User();",
  "        if (true) {}",
  "        for ($i = 0; $i < 2; $i++) {}",
  "        foreach ([] as $item) {}",
  "        while (false) {}",
  "        do {} while (false);",
  "        switch (1) { default: break; }",
  "        try {} catch (Exception $e) {}",
  "        $v = true ? 1 : 0;",
  "        $w = true && false;",
  "        $x = true || false;",
  "    }",
  "    private function hidden(): void {}",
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

describe("phpQuerySpec", () => {
  it("captures PHP declarations, imports and routes", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(phpQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "Repo",
        "Log",
        "User",
        "run",
        "hidden",
      ]);
      expect(texts(capture(phpQuerySpec.imports), "import.source")).toEqual([
        "Foo\\Bar",
        "x.php",
        "y.php",
      ]);
      expect(texts(capture(phpQuerySpec.routes), "route.receiver")).toEqual(["Bar"]);
      expect(texts(capture(phpQuerySpec.routes), "route.method")).toEqual(["dispatch"]);
      expect(texts(capture(phpQuerySpec.routes), "route.path")).toEqual(["/users"]);
    });
  });

  it("captures PHP calls and complexity branches", async () => {
    await withCaptures(SOURCE, (capture) => {
      expect(texts(capture(phpQuerySpec.calls), "call.name")).toEqual(["helper"]);
      expect(texts(capture(phpQuerySpec.calls), "call.method")).toEqual(["call"]);
      expect(texts(capture(phpQuerySpec.calls), "call.object")).toEqual(["$obj"]);
      expect(texts(capture(phpQuerySpec.calls), "call.constructor")).toEqual(["User"]);
      expect(texts(capture(phpQuerySpec.calls), "call.expression")).toContain("new User()");
      expect(capture(phpQuerySpec.complexity)).toHaveLength(10);
    });
  });

  it("treats only public methods as exported", async () => {
    await withCaptures(SOURCE, (capture) => {
      const symbols = capture(phpQuerySpec.symbols);
      const hidden = symbols.find(
        (symbolCapture) =>
          symbolCapture.name === "symbol.method" && symbolCapture.node.text.includes("hidden"),
      );
      if (hidden == null) {
        throw new Error("missing private method capture");
      }

      expect(phpQuerySpec.isExported?.(captureNode(symbols, "symbol.method"), "run")).toBe(true);
      expect(phpQuerySpec.isExported?.(hidden.node, "hidden")).toBe(false);
    });
  });

  it("normalizes the captured route method to upper case", async () => {
    expect(phpQuerySpec.normalizeRouteMethod?.("dispatch")).toBe("DISPATCH");
    await withCaptures(SOURCE, (capture) => {
      const rawMethod = texts(capture(phpQuerySpec.routes), "route.method")[0];

      expect(phpQuerySpec.normalizeRouteMethod?.(rawMethod ?? "")).toBe("DISPATCH");
    });
  });

  it("reports a class-only file as exported", async () => {
    const result = await collectQuerySignals(
      { content: "<?php\nclass User {}\n", path: "src/User.php" },
      ".php",
      phpQuerySpec,
    );

    expect(result?.exports).toBe(1);
  });

  it("reports interface and trait declarations as exported", async () => {
    const iface = await collectQuerySignals(
      { content: "<?php\ninterface Repo {}\n", path: "src/Repo.php" },
      ".php",
      phpQuerySpec,
    );
    const trait = await collectQuerySignals(
      { content: "<?php\ntrait Countable {}\n", path: "src/Countable.php" },
      ".php",
      phpQuerySpec,
    );

    expect(iface?.exports).toBe(1);
    expect(trait?.exports).toBe(1);
  });

  it("declares every complexity and nesting construct it counts", () => {
    expect(phpQuerySpec.complexityNodeTypes).toEqual([
      "if_statement",
      "for_statement",
      "foreach_statement",
      "while_statement",
      "do_statement",
      "switch_statement",
      "catch_clause",
      "conditional_expression",
    ]);
    expect(phpQuerySpec.nestingNodeTypes).toEqual([
      "method_declaration",
      "function_definition",
      "class_declaration",
      "if_statement",
      "for_statement",
      "foreach_statement",
      "while_statement",
      "do_statement",
      "switch_statement",
      "catch_clause",
    ]);
  });

  it("records the class name for an object-creation call site", async () => {
    const result = await collectQuerySignals(
      { content: "<?php\nfunction make() { return new User(); }\n", path: "src/make.php" },
      ".php",
      phpQuerySpec,
    );

    expect(result?.calls).toEqual([
      expect.objectContaining({ calleeName: "User", callerName: "make" }),
    ]);
  });

  it("captures the class name of a qualified object creation", async () => {
    await withCaptures("<?php\nnew \\Foo\\Bar();\n", (capture) => {
      expect(texts(capture(phpQuerySpec.calls), "call.constructor")).toEqual(["Bar"]);
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        phpQuerySpec.symbols,
        phpQuerySpec.imports,
        phpQuerySpec.routes,
        phpQuerySpec.calls,
        phpQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
