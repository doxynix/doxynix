import { describe, expect, it } from "vitest";
import { Query } from "web-tree-sitter";

import { createParser, getSpecByExt, loadLanguage } from "@/server/core/tree-sitter";

import { pythonQuerySpec } from "./python";
import { parseFixture } from "./test-utils";

const FIXTURE = [
  "import os",
  "import numpy as np",
  "from fastapi import FastAPI",
  "",
  '@app.get("/x")',
  "def handler(a: int, b: str) -> str:",
  "    return a",
  "",
  "class User:",
  "    def run(self, x):",
  "        return x",
].join("\n");

function pySpec() {
  const spec = getSpecByExt(".py");
  expect(spec).toBeDefined();
  if (spec == null) {
    throw new Error("missing grammar spec");
  }
  return spec;
}

describe("pythonQuerySpec", () => {
  it("captures Python declarations, imports and routes", async () => {
    const parser = await createParser();
    try {
      const language = await loadLanguage(".py", pySpec());
      parser.setLanguage(language);
      const tree = parseFixture(parser, FIXTURE);
      try {
        const symbolQuery = new Query(language, pythonQuerySpec.symbols);
        try {
          const names = symbolQuery
            .captures(tree.rootNode)
            .filter((capture) => /^symbol\.[a-z]+\.name$/u.test(capture.name))
            .map((capture) => capture.node.text);

          expect(names).toEqual(["handler", "User", "run"]);
        } finally {
          symbolQuery.delete();
        }

        const importQuery = new Query(language, pythonQuerySpec.imports);
        try {
          const sources = importQuery
            .captures(tree.rootNode)
            .filter((capture) => capture.name === "import.source")
            .map((capture) => capture.node.text);

          expect(sources).toEqual(["os", "numpy", "fastapi"]);
        } finally {
          importQuery.delete();
        }

        const routeQuery = new Query(language, pythonQuerySpec.routes);
        try {
          const captures = routeQuery.captures(tree.rootNode);
          const routes = captures
            .filter((capture) => capture.name === "route.path")
            .map((capture) => capture.node.text);
          const methods = captures
            .filter((capture) => capture.name === "route.method")
            .map((capture) => capture.node.text);

          expect(routes).toEqual(["/x"]);
          expect(methods).toEqual(["get"]);
        } finally {
          routeQuery.delete();
        }
      } finally {
        tree.delete();
      }
    } finally {
      parser.delete();
    }
  });
});
