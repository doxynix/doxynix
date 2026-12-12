import { describe, expect, it } from "vitest";

import type { RouteRef } from "./discovery.types";
import {
  buildEvidenceLookups,
  buildRouteInventory,
  createDependencyTracking,
  createEvidenceAssembly,
  resolveImportEdges,
} from "./evidence-support";

function makeRoute(overrides: Partial<RouteRef>): RouteRef {
  return { confidence: 80, kind: "http", path: "", sourcePath: "", ...overrides };
}

describe("buildRouteInventory", () => {
  it("counts rpc procedures and http routes with explicit methods", () => {
    const routes: RouteRef[] = [
      makeRoute({ kind: "rpc", path: "/x", sourcePath: "src/api/trpc.ts" }),
      makeRoute({ kind: "http", method: "POST", path: "/items", sourcePath: "src/api/items.ts" }),
      makeRoute({ kind: "http", path: "/weird", sourcePath: "src/api/weird.ts" }),
    ];

    const inventory = buildRouteInventory({
      frameworkFacts: [{ category: "framework", confidence: 72, name: "hono", sources: ["pkg"] }],
      routes,
    });

    expect(inventory).toEqual({
      estimatedOperations: 2,
      frameworks: ["hono"],
      httpRoutes: [{ method: "POST", path: "/items", sourcePath: "src/api/items.ts" }],
      rpcProcedures: 1,
      source: "extracted",
      sourceFiles: ["src/api/items.ts", "src/api/trpc.ts", "src/api/weird.ts"],
    });
  });
});

describe("buildRouteInventory filtering", () => {
  // breaks when: the primary-surface filter is dropped and a test file's route is counted as an endpoint.
  it("ignores routes outside the primary API surface", () => {
    const inventory = buildRouteInventory({
      frameworkFacts: [],
      routes: [
        makeRoute({ kind: "http", method: "GET", path: "/items", sourcePath: "src/api/items.ts" }),
        makeRoute({
          kind: "http",
          method: "GET",
          path: "/debug",
          sourcePath: "src/api/items.test.ts",
        }),
      ],
    });

    expect(inventory.httpRoutes).toEqual([
      { method: "GET", path: "/items", sourcePath: "src/api/items.ts" },
    ]);
    expect(inventory.estimatedOperations).toBe(1);
    expect(inventory.sourceFiles).toEqual(["src/api/items.ts"]);
  });

  // breaks when: the `kind === "http"` guard is removed and an rpc route with a method is listed as http.
  it("does not count an rpc route as an http route", () => {
    const inventory = buildRouteInventory({
      frameworkFacts: [],
      routes: [
        makeRoute({ kind: "rpc", method: "GET", path: "/x", sourcePath: "src/api/trpc.ts" }),
      ],
    });

    expect(inventory.httpRoutes).toEqual([]);
    expect(inventory.rpcProcedures).toBe(1);
    expect(inventory.estimatedOperations).toBe(1);
  });
});

describe("buildEvidenceLookups", () => {
  it("normalizes paths and builds file set, complexity map, and base name buckets", () => {
    const lookups = buildEvidenceLookups(
      [
        { content: "", path: "src/../src/a.ts" },
        { content: "", path: "src/b.ts" },
        { content: "", path: "lib/C.ts" },
      ],
      [{ path: "src/../src/a.ts", score: 5 }],
    );

    expect(Array.from(lookups.fileSet).sort()).toEqual(["lib/C.ts", "src/a.ts", "src/b.ts"]);
    expect(lookups.complexityByFile.get("src/a.ts")).toBe(5);
    expect(lookups.filesByBaseName.get("a.ts")).toEqual(["src/a.ts"]);
    expect(lookups.filesByBaseName.get("c.ts")).toEqual(["lib/C.ts"]);
  });
});

describe("buildEvidenceLookups bucketing", () => {
  // breaks when: a second file with the same base name replaces the first, dropping a lookup target.
  it("keeps every file that shares a base name", () => {
    const lookups = buildEvidenceLookups(
      [
        { content: "", path: "src/a/index.ts" },
        { content: "", path: "src/b/index.ts" },
      ],
      [],
    );

    expect(lookups.filesByBaseName.get("index.ts")).toEqual(["src/a/index.ts", "src/b/index.ts"]);
  });

  // breaks when: a path with no base name is bucketed under "" and every such file collides.
  it("skips a file that has no base name instead of bucketing it under an empty key", () => {
    const lookups = buildEvidenceLookups([{ content: "", path: "/" }], []);

    expect(lookups.filesByBaseName.has("")).toBe(false);
    expect(lookups.filesByBaseName.size).toBe(0);
  });
});

describe("createEvidenceAssembly", () => {
  it("returns fresh empty assembly structures", () => {
    const assembly = createEvidenceAssembly();

    expect(assembly.apiSurfaceByFile.size).toBe(0);
    expect(assembly.configs).toEqual([]);
    expect(assembly.exportsByFile.size).toBe(0);
    expect(assembly.modules).toEqual([]);
    expect(assembly.routes).toEqual([]);
    expect(assembly.symbols).toEqual([]);
    expect(assembly.dependencyTracking).toEqual({
      edges: [],
      graph: new Map(),
      inboundByFile: new Map(),
      resolvedEdges: 0,
      unresolvedImportSpecifiers: 0,
      unresolvedSamples: [],
    });
  });
});

