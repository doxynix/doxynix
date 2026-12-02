import { describe, expect, it } from "vitest";

import type { ModuleRef, RepositoryEvidence } from "../engine/core/discovery.types";
import type { RepoMetrics } from "../engine/core/metrics.types";
import type { RepositoryModuleFile } from "./context-manager";
import { buildMapperSkeleton } from "./mapper-skeleton";

const makeMetrics = (overrides: Partial<RepoMetrics> = {}): RepoMetrics =>
  ({
    analysisCoverage: {
      heuristicFiles: 10,
      parserCoveragePercent: 50,
      totalFiles: 20,
      treeSitterFiles: 8,
      typeScriptAstFiles: 6,
    },
    churnHotspots: [],
    dependencyHotspots: [{ exports: 1, inbound: 1, outbound: 1, path: "dep.ts" }],
    languages: [{ lines: 500, name: "TypeScript" }],
    techStack: ["TypeScript", "React"],
    tsStaticHints: [],
    ...overrides,
  }) as unknown as RepoMetrics;

const makeEvidence = (overrides: Partial<RepositoryEvidence> = {}): RepositoryEvidence =>
  ({
    configs: [],
    dependencyGraph: {
      edges: [],
      resolvedEdges: 7,
      unresolvedImportSpecifiers: 1,
      unresolvedSamples: [{ fromPath: "src/x.ts", specifier: "pkg" }],
    },
    entrypoints: [],
    fileCategoryBreakdown: [{ category: "runtime-source", count: 5 }],
    frameworkFacts: [{ category: "framework", confidence: 0.9, name: "React" }],
    modules: [],
    routeInventory: {
      estimatedOperations: 3,
      frameworks: ["express"],
      sourceFiles: [],
    },
    routes: [],
    ...overrides,
  }) as unknown as RepositoryEvidence;

const file = (path: string, lines: number): RepositoryModuleFile => ({
  content: Array.from({ length: lines }, (_, index) => `line-${index}`).join("\n"),
  path,
});

const parse = (skeleton: string) => JSON.parse(skeleton) as Record<string, unknown>;

const moduleAt = (path: string, overrides: Partial<ModuleRef> = {}): ModuleRef => ({
  apiSurface: 0,
  categories: ["runtime-source"],
  entrypointHints: [],
  exports: 0,
  frameworkHints: [],
  imports: [],
  parseTier: "heuristic",
  path,
  routeCount: 0,
  symbols: [],
  ...overrides,
});

const depEdge = (
  fromPath: string,
  toPath: string | undefined,
  kind: "external" | "internal" = "internal",
  resolved = true,
) => ({
  fromPath,
  kind,
  resolved,
  specifier: toPath ?? "missing-package",
  ...(toPath == null ? {} : { toPath }),
});

const topology = (skeleton: string) =>
  parse(skeleton).dependencyTopology as {
    internalEdges: Array<{ f: string; t: string }>;
    moduleAdjacency: Array<{ in: string[]; out: string[]; p: string }>;
    omittedInternalEdges: number;
  };

