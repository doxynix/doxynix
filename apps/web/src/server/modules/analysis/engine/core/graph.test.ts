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

  // breaks when: the specifier is normalized before the relative check, which turns "./utils" into
  // "utils" so the dominant relative-import style never resolves.
  it("resolves a single-dot relative import against the importing file", () => {
    const fileSet = new Set(["src/utils.ts", "src/nested/index.ts", "src/app.ts"]);

    expect(resolveRelativeImport("src/app.ts", "./utils", fileSet)).toBe("src/utils.ts");
    expect(resolveRelativeImport("src/app.ts", "./nested/index", fileSet)).toBe(
      "src/nested/index.ts",
    );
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

describe("isLikelyInternalImportSpecifier", () => {
  it("classifies a padded specifier by its trimmed value", () => {
    expect(isLikelyInternalImportSpecifier("  ./utils  ")).toBe(true);
    expect(isLikelyInternalImportSpecifier("\t@/app\n")).toBe(true);
    expect(isLikelyInternalImportSpecifier("  react  ")).toBe(false);
  });

  it("accepts up to two alias markers and only at the start of the specifier", () => {
    expect(isLikelyInternalImportSpecifier("@@/shared")).toBe(true);
    expect(isLikelyInternalImportSpecifier("~~/lib")).toBe(true);
    expect(isLikelyInternalImportSpecifier("pkg@/sub")).toBe(false);
  });
});

describe("resolveRelativeImport", () => {
  it("returns null for a non-relative specifier", () => {
    expect(
      resolveRelativeImport("src/server/app.ts", "react", new Set(["src/server/app.ts"])),
    ).toBeNull();
    expect(resolveRelativeImport("src/server/app.ts", "@/server/app", new Set())).toBeNull();
  });

  it("returns null for a bare specifier even when a sibling path would match", () => {
    // `react` must stay external, not become `src/server/react`
    expect(
      resolveRelativeImport("src/server/app.ts", "react", new Set(["src/server/react"])),
    ).toBeNull();
  });

  it("resolves an exact target that has no extension", () => {
    expect(resolveRelativeImport("src/server/app.ts", "../b", new Set(["src/b"]))).toBe("src/b");
  });

  it("resolves a relative specifier padded with whitespace", () => {
    // breaks when: the specifier is checked untrimmed, so the leading dot is missed
    const fileSet = new Set(["src/utils.ts"]);

    expect(resolveRelativeImport("src/app.ts", "  ./utils  ", fileSet)).toBe("src/utils.ts");
  });

  it("resolves a directory index and a Python package module", () => {
    expect(
      resolveRelativeImport("src/server/app.ts", "../utils", new Set(["src/utils/index.ts"])),
    ).toBe("src/utils/index.ts");
    expect(
      resolveRelativeImport("src/server/app.ts", "../utils", new Set(["src/utils/index.js"])),
    ).toBe("src/utils/index.js");
    expect(
      resolveRelativeImport("src/server/app.ts", "../pkg", new Set(["src/pkg/__init__.py"])),
    ).toBe("src/pkg/__init__.py");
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

  it("returns null when a basename maps to an empty candidate list", () => {
    // breaks when: the empty-list guard is dropped, so `matches[0]` returns undefined
    expect(resolveModuleImport("api", new Set(), new Map([["api", []]]))).toBeNull();
  });

  it("does not alias-resolve when no alias rules are supplied", () => {
    // breaks when: the default rule list is non-empty and matches via `String(undefined)`
    expect(resolveModuleImport("undefined-module", new Set(), new Map())).toBeNull();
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

  it("does not let a non-matching alias prefix consume the specifier", () => {
    const fileSet = new Set(["src/x.ts"]);

    expect(
      resolveModuleImport("@/x", fileSet, new Map(), [{ prefix: "~", targets: ["src/"] }]),
    ).toBeNull();
  });

  it("normalizes repeated slashes in an alias suffix", () => {
    expect(
      resolveModuleImport("@//features/user", new Set(["src/features/user.ts"]), new Map(), [
        { prefix: "@/", targets: ["src/"] },
      ]),
    ).toBe("src/features/user.ts");
  });
});

describe("resolveModuleImport extension candidates", () => {
  it.each([
    ["src/api", "src/api.js"],
    ["src/api", "src/api.py"],
    ["src/api", "src/api.go"],
    ["src/api", "src/api.java"],
    ["src/api", "src/api.kt"],
    ["src/api", "src/api.cs"],
    ["src/api", "src/api.php"],
    ["src/api", "src/api.rb"],
    ["src/api", "src/api.rs"],
    ["src/api", "src/api.bsl"],
  ])("resolves %s to the sibling %s", (specifier, file) => {
    expect(resolveModuleImport(specifier, new Set([file]), new Map())).toBe(file);
  });

  it.each([
    ["src/pkg", "src/pkg/index.ts"],
    ["src/pkg", "src/pkg/index.js"],
    ["src/pkg", "src/pkg/__init__.py"],
  ])("resolves the package directory %s to %s", (specifier, file) => {
    expect(resolveModuleImport(specifier, new Set([file]), new Map())).toBe(file);
  });

  it.each([
    ["api.ts", "src/deep/api.ts"],
    ["api.js", "src/pkg/api.js"],
    ["api.py", "src/deep/api.py"],
    ["api.go", "src/deep/api.go"],
    ["api.java", "src/deep/api.java"],
    ["api.kt", "src/deep/api.kt"],
    ["api.cs", "src/deep/api.cs"],
    ["api.php", "src/deep/api.php"],
    ["api.rb", "src/deep/api.rb"],
    ["api.rs", "src/deep/api.rs"],
    ["api.bsl", "src/deep/api.bsl"],
  ])("falls back to the unique basename %s", (fileName, file) => {
    expect(resolveModuleImport("api", new Set(), new Map([[fileName, [file]]]))).toBe(file);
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

  it("strips block comments, line comments and trailing commas", () => {
    const rules = collectAliasRules([
      {
        content: [
          "// header comment",
          "/*",
          " * alias block",
          " */",
          "{",
          '  "compilerOptions": {',
          '    "baseUrl": ".",',
          '    "paths": {',
          '      "@app/*": ["src/*"], // trailing line comment',
          '      "@core/*": ["core/*"],',
          "    },",
          "  },",
          "}",
        ].join("\n"),
        path: "config/tsconfig.json",
      },
    ]);

    expect(rules).toEqual([
      { prefix: "@app/", targets: ["config/src/"] },
      { prefix: "@core/", targets: ["config/core/"] },
    ]);
  });

  it("keeps the character before an inline comment so a closing brace survives", () => {
    // breaks when: the line-comment replacement drops the captured character, unbalancing the JSON
    const rules = collectAliasRules([
      {
        content:
          '{\n  "compilerOptions": {\n    "paths": {"@app/*": ["src/*"]}// alias map\n  }\n}',
        path: "config/tsconfig.json",
      },
    ]);

    expect(rules).toEqual([{ prefix: "@app/", targets: ["config/src/"] }]);
  });

  it("ignores JSON configs whose path is not a tsconfig file", () => {
    const rules = collectAliasRules([
      {
        content: '{"compilerOptions":{"paths":{"@other/*":["other/*"]}}}',
        path: "config/package.json",
      },
      {
        content: '{"compilerOptions":{"paths":{"@backup/*":["backup/*"]}}}',
        path: "config/tsconfig.json.bak",
      },
    ]);

    expect(rules).toEqual([]);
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

  it("does not invent edges for a node that only appears as an edge target", () => {
    // breaks when: the analysis buffer is seeded with a synthetic entry, which then
    // dedupes against the real target-only node it starts with
    const graph = new Map<string, Set<string>>([
      ["a", new Set(["b"])],
      ["b", new Set(["a"])],
      ["t", new Set(["S"])],
    ]);

    expect(findDependencyCycles(graph)).toEqual([["a", "b"]]);
  });

  it("orders cycles shortest-first even when the longest cycle is declared first", () => {
    const graph = new Map<string, Set<string>>([
      ["x", new Set(["y"])],
      ["y", new Set(["z"])],
      ["z", new Set(["x"])],
      ["a", new Set(["b"])],
      ["b", new Set(["a"])],
    ]);

    expect(findDependencyCycles(graph).map((cycle) => cycle.length)).toEqual([2, 3]);
  });

  it("caps the reported cycles at the schema limit", () => {
    const graph = new Map<string, Set<string>>();

    for (let index = 0; index < 101; index += 1) {
      graph.set(`a${index}`, new Set([`b${index}`]));
      graph.set(`b${index}`, new Set([`a${index}`]));
    }

    expect(findDependencyCycles(graph)).toHaveLength(100);
  });
});
