import { describe, expect, it } from "vitest";
import { Query, type QueryCapture } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { parseFixture } from "./test-utils";
import { typescriptQuerySpec } from "./typescript";

const EXT = ".ts";

const FIXTURE = [
  'import { Hono } from "hono";',
  "export function greet(name: string) { return name; }",
  "class UserService { run() {} }",
  "interface UserRepo { find(): void }",
  "type Id = string;",
  "enum Role { Admin }",
  'const app = new Hono(); app.get("/users", handler);',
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
  return new Set(texts(capture(typescriptQuerySpec.imports), "import.source"));
}

describe("typescriptQuerySpec", () => {
  it("captures real symbol names", async () => {
    await withCaptures(FIXTURE, (capture) => {
      expect(texts(capture(typescriptQuerySpec.symbols), /^symbol\.[a-z]+\.name$/u)).toEqual([
        "greet",
        "UserService",
        "run",
        "UserRepo",
        "Id",
        "Role",
      ]);
    });
  });

  it("captures TypeScript imports, exports, routes, entrypoints and calls", async () => {
    await withCaptures(FIXTURE, (capture) => {
      expect([...new Set(texts(capture(typescriptQuerySpec.imports), "import.source"))]).toEqual([
        "hono",
      ]);
      expect(texts(capture(typescriptQuerySpec.exports), "export.name")).toEqual(["greet"]);
      expect(texts(capture(typescriptQuerySpec.routes), "route.path")).toEqual(["/users"]);
      expect(texts(capture(typescriptQuerySpec.entrypoints), "entrypoint.runtime")).toEqual([
        "Hono",
      ]);
      expect(texts(capture(typescriptQuerySpec.calls), "call.constructor")).toEqual(["Hono"]);
      expect(texts(capture(typescriptQuerySpec.calls), "call.method")).toEqual(["get"]);
    });
  });

  it("detects the TypeScript framework from the modules the imports query produces", async () => {
    await withCaptures(FIXTURE, (capture) => {
      expect(typescriptQuerySpec.detectFramework?.(importedModules(capture))).toBe("Hono");
    });
    await withCaptures('import { Hono } from "hono/client";\n', (capture) => {
      expect(typescriptQuerySpec.detectFramework?.(importedModules(capture))).toBe("Hono");
    });
    await withCaptures('import express from "express";\n', (capture) => {
      expect(typescriptQuerySpec.detectFramework?.(importedModules(capture))).toBe("Express");
    });
    await withCaptures('import fastify from "fastify";\n', (capture) => {
      expect(typescriptQuerySpec.detectFramework?.(importedModules(capture))).toBe("Fastify");
    });
    await withCaptures('import cors from "fastify/cors";\n', (capture) => {
      expect(typescriptQuerySpec.detectFramework?.(importedModules(capture))).toBe("Fastify");
    });
    await withCaptures('import x from "x";\n', (capture) => {
      expect(typescriptQuerySpec.detectFramework?.(importedModules(capture))).toBeUndefined();
    });
  });

  it("returns no captures for empty source", async () => {
    await withCaptures("", (capture) => {
      for (const querySource of [
        typescriptQuerySpec.symbols,
        typescriptQuerySpec.imports,
        typescriptQuerySpec.exports,
        typescriptQuerySpec.routes,
        typescriptQuerySpec.entrypoints,
        typescriptQuerySpec.calls,
        typescriptQuerySpec.complexity ?? "",
      ]) {
        expect(capture(querySource)).toEqual([]);
      }
    });
  });
});
