import { describe, expect, it } from "vitest";

import {
  collectAliasRules,
  findDependencyCycles,
  isLikelyInternalImportSpecifier,
  resolveModuleImport,
  resolveRelativeImport,
} from "./graph";

describe("graph helpers", () => {
  it("recognizes relative, alias and hash-style internal imports", () => {
    expect(isLikelyInternalImportSpecifier("./utils")).toBe(true);
    expect(isLikelyInternalImportSpecifier("@/app")).toBe(true);
    expect(isLikelyInternalImportSpecifier("~/lib")).toBe(true);
    expect(isLikelyInternalImportSpecifier("#internal")).toBe(true);
    expect(isLikelyInternalImportSpecifier("react")).toBe(false);
  });

  it("resolves relative imports against the current file position", () => {
    const fileSet = new Set(["src/utils/helpers.ts", "src/utils/index.ts", "src/server/app.ts"]);

    expect(resolveRelativeImport("src/server/app.ts", "../utils", fileSet)).toBe(
      "src/utils/index.ts",
    );
    expect(resolveRelativeImport("src/server/app.ts", "../missing", fileSet)).toBeNull();
  });

  it("resolves module imports by alias and basename fallback", () => {
    const fileSet = new Set([
      "src/features/user.ts",
      "src/features/index.ts",
      "src/server/context.ts",
    ]);
    const filesByBaseName = new Map<string, string[]>([["user", ["src/features/user.ts"]]]);
    const aliasRules = [{ prefix: "@/", targets: ["src/"] }];

    expect(resolveModuleImport("@/features/user", fileSet, filesByBaseName, aliasRules)).toBe(
      "src/features/user.ts",
    );
    expect(resolveModuleImport("user", fileSet, filesByBaseName)).toBe("src/features/user.ts");
  });

  it("collects tsconfig path aliases and detects directed cycles", () => {
    const files = [
      {
        content:
          '{"compilerOptions":{"baseUrl":".","paths":{"@app/*":["src/*"],"@core/*":["core/*"]}}}',
        path: "configs/tsconfig.json",
      },
    ];

    const aliasRules = collectAliasRules(files);
    expect(aliasRules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ prefix: "@app/", targets: expect.any(Array) }),
      ]),
    );

    const graph = new Map<string, Set<string>>([
      ["a", new Set(["b"])],
      ["b", new Set(["c"])],
      ["c", new Set(["a"])],
    ]);

    const cycles = findDependencyCycles(graph);
    expect(cycles).toHaveLength(1);
    expect(cycles[0]).toEqual(["a", "b", "c"]);
  });
});

describe("resolveRelativeImport", () => {
  it("returns null for a non-relative specifier", () => {
    expect(
      resolveRelativeImport("src/server/app.ts", "react", new Set(["src/server/app.ts"])),
    ).toBeNull();
    expect(resolveRelativeImport("src/server/app.ts", "@/server/app", new Set())).toBeNull();
  });
});

describe("resolveModuleImport", () => {
  it("resolves an exact module path present in the file set", () => {
    const fileSet = new Set(["src/features/user.ts"]);

    expect(resolveModuleImport("src/features/user.ts", fileSet, new Map())).toBe(
      "src/features/user.ts",
    );
    expect(resolveModuleImport("src/features/user", fileSet, new Map())).toBe(
      "src/features/user.ts",
    );
  });

  it("returns null when a package specifier matches no known file", () => {
    expect(resolveModuleImport("react", new Set(), new Map())).toBeNull();
  });

  it("skips alias rules whose prefix does not match", () => {
    const fileSet = new Set(["src/features/user.ts"]);
    const aliasRules = [
      { prefix: "~", targets: ["lib/"] },
      { prefix: "@/", targets: ["src/"] },
    ];

    expect(resolveModuleImport("@/features/user", fileSet, new Map(), aliasRules)).toBe(
      "src/features/user.ts",
    );
  });

  it("returns null when the alias prefix matches but no target file exists", () => {
    expect(
      resolveModuleImport("@/missing", new Set(["src/other.ts"]), new Map(), [
        { prefix: "@/", targets: ["src/"] },
      ]),
    ).toBeNull();
  });

  it("prefers a TypeScript file when several basenames match", () => {
    const filesByBaseName = new Map([["util.ts", ["src/a/util.js", "src/b/util.ts"]]]);

    expect(resolveModuleImport("util.ts", new Set(), filesByBaseName)).toBe("src/b/util.ts");
  });

  it("falls back to the first basename match when no TypeScript file exists", () => {
    const filesByBaseName = new Map([["util.js", ["src/a/util.js", "src/b/util.js"]]]);

    expect(resolveModuleImport("util.js", new Set(), filesByBaseName)).toBe("src/a/util.js");
  });
});