describe("buildMapperSkeleton", () => {
  it("selects files with loc > 5 and sorts by score", () => {
    const skeleton = buildMapperSkeleton(
      [file("src/small.ts", 3), file("src/main.ts", 8), file("src/other.ts", 8)],
      makeMetrics(),
      makeEvidence({
        entrypoints: [{ confidence: 0.9, kind: "runtime", path: "src/main.ts", reason: "main" }],
      }),
    );

    const payload = parse(skeleton);
    const files = payload.files as Array<{ p: string; role: string }>;

    expect(files).toHaveLength(2);
    expect(files[0]).toEqual({ loc: 8, p: "src/main.ts", role: "source" });
    expect(files[1]).toEqual({ loc: 8, p: "src/other.ts", role: "source" });
  });

  it("assigns config/api roles and marks server/ui by path", () => {
    const skeleton = buildMapperSkeleton(
      [
        file("tsconfig.json", 20),
        file("api/routes.ts", 20),
        file("server/index.ts", 20),
        file("lib/server/index.ts", 20),
        file("src/client/button.tsx", 20),
        file("plain/util.ts", 20),
      ],
      makeMetrics(),
      makeEvidence({
        configs: [{ confidence: 0.9, kind: "json", path: "tsconfig.json" }],
        routes: [{ confidence: 0.9, kind: "http", path: "/users", sourcePath: "api/routes.ts" }],
      }),
    );

    const files = parse(skeleton).files as Array<{ p: string; role: string }>;
    const byPath = new Map(files.map((entry) => [entry.p, entry.role]));

    expect(byPath.get("tsconfig.json")).toBe("config");
    expect(byPath.get("api/routes.ts")).toBe("api");
    expect(byPath.get("server/index.ts")).toBe("source");
    expect(byPath.get("lib/server/index.ts")).toBe("server");
    expect(byPath.get("src/client/button.tsx")).toBe("ui");
    expect(byPath.get("plain/util.ts")).toBe("source");
  });

  it("when all files are small, files is empty but the skeleton is kept", () => {
    const skeleton = buildMapperSkeleton([file("a.ts", 3)], makeMetrics(), makeEvidence());

    const payload = parse(skeleton);

    expect(payload.files).toEqual([]);
    expect(payload.analysisCoverage).toEqual({
      heuristicFiles: 10,
      parserCoveragePercent: 50,
      totalFiles: 20,
      treeSitterFiles: 8,
      typeScriptAstFiles: 6,
    });
    expect(payload.graphReliability).toEqual({
      resolvedEdges: 7,
      unresolvedImportSpecifiers: 1,
      unresolvedSamples: [{ fromPath: "src/x.ts", specifier: "pkg" }],
    });
    expect(payload.openapiInventory).toEqual({
      estimatedOperations: 0,
      pathPatterns: [],
      sourceFiles: [],
    });
    expect(payload.languages).toEqual([{ lines: 500, name: "TypeScript" }]);
    expect(payload.techStack).toEqual(["TypeScript", "React"]);
    expect(Array.isArray(payload.reportFocus)).toBe(true);
  });

  it("filters and sorts modules by architectural relevance", () => {
    const modules = [
      {
        apiSurface: 1,
        categories: ["config"],
        entrypointHints: [],
        exports: 1,
        frameworkHints: [],
        imports: [],
        parseTier: "heuristic" as const,
        path: "src/weak",
        routeCount: 0,
        symbols: [],
      },
      {
        apiSurface: 9,
        categories: ["runtime-source"],
        entrypointHints: [],
        exports: 5,
        frameworkHints: [],
        imports: [],
        parseTier: "heuristic" as const,
        path: "src/strong",
        routeCount: 4,
        symbols: [],
      },
    ] as unknown as ModuleRef[];

    const skeleton = buildMapperSkeleton(
      [file("src/strong/a.ts", 10), file("src/weak/b.ts", 10)],
      makeMetrics(),
      makeEvidence({ modules }),
    );

    const payload = parse(skeleton);
    const compactedModules = payload.modules as Array<{ path: string; apiSurface: number }>;

    expect(compactedModules.map((module) => module.path)).toEqual(["src/strong"]);
    expect(compactedModules[0]).toEqual(
      expect.objectContaining({ apiSurface: 9, exports: 5, routeCount: 4 }),
    );
  });

  it("accounts for openapiInventory from metrics as an api source", () => {
    const skeleton = buildMapperSkeleton(
      [file("openapi.yaml", 30)],
      makeMetrics({
        openapiInventory: {
          estimatedOperations: 1,
          pathPatterns: [],
          sourceFiles: ["openapi.yaml"],
        },
      }),
      makeEvidence(),
    );

    const files = parse(skeleton).files as Array<{ p: string; role: string }>;

    expect(files[0]?.role).toBe("api");
  });
});

