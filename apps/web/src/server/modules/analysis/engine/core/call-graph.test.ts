import { describe, expect, it, vi } from "vitest";

import { appLogger } from "@/server/core/app-logger";
import { MAX_PARSE_BYTES } from "@/server/core/tree-sitter";

import { javaQuerySpec } from "../extractors/queries/java";
import { pythonQuerySpec } from "../extractors/queries/python";
import { rustQuerySpec } from "../extractors/queries/rust";
import { typescriptQuerySpec } from "../extractors/queries/typescript";
import { extractCallSites, resolveCallSites } from "./call-graph";
import type { ModuleRef } from "./discovery.types";
import { buildSymbolIndex } from "./symbol-index";

const moduleRef = (path: string, symbols: ModuleRef["symbols"]): ModuleRef => ({
  apiSurface: 0,
  categories: [],
  entrypointHints: [],
  exports: symbols.filter((symbol) => symbol.exported).length,
  frameworkHints: [],
  imports: [],
  parseTier: "tree-sitter",
  path,
  routeCount: 0,
  symbols,
});

describe("extractCallSites", () => {
  it("attributes calls to their enclosing function", async () => {
    const sites = await extractCallSites(
      {
        content: ["function a() { b(); obj.c(); }", "function b() {}"].join("\n"),
        path: "src/calls.ts",
      },
      ".ts",
      typescriptQuerySpec,
    );

    expect(sites).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ calleeName: "b", callerName: "a", line: 1 }),
        expect.objectContaining({ calleeName: "c", callerName: "a", line: 1, receiver: "obj" }),
      ]),
    );
  });

  it("attributes a call in a function expression to its declarator", async () => {
    const sites = await extractCallSites(
      { content: "function a() { const f = function () { g(); }; }", path: "src/expr.ts" },
      ".ts",
      typescriptQuerySpec,
    );

    expect(sites).toEqual([expect.objectContaining({ calleeName: "g", callerName: "f" })]);
  });

  it("emits a this-receiver call site and keeps it unresolved", async () => {
    const sites = await extractCallSites(
      { content: "class C { run() { this.helper(); } }", path: "src/this.ts" },
      ".ts",
      typescriptQuerySpec,
    );

    expect(sites).toEqual([
      expect.objectContaining({ calleeName: "helper", callerName: "run", receiver: "this" }),
    ]);

    const edges = resolveCallSites(
      sites,
      new Map([["src/this.ts", [{ kind: "named", names: ["helper"], source: "./b" }]]]),
      buildSymbolIndex([
        moduleRef("src/b.ts", [
          { confidence: 78, exported: true, kind: "function", name: "helper", path: "src/b.ts" },
        ]),
      ]),
      () => "src/b.ts",
    );

    expect(edges).toEqual([expect.objectContaining({ calleeName: "helper", resolved: false })]);
  });

  it("returns no call sites when the calls query cannot compile", async () => {
    const sites = await extractCallSites(
      { content: "function a() {}", path: "src/broken.ts" },
      ".ts",
      { ...typescriptQuerySpec, calls: "(not_a_node) @call.name" },
    );

    expect(sites).toEqual([]);
  });

  it("returns nothing when the query spec has no calls query", async () => {
    const file = { content: "function a() { b(); }", path: "src/no-calls.ts" };

    await expect(
      extractCallSites(file, ".ts", { ...typescriptQuerySpec, calls: undefined }),
    ).resolves.toEqual([]);
    await expect(
      extractCallSites(file, ".ts", { ...typescriptQuerySpec, calls: "   " }),
    ).resolves.toEqual([]);
  });

  it("returns nothing for an extension without a language spec", async () => {
    const sites = await extractCallSites(
      { content: "a();", path: "src/file.unknown" },
      ".unknown",
      typescriptQuerySpec,
    );

    expect(sites).toEqual([]);
  });

  it("returns nothing when the source exceeds the parse byte cap", async () => {
    const sites = await extractCallSites(
      { content: "a();".padEnd(MAX_PARSE_BYTES + 1, " "), path: "src/huge.ts" },
      ".ts",
      typescriptQuerySpec,
    );

    expect(sites).toEqual([]);
  });

  it("skips matches that are missing an expression or a callee", async () => {
    const file = { content: "function a() { b(); }", path: "src/partial.ts" };

    await expect(
      extractCallSites(file, ".ts", {
        ...typescriptQuerySpec,
        calls: "(identifier) @call.name",
      }),
    ).resolves.toEqual([]);
    await expect(
      extractCallSites(file, ".ts", {
        ...typescriptQuerySpec,
        calls: "(function_declaration) @call.expression",
      }),
    ).resolves.toEqual([]);
  });

  it("captures a top-level call with no enclosing function", async () => {
    const sites = await extractCallSites(
      { content: "foo();", path: "src/top.ts" },
      ".ts",
      typescriptQuerySpec,
    );

    expect(sites).toEqual([
      expect.objectContaining({ calleeName: "foo", callerName: null, line: 1 }),
    ]);
  });

  it("attributes a recursive call to the function itself", async () => {
    const sites = await extractCallSites(
      { content: "function a() {\n  a();\n}", path: "src/rec.ts" },
      ".ts",
      typescriptQuerySpec,
    );

    expect(sites).toEqual([expect.objectContaining({ calleeName: "a", callerName: "a", line: 2 })]);
  });

  it("returns one site per duplicate call in the same caller", async () => {
    const sites = await extractCallSites(
      { content: "function a() { b(); b(); }", path: "src/dup.ts" },
      ".ts",
      typescriptQuerySpec,
    );

    expect(sites).toHaveLength(2);
    expect(sites.map((site) => site.callerName)).toEqual(["a", "a"]);
    expect(sites.map((site) => site.calleeName)).toEqual(["b", "b"]);
  });

  it("walks past a non-declarator parent to find the declarator name", async () => {
    const sites = await extractCallSites(
      { content: "const f = cond ? function () { g(); } : null;", path: "src/ternary.ts" },
      ".ts",
      typescriptQuerySpec,
    );

    expect(sites).toEqual([expect.objectContaining({ calleeName: "g", callerName: "f" })]);
  });

  it("returns a null caller for an anonymous function without a declarator", async () => {
    const sites = await extractCallSites(
      { content: "register(function () { g(); });", path: "src/anon.ts" },
      ".ts",
      typescriptQuerySpec,
    );

    expect(sites.find((site) => site.calleeName === "g")).toEqual(
      expect.objectContaining({ calleeName: "g", callerName: null }),
    );
  });

  it("attributes a call inside an arrow function to its declarator", async () => {
    const sites = await extractCallSites(
      { content: "function outer() { const inner = () => { h(); }; }", path: "src/arrow.ts" },
      ".ts",
      typescriptQuerySpec,
    );

    expect(sites).toEqual([
      expect.objectContaining({ calleeName: "h", callerName: "inner", line: 1 }),
    ]);
  });

  it("captures a constructor call by its class name", async () => {
    const sites = await extractCallSites(
      { content: "function make() { return new Widget(); }", path: "src/new.ts" },
      ".ts",
      typescriptQuerySpec,
    );

    expect(sites).toEqual([expect.objectContaining({ calleeName: "Widget", callerName: "make" })]);
  });

  it("keeps the valid call sites when another match has no expression", async () => {
    const sites = await extractCallSites(
      {
        content: "function a() { b(); }\nconst mark = 1;",
        path: "src/mixed.ts",
      },
      ".ts",
      {
        ...typescriptQuerySpec,
        calls: [
          "(call_expression (identifier) @call.name (arguments) @call.expression)",
          "(identifier) @call.name",
        ].join("\n"),
      },
    );

    expect(sites).toEqual([expect.objectContaining({ calleeName: "b", callerName: "a" })]);
  });

  it("keeps the valid call sites when another match has no callee", async () => {
    const sites = await extractCallSites(
      { content: "function a() { b(); }", path: "src/no-callee.ts" },
      ".ts",
      {
        ...typescriptQuerySpec,
        calls: [
          "(call_expression function: (identifier) @call.name) @call.expression",
          "(function_declaration) @call.expression",
        ].join("\n"),
      },
    );

    expect(sites).toEqual([expect.objectContaining({ calleeName: "b", callerName: "a" })]);
  });

  it.each([
    { ext: ".py", source: "def outer():\n    inner()\n", spec: pythonQuerySpec },
    { ext: ".rs", source: "fn outer() { inner(); }", spec: rustQuerySpec },
    { ext: ".java", source: "class A { void outer() { inner(); } }", spec: javaQuerySpec },
  ])(
    "attributes a call inside a $ext function to its declaration",
    async ({ ext, spec, source }) => {
      const sites = await extractCallSites({ content: source, path: `src/file${ext}` }, ext, spec);

      expect(sites).toEqual([
        expect.objectContaining({ calleeName: "inner", callerName: "outer" }),
      ]);
    },
  );

  it("logs a debug entry when call-site extraction fails", async () => {
    const debug = vi.spyOn(appLogger, "debug").mockImplementation(() => undefined);

    try {
      await extractCallSites({ content: "function a() {}", path: "src/broken.ts" }, ".ts", {
        ...typescriptQuerySpec,
        calls: "(not_a_node) @call.name",
      });

      expect(debug).toHaveBeenCalledWith(
        expect.objectContaining({
          ext: ".ts",
          msg: "Tree-sitter call-site extraction failed",
          path: "src/broken.ts",
        }),
      );
    } finally {
      debug.mockRestore();
    }
  });
});