describe("collectAliasRules", () => {
  it("ignores unparseable tsconfig files, missing paths, and empty target lists", () => {
    const rules = collectAliasRules([
      { content: "{ not valid json", path: "broken/tsconfig.json" },
      { content: '{"compilerOptions":{"baseUrl":"."}}', path: "no-paths/tsconfig.json" },
      { content: '{"compilerOptions":{"paths":{"@empty/*":[]}}}', path: "empty/tsconfig.json" },
      {
        content: '{"compilerOptions":"not-an-object"}',
        path: "bad-shape/tsconfig.json",
      },
      {
        content: '{"compilerOptions":{"paths":{"@exact":["src/exact.ts"],"@/*":["*"]}}}',
        path: "exact/tsconfig.json",
      },
      {
        content: '{"compilerOptions":{"baseUrl":"src","paths":{"@/*":["*"]}}}',
        path: "ok/tsconfig.app.json",
      },
      { content: "export {}", path: "ok/src.ts" },
    ]);

    expect(rules).toEqual([
      { prefix: "@exact", targets: ["exact/src/exact.ts"] },
      { prefix: "@/", targets: ["exact"] },
      { prefix: "@/", targets: ["ok/src"] },
    ]);
  });
});

describe("findDependencyCycles", () => {
  it("returns no cycles for an acyclic graph", () => {
    const graph = new Map<string, Set<string>>([
      ["a", new Set(["b"])],
      ["b", new Set(["c"])],
    ]);

    expect(findDependencyCycles(graph)).toEqual([]);
  });

  it("detects a self edge as a cycle", () => {
    const cycles = findDependencyCycles(new Map([["a", new Set(["a"])]]));

    expect(cycles.length).toBeGreaterThan(0);
    expect(cycles.every((cycle) => cycle.includes("a"))).toBe(true);
  });

  it("orders multiple cycles from shortest to longest", () => {
    const graph = new Map<string, Set<string>>([
      ["a", new Set(["b"])],
      ["b", new Set(["a"])],
      ["x", new Set(["y"])],
      ["y", new Set(["z"])],
      ["z", new Set(["x"])],
    ]);

    const lengths = findDependencyCycles(graph).map((cycle) => cycle.length);

    expect(lengths).toContain(2);
    expect(lengths).toContain(3);
    expect(lengths).toEqual([...lengths].sort((left, right) => left - right));
  });

  it("adds nodes that only appear as edge targets", () => {
    const graph = new Map<string, Set<string>>([
      ["a", new Set(["b", "c"])],
      ["b", new Set(["a"])],
    ]);

    const cycles = findDependencyCycles(graph);

    expect(cycles.flat()).toEqual(expect.arrayContaining(["a", "b"]));
  });

  it("is deterministic for the same graph map", () => {
    const build = () =>
      new Map<string, Set<string>>([
        ["a", new Set(["b"])],
        ["b", new Set(["c"])],
        ["c", new Set(["a"])],
      ]);

    expect(findDependencyCycles(build())).toEqual(findDependencyCycles(build()));
  });
});