describe("buildMapperSkeleton file roles and scoring", () => {
  // breaks when: a module-keyed test path stops short-circuiting to the test role
  it("labels a module-keyed test file as test", () => {
    const skeleton = buildMapperSkeleton(
      [file("src/user.test.ts", 12)],
      makeMetrics(),
      makeEvidence({ modules: [moduleAt("src/user.test.ts", { categories: ["test"] })] }),
    );

    const files = parse(skeleton).files as Array<{ p: string; role: string }>;

    expect(files[0]).toEqual({ loc: 12, p: "src/user.test.ts", role: "test" });
  });

  it("labels a primary architecture module as source and ranks its file above longer files", () => {
    const skeleton = buildMapperSkeleton(
      [file("src/core/engine.ts", 10), file("src/loose.ts", 400)],
      makeMetrics(),
      makeEvidence({ modules: [moduleAt("src/core/engine.ts")] }),
    );

    const files = parse(skeleton).files as Array<{ p: string; role: string }>;

    expect(files.map((entry) => entry.p)).toEqual(["src/core/engine.ts", "src/loose.ts"]);
    expect(files[0]?.role).toBe("source");
  });

  it("labels a secondary architecture module as runtime-support and applies its bonus", () => {
    const skeleton = buildMapperSkeleton(
      [file("src/support/env.ts", 10), file("src/loose.ts", 100)],
      makeMetrics(),
      makeEvidence({
        modules: [moduleAt("src/support/env.ts", { categories: ["runtime-source", "config"] })],
      }),
    );

    const files = parse(skeleton).files as Array<{ p: string; role: string }>;

    expect(files.map((entry) => entry.p)).toEqual(["src/support/env.ts", "src/loose.ts"]);
    expect(files[0]?.role).toBe("runtime-support");
  });

  it("labels a components path as ui", () => {
    const skeleton = buildMapperSkeleton(
      [file("src/components/button.tsx", 12)],
      makeMetrics(),
      makeEvidence(),
    );

    const files = parse(skeleton).files as Array<{ p: string; role: string }>;

    expect(files[0]?.role).toBe("ui");
  });

  it("ranks a config file above a much longer plain file", () => {
    const skeleton = buildMapperSkeleton(
      [file("tsconfig.json", 10), file("src/loose.ts", 400)],
      makeMetrics(),
      makeEvidence({ configs: [{ confidence: 0.9, kind: "json", path: "tsconfig.json" }] }),
    );

    const files = parse(skeleton).files as Array<{ p: string }>;

    expect(files.map((entry) => entry.p)).toEqual(["tsconfig.json", "src/loose.ts"]);
  });

  it("drops a file with no content because its line count is unknown", () => {
    const skeleton = buildMapperSkeleton(
      [{ content: undefined, path: "src/ghost.ts" }, file("src/real.ts", 12)],
      makeMetrics(),
      makeEvidence(),
    );

    const files = parse(skeleton).files as Array<{ p: string }>;

    expect(files.map((entry) => entry.p)).toEqual(["src/real.ts"]);
  });

  it("ranks a long plain file above a short one regardless of input order", () => {
    const files = parse(
      buildMapperSkeleton(
        [file("src/short.ts", 6), file("src/long.ts", 400)],
        makeMetrics(),
        makeEvidence(),
      ),
    ).files as Array<{ p: string }>;

    expect(files.map((entry) => entry.p)).toEqual(["src/long.ts", "src/short.ts"]);
  });

  it("caps the line score so files above four hundred lines tie", () => {
    const files = parse(
      buildMapperSkeleton(
        [file("src/medium.ts", 500), file("src/huge.ts", 600)],
        makeMetrics(),
        makeEvidence(),
      ),
    ).files as Array<{ p: string }>;

    expect(files.map((entry) => entry.p)).toEqual(["src/medium.ts", "src/huge.ts"]);
  });

  it("ranks a primary module above a secondary module when both are short", () => {
    const files = parse(
      buildMapperSkeleton(
        [file("src/support/env.ts", 300), file("src/core/engine.ts", 10)],
        makeMetrics(),
        makeEvidence({
          modules: [
            moduleAt("src/support/env.ts", { categories: ["runtime-source", "config"] }),
            moduleAt("src/core/engine.ts"),
          ],
        }),
      ),
    ).files as Array<{ p: string }>;

    expect(files.map((entry) => entry.p)).toEqual(["src/core/engine.ts", "src/support/env.ts"]);
  });

  it("ranks an api file above a much longer plain file", () => {
    const files = parse(
      buildMapperSkeleton(
        [file("src/plain.ts", 400), file("api/routes.ts", 10)],
        makeMetrics(),
        makeEvidence({
          routes: [{ confidence: 0.9, kind: "http", path: "/users", sourcePath: "api/routes.ts" }],
        }),
      ),
    ).files as Array<{ p: string; role: string }>;

    expect(files.map((entry) => entry.p)).toEqual(["api/routes.ts", "src/plain.ts"]);
    expect(files[0]?.role).toBe("api");
  });

  it("ranks a file api by module route count when no api inventory lists it", () => {
    const files = parse(
      buildMapperSkeleton(
        [file("src/plain.ts", 400), file("src/routes.ts", 10)],
        makeMetrics(),
        makeEvidence({
          modules: [moduleAt("src/routes.ts", { categories: ["generated"], routeCount: 2 })],
        }),
      ),
    ).files as Array<{ p: string; role: string }>;

    expect(files.map((entry) => entry.p)).toEqual(["src/routes.ts", "src/plain.ts"]);
    expect(files[0]?.role).toBe("api");
  });

  // breaks when: the entrypoint filter accepts every kind, no kind, or misses library/runtime
  it.each(["library", "runtime"] as const)(
    "gives a %s entrypoint file the primary entrypoint bonus",
    (kind) => {
      const files = parse(
        buildMapperSkeleton(
          [file("src/plain.ts", 10), file("src/entry.ts", 10)],
          makeMetrics(),
          makeEvidence({
            entrypoints: [{ confidence: 0.9, kind, path: "src/entry.ts", reason: kind }],
          }),
        ),
      ).files as Array<{ p: string }>;

      expect(files.map((entry) => entry.p)).toEqual(["src/entry.ts", "src/plain.ts"]);
    },
  );

  it.each(["benchmark", "infra", "test", "tooling"] as const)(
    "does not give a %s entrypoint file the primary entrypoint bonus",
    (kind) => {
      const files = parse(
        buildMapperSkeleton(
          [file("src/plain.ts", 10), file("src/entry.ts", 10)],
          makeMetrics(),
          makeEvidence({
            entrypoints: [{ confidence: 0.9, kind, path: "src/entry.ts", reason: kind }],
          }),
        ),
      ).files as Array<{ p: string }>;

      expect(files.map((entry) => entry.p)).toEqual(["src/plain.ts", "src/entry.ts"]);
    },
  );

  it("keeps files of exactly five lines out of the tree", () => {
    const files = parse(
      buildMapperSkeleton(
        [file("src/five.ts", 5), file("src/six.ts", 6)],
        makeMetrics(),
        makeEvidence(),
      ),
    ).files as Array<{ p: string }>;

    expect(files.map((entry) => entry.p)).toEqual(["src/six.ts"]);
  });
});

