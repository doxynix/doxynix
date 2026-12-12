import { describe, expect, it } from "vitest";

import { mapAddedLinesToNodes } from "./diff-node-mapper";

describe("mapAddedLinesToNodes", () => {
  it("walks from a changed line up to the enclosing declaration", async () => {
    const nodes = await mapAddedLinesToNodes(
      {
        content: ["function a() {", "  return 1;", "}", "function b() {", "  return 2;", "}"].join(
          "\n",
        ),
        path: "src/a.ts",
      },
      [2, 5],
    );

    expect(nodes).toEqual([
      expect.objectContaining({ line: 2, name: "a", nodeType: "function_declaration" }),
      expect.objectContaining({ line: 5, name: "b", nodeType: "function_declaration" }),
    ]);
  });

  it("names an arrow function after its variable declarator", async () => {
    const nodes = await mapAddedLinesToNodes(
      {
        content: ["const handler = () => {", "  return 1;", "};"].join("\n"),
        path: "src/handler.ts",
      },
      [2],
    );

    expect(nodes).toEqual([
      expect.objectContaining({ line: 2, name: "handler", nodeType: "arrow_function" }),
    ]);
  });

  it("names a function expression after its variable declarator", async () => {
    const nodes = await mapAddedLinesToNodes(
      {
        content: ["const handler = function () {", "  return 1;", "};"].join("\n"),
        path: "src/handler.ts",
      },
      [2],
    );

    expect(nodes).toEqual([
      expect.objectContaining({ line: 2, name: "handler", nodeType: "function_expression" }),
    ]);
  });

  it("attributes a grammar without a name field by node type alone", async () => {
    const nodes = await mapAddedLinesToNodes(
      {
        content: ["int add(int a, int b) {", "  return a + b;", "}"].join("\n"),
        path: "src/math.c",
      },
      [2],
    );

    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({
      line: 2,
      nodeType: "function_definition",
      path: "src/math.c",
    });
    expect(nodes[0]?.name).toBeUndefined();
  });

  it("returns nothing for an extension with no grammar spec", async () => {
    const nodes = await mapAddedLinesToNodes({ content: "hello", path: "notes.txt" }, [1]);

    expect(nodes).toEqual([]);
  });

  it("skips a source larger than the parse budget instead of parsing it", async () => {
    // parseSource bails above MAX_PARSE_BYTES (5 MB) without touching the wasm parser.
    const oversized = "//".repeat(2_500_001);

    const nodes = await mapAddedLinesToNodes({ content: oversized, path: "src/huge.ts" }, [1]);

    expect(nodes).toEqual([]);
  });

  it("keeps scanning past an added line that sits outside every declaration", async () => {
    const nodes = await mapAddedLinesToNodes(
      {
        content: ["import x from 'y';", "function a() {", "  return 1;", "}"].join("\n"),
        path: "src/a.ts",
      },
      [1, 3],
    );

    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({ line: 3, name: "a", nodeType: "function_declaration" });
  });
});
