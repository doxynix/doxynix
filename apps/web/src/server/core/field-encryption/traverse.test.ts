import { describe, expect, it } from "vitest";

import { type TreeNode, traverseTree } from "./traverse";

// traverse.ts caps the walk at 64 path segments, so the deepest visited node sits at 64.
const MAX_DEPTH = 64;

describe("traverseTree", () => {
  it("visits every nested value with its dotted path", () => {
    const seen: Array<[string, unknown]> = [];
    // Biome's `useSortedKeys` assist fixes this literal's declaration order to `data` before `where`, so that is the DFS order asserted below.
    const input = { args: { data: { name: "x" }, where: { email: "a@b.c" } } };

    traverseTree(
      input,
      (_state, node) => {
        if (typeof node.value === "string") {
          seen.push([node.path.join("."), node.value]);
        }
        return undefined;
      },
      undefined,
    );

    expect(seen).toEqual([
      ["args.data.name", "x"],
      ["args.where.email", "a@b.c"],
    ]);
  });

  it("carries state so a model can change when descending a relation", () => {
    const connections: Record<string, string> = { accounts: "Account" };
    const visited: Array<[string, string]> = [];

    traverseTree(
      { data: { accounts: { accessToken: "tok" } } },
      (model, node) => {
        if (typeof node.value === "string" && node.key === "accessToken") {
          visited.push([model, node.value]);
        }
        return connections[node.key] ?? model;
      },
      "User",
    );

    expect(visited).toEqual([["Account", "tok"]]);
  });

  it("terminates on null, undefined and empty collections", () => {
    for (const input of [null, undefined, 0, "", [], {}, true]) {
      expect(() => traverseTree(input, (s) => s, "User")).not.toThrow();
    }
  });

  it("does not recurse into a self-referencing cycle forever", () => {
    const cyclic: Record<string, unknown> = { name: "a" };
    cyclic.self = cyclic;
    let count = 0;

    expect(() =>
      traverseTree(
        cyclic,
        (s, node) => {
          if (node.type === "string") {
            count += 1;
          }
          return s;
        },
        "User",
      ),
    ).not.toThrow();
    expect(count).toBe(1);
  });

  it("reports the root node with an empty key and path", () => {
    const nodes: TreeNode[] = [];

    traverseTree(
      { name: "x" },
      (state, node) => {
        nodes.push(node);
        return state;
      },
      "User",
    );

    expect(nodes[0]?.key).toBe("");
    expect(nodes[0]?.path).toEqual([]);
  });

  it("classifies every value kind a Prisma payload can hold", () => {
    const seen: Array<[string, string]> = [];

    traverseTree(
      { list: [1], nil: null, nothing: undefined, num: 7, obj: { nested: true }, text: "s" },
      (_state, node) => {
        seen.push([node.path.join("."), node.type]);
        return undefined;
      },
      undefined,
    );

    expect(seen).toEqual([
      ["", "object"],
      ["list", "array"],
      ["list.0", "number"],
      ["nil", "null"],
      ["nothing", "undefined"],
      ["num", "number"],
      ["obj", "object"],
      ["obj.nested", "boolean"],
      ["text", "string"],
    ]);
  });

  it("visits down to a 64-segment path and drops anything deeper", () => {
    let deep: Record<string, unknown> = { leaf: "end" };
    for (let level = 0; level < 70; level += 1) {
      deep = { child: deep };
    }
    const depths: number[] = [];

    traverseTree(
      deep,
      (state, node) => {
        depths.push(node.path.length);
        return state;
      },
      undefined,
    );

    expect(depths).toEqual(Array.from({ length: MAX_DEPTH + 1 }, (_, index) => index));
  });

  it("finishes a cyclic walk with one visit per object instead of spinning", () => {
    const cyclic: Record<string, unknown> = { name: "a" };
    cyclic.self = cyclic;
    const visited: string[] = [];

    traverseTree(
      cyclic,
      (state, node) => {
        if (visited.length === 8) {
          throw new Error(`still visiting ${node.path.join(".")} after the walk should have ended`);
        }
        visited.push(node.path.join("."));
        return state;
      },
      "User",
    );

    expect(visited).toEqual(["", "name"]);
  });
});