describe("buildMapperSkeleton tree selection", () => {
  it("returns an empty tree for an empty repository while keeping the surrounding summary", () => {
    const payload = parse(buildMapperSkeleton([], makeMetrics(), makeEvidence()));

    expect(payload.files).toEqual([]);
    expect(payload.folderSummary).toEqual([]);
    expect(payload.modules).toEqual([]);
    expect(payload.dependencyTopology).toEqual({
      internalEdges: [],
      moduleAdjacency: [],
      omittedInternalEdges: 0,
    });
  });

  // Files are chosen by line count alone; category filtering happens on the module list, not the tree
  it("keeps docs, test, config and generated files in the tree when they are long enough", () => {
    const skeleton = buildMapperSkeleton(
      [
        file("docs/guide.md", 12),
        file("src/user.test.ts", 12),
        file("tsconfig.json", 12),
        file("src/generated/api.ts", 12),
      ],
      makeMetrics(),
      makeEvidence({
        configs: [{ confidence: 0.9, kind: "json", path: "tsconfig.json" }],
        modules: [
          moduleAt("src/user.test.ts", { categories: ["test"] }),
          moduleAt("src/generated/api.ts", { categories: ["generated", "runtime-source"] }),
        ],
      }),
    );

    const files = parse(skeleton).files as Array<{ p: string; role: string }>;
    const roleByPath = new Map(files.map((entry) => [entry.p, entry.role]));

    expect([...roleByPath.keys()].sort()).toEqual([
      "docs/guide.md",
      "src/generated/api.ts",
      "src/user.test.ts",
      "tsconfig.json",
    ]);
    expect(roleByPath.get("tsconfig.json")).toBe("config");
    expect(roleByPath.get("src/user.test.ts")).toBe("test");
    expect(roleByPath.get("docs/guide.md")).toBe("source");
    expect(roleByPath.get("src/generated/api.ts")).toBe("runtime-support");
  });

  it("duplicates a repeated input path instead of collapsing it", () => {
    const skeleton = buildMapperSkeleton(
      Array.from({ length: 4 }, () => file("src/app.ts", 12)),
      makeMetrics(),
      makeEvidence(),
    );

    const payload = parse(skeleton);

    expect((payload.files as Array<{ p: string }>).map((entry) => entry.p)).toEqual([
      "src/app.ts",
      "src/app.ts",
      "src/app.ts",
      "src/app.ts",
    ]);
    expect(payload.folderSummary).toEqual([{ depth: 1, fileCount: 4, path: "src" }]);
  });

  it("counts only folders with more than two files and ignores root files", () => {
    const skeleton = buildMapperSkeleton(
      [
        file("src/a.ts", 12),
        file("src/b.ts", 12),
        file("src/c.ts", 12),
        file("src/d.ts", 12),
        file("lib/a.ts", 12),
        file("lib/b.ts", 12),
        file("lib/c.ts", 12),
        file("docs/a.md", 12),
        file("docs/b.md", 12),
        file("package.json", 12),
      ],
      makeMetrics(),
      makeEvidence(),
    );

    expect(parse(skeleton).folderSummary).toEqual([
      { depth: 1, fileCount: 4, path: "src" },
      { depth: 1, fileCount: 3, path: "lib" },
    ]);
  });

  it("caps the file tree at one thousand files and keeps the highest-scoring prefix", () => {
    const files = Array.from({ length: 1001 }, (_, index) =>
      file(`src/f${String(index).padStart(4, "0")}.ts`, 6),
    );

    const selected = parse(buildMapperSkeleton(files, makeMetrics(), makeEvidence()))
      .files as Array<{ p: string }>;

    expect(selected).toHaveLength(1000);
    expect(selected[0]?.p).toBe("src/f0000.ts");
    expect(selected.at(-1)?.p).toBe("src/f0999.ts");
  });

  it("caps the folder summary at one hundred rows", () => {
    const files = Array.from({ length: 101 }, (_, folder) =>
      Array.from({ length: 3 }, (_, index) => file(`pkg${folder}/f${index}.ts`, 6)),
    ).flat();

    const folders = parse(buildMapperSkeleton(files, makeMetrics(), makeEvidence()))
      .folderSummary as Array<{ fileCount: number; path: string }>;

    expect(folders).toHaveLength(100);
    expect(folders.every((entry) => entry.fileCount === 3)).toBe(true);
  });

  it("keeps repeated root files out of the folder summary", () => {
    const folders = parse(
      buildMapperSkeleton(
        Array.from({ length: 3 }, () => file("README.md", 12)),
        makeMetrics(),
        makeEvidence(),
      ),
    ).folderSummary;

    expect(folders).toEqual([]);
  });

  it("orders folders by file count, not by discovery order", () => {
    const folders = parse(
      buildMapperSkeleton(
        [
          file("lib/a.ts", 12),
          file("lib/b.ts", 12),
          file("lib/c.ts", 12),
          file("src/a.ts", 12),
          file("src/b.ts", 12),
          file("src/c.ts", 12),
          file("src/d.ts", 12),
        ],
        makeMetrics(),
        makeEvidence(),
      ),
    ).folderSummary as Array<{ fileCount: number; path: string }>;

    expect(folders).toEqual([
      { depth: 1, fileCount: 4, path: "src" },
      { depth: 1, fileCount: 3, path: "lib" },
    ]);
  });

  it("ignores the empty segment of an absolute path when grouping folders", () => {
    const folders = parse(
      buildMapperSkeleton(
        [file("/src/a.ts", 12), file("/src/b.ts", 12), file("/src/c.ts", 12)],
        makeMetrics(),
        makeEvidence(),
      ),
    ).folderSummary;

    expect(folders).toEqual([{ depth: 1, fileCount: 3, path: "src" }]);
  });
});