describe("resolveCallSites", () => {
  const exportedFoo = () =>
    buildSymbolIndex([
      moduleRef("src/b.ts", [
        { confidence: 78, exported: true, kind: "function", name: "foo", path: "src/b.ts" },
      ]),
    ]);

  it("resolves a call through a named import", () => {
    const index = buildSymbolIndex([
      moduleRef("src/b.ts", [
        { confidence: 78, exported: true, kind: "function", name: "foo", path: "src/b.ts" },
      ]),
    ]);

    const edges = resolveCallSites(
      [{ calleeName: "foo", callerName: "main", line: 3, path: "src/a.ts" }],
      new Map([
        [
          "src/a.ts",
          [
            {
              kind: "named",
              names: ["foo"],
              source: "./b",
            },
          ],
        ],
      ]),
      index,
      (_fromPath, specifier) => (specifier === "./b" ? "src/b.ts" : null),
    );

    expect(edges).toEqual([
      expect.objectContaining({ calleeName: "foo", resolved: true, targetPath: "src/b.ts" }),
    ]);
  });

  it("resolves a call through a default import", () => {
    const edges = resolveCallSites(
      [{ calleeName: "foo", callerName: "main", line: 3, path: "src/a.ts" }],
      new Map([["src/a.ts", [{ kind: "default", names: ["foo"], source: "./b" }]]]),
      exportedFoo(),
      () => "src/b.ts",
    );

    expect(edges).toEqual([
      expect.objectContaining({ calleeName: "foo", resolved: true, targetPath: "src/b.ts" }),
    ]);
  });

  it("leaves a namespace receiver call unresolved", () => {
    const edges = resolveCallSites(
      [
        {
          calleeName: "foo",
          callerName: "main",
          line: 3,
          path: "src/a.ts",
          receiver: "ns",
        },
      ],
      new Map([["src/a.ts", [{ kind: "namespace", names: ["ns"], source: "./b" }]]]),
      exportedFoo(),
      () => "src/b.ts",
    );

    expect(edges).toEqual([expect.objectContaining({ calleeName: "foo", resolved: false })]);
  });

  it("does not resolve a callee that is only exported by the default import's file", () => {
    const index = buildSymbolIndex([
      moduleRef("src/b.ts", [
        { confidence: 78, exported: true, kind: "function", name: "foo", path: "src/b.ts" },
        { confidence: 78, exported: true, kind: "function", name: "bar", path: "src/b.ts" },
      ]),
    ]);

    const edges = resolveCallSites(
      [{ calleeName: "bar", callerName: "main", line: 3, path: "src/a.ts" }],
      new Map([["src/a.ts", [{ kind: "default", names: ["foo"], source: "./b" }]]]),
      index,
      () => "src/b.ts",
    );

    expect(edges).toEqual([expect.objectContaining({ calleeName: "bar", resolved: false })]);
  });

  it("leaves a call through a require import unresolved", () => {
    const edges = resolveCallSites(
      [{ calleeName: "foo", callerName: "main", line: 3, path: "src/a.ts" }],
      new Map([["src/a.ts", [{ kind: "require", names: ["foo"], source: "./b" }]]]),
      exportedFoo(),
      () => "src/b.ts",
    );

    expect(edges).toEqual([expect.objectContaining({ calleeName: "foo", resolved: false })]);
  });

  it("skips side-effect imports and resolves through a named import", () => {
    const edges = resolveCallSites(
      [{ calleeName: "foo", callerName: "main", line: 3, path: "src/a.ts" }],
      new Map([
        [
          "src/a.ts",
          [
            { kind: "side-effect", source: "./b" },
            { kind: "named", names: ["foo"], source: "./b" },
          ],
        ],
      ]),
      exportedFoo(),
      () => "src/b.ts",
    );

    expect(edges).toEqual([
      expect.objectContaining({ calleeName: "foo", resolved: true, targetPath: "src/b.ts" }),
    ]);
  });

  it("leaves a local call without an import unresolved", () => {
    const edges = resolveCallSites(
      [{ calleeName: "foo", callerName: "main", line: 3, path: "src/a.ts" }],
      new Map(),
      exportedFoo(),
      () => "src/b.ts",
    );

    expect(edges).toEqual([
      {
        calleeName: "foo",
        callerName: "main",
        line: 3,
        path: "src/a.ts",
        resolved: false,
      },
    ]);
  });

  it("treats an import without a names list as a non-match", () => {
    const edges = resolveCallSites(
      [{ calleeName: "foo", callerName: "main", line: 3, path: "src/a.ts" }],
      new Map([["src/a.ts", [{ kind: "named", source: "./b" }]]]),
      exportedFoo(),
      () => "src/b.ts",
    );

    expect(edges).toEqual([expect.objectContaining({ calleeName: "foo", resolved: false })]);
  });

  it("leaves a call unresolved when the import cannot be resolved to a path", () => {
    const edges = resolveCallSites(
      [{ calleeName: "foo", callerName: "main", line: 3, path: "src/a.ts" }],
      new Map([["src/a.ts", [{ kind: "named", names: ["foo"], source: "./missing" }]]]),
      exportedFoo(),
      () => null,
    );

    expect(edges).toEqual([expect.objectContaining({ calleeName: "foo", resolved: false })]);
  });

  it("leaves a call unresolved when the target does not export the callee", () => {
    const index = buildSymbolIndex([
      moduleRef("src/b.ts", [
        { confidence: 78, exported: false, kind: "function", name: "foo", path: "src/b.ts" },
      ]),
    ]);

    const edges = resolveCallSites(
      [{ calleeName: "foo", callerName: "main", line: 3, path: "src/a.ts" }],
      new Map([["src/a.ts", [{ kind: "named", names: ["foo"], source: "./b" }]]]),
      index,
      () => "src/b.ts",
    );

    expect(edges).toEqual([expect.objectContaining({ calleeName: "foo", resolved: false })]);
  });

  it("preserves site order and one edge per site", () => {
    const sites = [
      { calleeName: "foo", callerName: "a", line: 1, path: "src/a.ts" },
      { calleeName: "foo", callerName: "a", line: 2, path: "src/a.ts" },
    ];

    const edges = resolveCallSites(
      sites,
      new Map([["src/a.ts", [{ kind: "named", names: ["foo"], source: "./b" }]]]),
      exportedFoo(),
      () => "src/b.ts",
    );

    expect(edges.map((edge) => edge.line)).toEqual([1, 2]);
    expect(edges.every((edge) => edge.resolved && edge.targetPath === "src/b.ts")).toBe(true);
  });

  it("returns the full resolved edge shape", () => {
    const edges = resolveCallSites(
      [{ calleeName: "foo", callerName: "main", line: 3, path: "src/a.ts" }],
      new Map([["src/a.ts", [{ kind: "named", names: ["foo"], source: "./b" }]]]),
      exportedFoo(),
      () => "src/b.ts",
    );

    expect(edges).toEqual([
      {
        calleeName: "foo",
        callerName: "main",
        line: 3,
        path: "src/a.ts",
        resolved: true,
        targetPath: "src/b.ts",
      },
    ]);
  });
});