describe("resolveImportEdges", () => {
  it("resolves relative imports and records inbound edges", () => {
    const files = [
      { content: "", path: "src/app.ts" },
      { content: "", path: "src/util.ts" },
    ];
    const lookups = buildEvidenceLookups(files, []);
    const tracking = createEvidenceAssembly().dependencyTracking;

    const resolved = resolveImportEdges("src/app.ts", ["./util"], lookups, tracking);

    expect(resolved).toEqual(["src/util.ts"]);
    expect(tracking.resolvedEdges).toBe(1);
    expect(tracking.edges).toEqual([
      {
        fromPath: "src/app.ts",
        kind: "internal",
        resolved: true,
        specifier: "./util",
        toPath: "src/util.ts",
      },
    ]);
    expect(tracking.inboundByFile.get("src/util.ts")).toBe(1);
    expect(tracking.graph.get("src/app.ts")).toEqual(new Set(["src/util.ts"]));
  });

  it("skips imports that resolve back to the source file itself", () => {
    const files = [{ content: "", path: "src/app.ts" }];
    const lookups = buildEvidenceLookups(files, []);
    const tracking = createEvidenceAssembly().dependencyTracking;

    const resolved = resolveImportEdges("src/app.ts", ["./app"], lookups, tracking);

    expect(resolved).toEqual([]);
    expect(tracking.edges).toEqual([]);
    expect(tracking.resolvedEdges).toBe(0);
  });

  it("resolves module imports through base name buckets", () => {
    const files = [
      { content: "", path: "src/app.ts" },
      { content: "", path: "src/shared/util.ts" },
    ];
    const lookups = buildEvidenceLookups(files, []);
    const tracking = createEvidenceAssembly().dependencyTracking;

    const resolved = resolveImportEdges("src/app.ts", ["shared/util"], lookups, tracking);

    expect(resolved).toEqual(["src/shared/util.ts"]);
    expect(tracking.edges[0]).toMatchObject({
      kind: "internal",
      resolved: true,
      specifier: "shared/util",
      toPath: "src/shared/util.ts",
    });
  });

  it("classifies unresolved imports as internal or external without counting external", () => {
    const files = [{ content: "", path: "src/app.ts" }];
    const lookups = buildEvidenceLookups(files, []);
    const tracking = createEvidenceAssembly().dependencyTracking;

    resolveImportEdges("src/app.ts", ["@/ghost", "react"], lookups, tracking);

    expect(tracking.unresolvedImportSpecifiers).toBe(1);
    expect(tracking.unresolvedSamples).toEqual([{ fromPath: "src/app.ts", specifier: "@/ghost" }]);
    expect(tracking.edges).toEqual([
      { fromPath: "src/app.ts", kind: "internal", resolved: false, specifier: "@/ghost" },
      { fromPath: "src/app.ts", kind: "external", resolved: false, specifier: "react" },
    ]);
  });

  it("caps unresolved samples at the schema limit", () => {
    const files = [{ content: "", path: "src/app.ts" }];
    const lookups = buildEvidenceLookups(files, []);
    const tracking = createEvidenceAssembly().dependencyTracking;

    const imports = Array.from({ length: 101 }, (_, index) => `@/ghost${index}`);
    resolveImportEdges("src/app.ts", imports, lookups, tracking);

    expect(tracking.unresolvedImportSpecifiers).toBe(101);
    expect(tracking.unresolvedSamples).toHaveLength(100);
  });
});

it("resolves the relative import and leaves the legacy literal unresolved", () => {
  const tracking = createDependencyTracking();
  resolveImportEdges(
    "src/a.ts",
    ["legacy-only", "./b"],
    {
      aliasRules: [],
      fileSet: new Set(["src/a.ts", "src/b.ts"]),
      filesByBaseName: new Map([["b.ts", ["src/b.ts"]]]),
    },
    tracking,
  );

  expect(tracking.edges.find((edge) => edge.specifier === "./b")).toMatchObject({
    resolved: true,
    toPath: "src/b.ts",
  });
  expect(tracking.edges.find((edge) => edge.specifier === "legacy-only")).toMatchObject({
    resolved: false,
  });
  expect(tracking.resolvedEdges).toBe(1);
});

it("deduplicates route inventory by method and path", () => {
  const inventory = buildRouteInventory({
    frameworkFacts: [],
    routes: [
      { confidence: 70, kind: "http", method: "GET", path: "/x", sourcePath: "src/a.ts" },
      { confidence: 70, kind: "http", method: "GET", path: "/x", sourcePath: "src/a.ts" },
      { confidence: 70, kind: "http", method: "POST", path: "/x", sourcePath: "src/a.ts" },
    ],
  });

  expect(inventory.httpRoutes).toEqual([
    { method: "GET", path: "/x", sourcePath: "src/a.ts" },
    { method: "POST", path: "/x", sourcePath: "src/a.ts" },
  ]);
  expect(inventory.estimatedOperations).toBe(2);
});