describe("buildMapperSkeleton module ranking", () => {
  // Config is secondary evidence, not non-architecture, so it survives while docs/test/generated do not
  it("excludes docs, test and generated modules but keeps config modules", () => {
    const skeleton = buildMapperSkeleton(
      [file("src/app.ts", 12)],
      makeMetrics(),
      makeEvidence({
        modules: [
          moduleAt("docs/guide", { categories: ["docs", "runtime-source"] }),
          moduleAt("tests/user", { categories: ["test", "runtime-source"] }),
          moduleAt("config/env", { categories: ["config", "runtime-source"] }),
          moduleAt("src/generated", { categories: ["generated", "runtime-source"] }),
        ],
      }),
    );

    const modules = parse(skeleton).modules as Array<{ path: string }>;

    expect(modules.map((module) => module.path)).toEqual(["config/env"]);
  });

  // breaks when: a tie-breaker in the comparator is dropped or reordered
  it("orders modules by api surface, then routes, then exports, then path", () => {
    const skeleton = buildMapperSkeleton(
      [file("src/app.ts", 12)],
      makeMetrics(),
      makeEvidence({
        modules: [
          moduleAt("src/z", { apiSurface: 1, exports: 1, routeCount: 1 }),
          moduleAt("src/a", { apiSurface: 1, exports: 1, routeCount: 1 }),
          moduleAt("src/y", { apiSurface: 1, exports: 5, routeCount: 1 }),
          moduleAt("src/routes", { apiSurface: 1, exports: 0, routeCount: 2 }),
          moduleAt("src/api", { apiSurface: 2, exports: 0, routeCount: 0 }),
        ],
      }),
    );

    const modules = parse(skeleton).modules as Array<{ path: string }>;

    expect(modules.map((module) => module.path)).toEqual([
      "src/api",
      "src/routes",
      "src/y",
      "src/a",
      "src/z",
    ]);
  });

  it("caps the module list at thirty-six after sorting by api surface", () => {
    const modules = Array.from({ length: 37 }, (_, index) =>
      moduleAt(`src/m${String(index).padStart(2, "0")}`, { apiSurface: index }),
    );

    const compacted = parse(
      buildMapperSkeleton([file("src/app.ts", 12)], makeMetrics(), makeEvidence({ modules })),
    ).modules as Array<{ path: string }>;

    expect(compacted).toHaveLength(36);
    expect(compacted[0]?.path).toBe("src/m36");
    expect(compacted.at(-1)?.path).toBe("src/m01");
  });
});

describe("buildMapperSkeleton dependency topology", () => {
  // breaks when: edge relevance, module presence, or the edge filter stops contributing to the score
  it("keeps only resolved internal edges and ranks them by endpoint relevance", () => {
    const skeleton = buildMapperSkeleton(
      [file("src/a/x.ts", 12), file("src/b/y.ts", 12)],
      makeMetrics(),
      makeEvidence({
        dependencyGraph: {
          edges: [
            depEdge("src/a", "src/b"),
            depEdge("src/a/x.ts", "src/b"),
            depEdge("src/a", "docs/readme.md"),
            depEdge("loose.ts", "other.ts"),
            depEdge("src/a", "outside.ts", "external"),
            depEdge("src/a", "src/b", "internal", false),
            depEdge("src/a", undefined),
          ],
          resolvedEdges: 4,
          unresolvedImportSpecifiers: 3,
          unresolvedSamples: [],
        },
        modules: [moduleAt("src/a"), moduleAt("src/b")],
      }),
    );

    const graph = topology(skeleton);

    expect(graph.internalEdges).toEqual([
      { f: "src/a", t: "src/b" },
      { f: "src/a/x.ts", t: "src/b" },
      { f: "src/a", t: "docs/readme.md" },
      { f: "loose.ts", t: "other.ts" },
    ]);
    expect(graph.omittedInternalEdges).toBe(0);
  });

  it("counts resolved internal edges against an explicit unresolved sample window", () => {
    const edges = Array.from({ length: 130 }, (_, index) =>
      depEdge("src/a", `src/out-${index}.ts`),
    );

    const graph = topology(
      buildMapperSkeleton(
        [file("src/a/x.ts", 12)],
        makeMetrics(),
        makeEvidence({
          dependencyGraph: {
            edges,
            resolvedEdges: 130,
            unresolvedImportSpecifiers: 2,
            unresolvedSamples: [
              { fromPath: "src/a/x.ts", specifier: "one" },
              { fromPath: "src/b/y.ts", specifier: "two" },
            ],
          },
          modules: [moduleAt("src/a")],
        }),
      ),
    );

    expect(graph.internalEdges).toHaveLength(120);
    expect(graph.omittedInternalEdges).toBe(10);
    expect(graph.internalEdges[0]).toEqual({ f: "src/a", t: "src/out-0.ts" });
  });

  it("caps each module's neighbors at twelve and deduplicates repeated edges", () => {
    const edges = [
      depEdge("src/a", "src/out-0.ts"),
      depEdge("src/a", "src/out-0.ts"),
      ...Array.from({ length: 13 }, (_, index) => depEdge("src/a", `src/out-${index}.ts`)),
      depEdge("src/b", "src/a"),
    ];

    const graph = topology(
      buildMapperSkeleton(
        [file("src/a/x.ts", 12), file("src/b/y.ts", 12)],
        makeMetrics(),
        makeEvidence({
          dependencyGraph: {
            edges,
            resolvedEdges: edges.length,
            unresolvedImportSpecifiers: 0,
            unresolvedSamples: [],
          },
          modules: [moduleAt("src/a"), moduleAt("src/b")],
        }),
      ),
    );

    const a = graph.moduleAdjacency.find((entry) => entry.p === "src/a");
    const b = graph.moduleAdjacency.find((entry) => entry.p === "src/b");

    expect(a?.out).toHaveLength(12);
    expect(a?.out[0]).toBe("src/out-0.ts");
    expect(new Set(a?.out).size).toBe(12);
    expect(a?.in).toEqual(["src/b"]);
    expect(b?.out).toEqual(["src/a"]);
  });

  it("ranks an edge whose source file is relevant above an irrelevant edge", () => {
    const graph = topology(
      buildMapperSkeleton(
        [file("src/a/x.ts", 12)],
        makeMetrics(),
        makeEvidence({
          dependencyGraph: {
            edges: [depEdge("plain/from.ts", "plain/to.ts"), depEdge("src/a/x.ts", "plain/to.ts")],
            resolvedEdges: 2,
            unresolvedImportSpecifiers: 0,
            unresolvedSamples: [],
          },
          modules: [moduleAt("src/a")],
        }),
      ),
    );

    expect(graph.internalEdges).toEqual([
      { f: "src/a/x.ts", t: "plain/to.ts" },
      { f: "plain/from.ts", t: "plain/to.ts" },
    ]);
  });

  it("ranks a module-sourced edge above an edge from a selected file", () => {
    const graph = topology(
      buildMapperSkeleton(
        [file("src/a/x.ts", 12)],
        makeMetrics(),
        makeEvidence({
          dependencyGraph: {
            edges: [depEdge("src/a/x.ts", "plain/to.ts"), depEdge("src/mod", "plain/to.ts")],
            resolvedEdges: 2,
            unresolvedImportSpecifiers: 0,
            unresolvedSamples: [],
          },
          modules: [moduleAt("src/mod")],
        }),
      ),
    );

    expect(graph.internalEdges).toEqual([
      { f: "src/mod", t: "plain/to.ts" },
      { f: "src/a/x.ts", t: "plain/to.ts" },
    ]);
  });

  it("omits modules with no dependency edges from the adjacency list", () => {
    const graph = topology(
      buildMapperSkeleton(
        [file("src/a/x.ts", 12)],
        makeMetrics(),
        makeEvidence({
          modules: [moduleAt("src/a"), moduleAt("src/b")],
        }),
      ),
    );

    expect(graph.moduleAdjacency).toEqual([]);
  });

  it("keeps a module that only has inbound edges", () => {
    const graph = topology(
      buildMapperSkeleton(
        [file("src/a/x.ts", 12)],
        makeMetrics(),
        makeEvidence({
          dependencyGraph: {
            edges: [depEdge("src/b", "src/a")],
            resolvedEdges: 1,
            unresolvedImportSpecifiers: 0,
            unresolvedSamples: [],
          },
          modules: [moduleAt("src/a"), moduleAt("src/b")],
        }),
      ),
    );

    const a = graph.moduleAdjacency.find((entry) => entry.p === "src/a");
    const b = graph.moduleAdjacency.find((entry) => entry.p === "src/b");

    expect(a).toEqual({ in: ["src/b"], out: [], p: "src/a" });
    expect(b).toEqual({ in: [], out: ["src/a"], p: "src/b" });
  });

  it("emits empty fallbacks when optional metrics are absent", () => {
    const payload = parse(
      buildMapperSkeleton(
        [file("src/app.ts", 12)],
        makeMetrics({ churnHotspots: undefined, tsStaticHints: undefined }),
        makeEvidence(),
      ),
    );

    expect(payload.churnHotspots).toEqual([]);
    expect(payload.tsStaticHints).toEqual([]);
  });
});

describe("buildMapperSkeleton payload compaction", () => {
  it("compacts framework facts to category, confidence and name", () => {
    const payload = parse(
      buildMapperSkeleton(
        [file("src/app.ts", 12)],
        makeMetrics(),
        makeEvidence({
          frameworkFacts: [
            { category: "framework", confidence: 0.9, name: "React", sources: ["src/app.ts"] },
            { category: "runtime", confidence: 0.5, name: "Node", sources: ["src/app.ts"] },
          ],
        }),
      ),
    );

    expect(payload.frameworkFacts).toEqual([
      { category: "framework", confidence: 0.9, name: "React" },
      { category: "runtime", confidence: 0.5, name: "Node" },
    ]);
  });

  it("keeps only the estimated operation count and frameworks from the route inventory", () => {
    const payload = parse(
      buildMapperSkeleton([file("src/app.ts", 12)], makeMetrics(), makeEvidence()),
    );

    expect(payload.routeInventory).toEqual({
      estimatedOperations: 3,
      frameworks: ["express"],
    });
  });

  it("caps unresolved import samples at eight", () => {
    const samples = Array.from({ length: 10 }, (_, index) => ({
      fromPath: "src/x.ts",
      specifier: `pkg-${index}`,
    }));

    const payload = parse(
      buildMapperSkeleton(
        [file("src/app.ts", 12)],
        makeMetrics(),
        makeEvidence({
          dependencyGraph: {
            edges: [],
            resolvedEdges: 0,
            unresolvedImportSpecifiers: 10,
            unresolvedSamples: samples,
          },
        }),
      ),
    );

    expect(payload.graphReliability).toEqual({
      resolvedEdges: 0,
      unresolvedImportSpecifiers: 10,
      unresolvedSamples: samples.slice(0, 8),
    });
  });

  it("caps churn and dependency hotspots at eight each", () => {
    const churnHotspots = Array.from({ length: 10 }, (_, index) => ({
      churnScore: index,
      commitsInWindow: index,
      path: `src/churn-${index}.ts`,
    }));
    const dependencyHotspots = Array.from({ length: 10 }, (_, index) => ({
      exports: index,
      inbound: index,
      outbound: index,
      path: `src/dep-${index}.ts`,
    }));

    const payload = parse(
      buildMapperSkeleton(
        [file("src/app.ts", 12)],
        makeMetrics({ churnHotspots, dependencyHotspots }),
        makeEvidence(),
      ),
    );

    expect(payload.churnHotspots).toHaveLength(8);
    expect(payload.dependencyHotspots).toHaveLength(8);
    expect(payload.churnHotspots).toEqual(churnHotspots.slice(0, 8));
    expect(payload.dependencyHotspots).toEqual(dependencyHotspots.slice(0, 8));
  });

  it("lists the documented report focus sections", () => {
    const payload = parse(
      buildMapperSkeleton([file("src/app.ts", 12)], makeMetrics(), makeEvidence()),
    );

    expect(payload.reportFocus).toEqual([
      "Overview",
      "Architecture",
      "API/Reference",
      "Risks",
      "Onboarding Map",
    ]);
  });

  it("caps the tech stack at twenty-four and static hints at twelve", () => {
    const techStack = Array.from({ length: 30 }, (_, index) => `tech-${index}`);
    const tsStaticHints = Array.from({ length: 15 }, (_, index) => ({
      detail: `hint-${index}`,
      kind: "explicit-any" as const,
      path: `src/hint-${index}.ts`,
    }));

    const payload = parse(
      buildMapperSkeleton(
        [file("src/app.ts", 12)],
        makeMetrics({ techStack, tsStaticHints }),
        makeEvidence(),
      ),
    );

    expect(payload.techStack).toEqual(techStack.slice(0, 24));
    expect(payload.tsStaticHints).toEqual(tsStaticHints.slice(0, 12));
  });
});
