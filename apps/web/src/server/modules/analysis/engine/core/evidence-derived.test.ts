import { describe, expect, it } from "vitest";

import type { EntrypointRef, ModuleRef } from "./discovery.types";
import {
  buildDependencyHotspots,
  buildFileCategoryBreakdown,
  buildHotspotSignals,
  buildMainEntrypointPaths,
  buildOrphanModules,
  dedupeConfigs,
  inferEntrypoints,
} from "./evidence-derived";

function makeModule(path: string, overrides: Partial<ModuleRef> = {}): ModuleRef {
  return {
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
  };
}

function makeHint(overrides: Partial<EntrypointRef>): EntrypointRef {
  return { confidence: 0, kind: "runtime", path: "", reason: "", ...overrides };
}

describe("inferEntrypoints", () => {
  it("detects a top-level runtime entrypoint with zero inbound dependencies", () => {
    const moduleByPath = new Map([
      ["src/app.ts", makeModule("src/app.ts", { apiSurface: 2, exports: 1 })],
    ]);
    const inboundByFile = new Map([["src/app.ts", 0]]);
    const apiSurfaceByFile = new Map([["src/app.ts", 2]]);
    const exportsByFile = new Map([["src/app.ts", 1]]);

    expect(
      inferEntrypoints({ apiSurfaceByFile, exportsByFile, inboundByFile, moduleByPath }),
    ).toEqual([
      {
        confidence: 86,
        kind: "runtime",
        path: "src/app.ts",
        reason: "top-level API surface with no inbound dependencies",
      },
    ]);
  });

  it("flags export-heavy index files as library entrypoints", () => {
    const moduleByPath = new Map([
      ["src/shared/index.ts", makeModule("src/shared/index.ts", { exports: 5 })],
    ]);
    const inboundByFile = new Map([["src/shared/index.ts", 0]]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map([["src/shared/index.ts", 5]]),
        inboundByFile,
        moduleByPath,
      }),
    ).toEqual([
      {
        confidence: 72,
        kind: "library",
        path: "src/shared/index.ts",
        reason: "export-heavy index file with no inbound references suggests public surface",
      },
    ]);
  });

  it("keeps isolated non-runtime files as secondary entrypoint evidence", () => {
    const moduleByPath = new Map([
      ["scripts/build.ts", makeModule("scripts/build.ts", { categories: ["tooling"] })],
      ["benchmarks/bench.ts", makeModule("benchmarks/bench.ts", { categories: ["benchmark"] })],
      ["src/x.test.ts", makeModule("src/x.test.ts", { categories: ["test"] })],
    ]);
    const inboundByFile = new Map([
      ["scripts/build.ts", 0],
      ["benchmarks/bench.ts", 0],
      ["src/x.test.ts", 0],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile,
        moduleByPath,
      }),
    ).toEqual([
      {
        confidence: 58,
        kind: "benchmark",
        path: "benchmarks/bench.ts",
        reason: "isolated non-runtime file kept as secondary entrypoint evidence",
      },
      {
        confidence: 58,
        kind: "tooling",
        path: "scripts/build.ts",
        reason: "isolated non-runtime file kept as secondary entrypoint evidence",
      },
      {
        confidence: 58,
        kind: "test",
        path: "src/x.test.ts",
        reason: "isolated non-runtime file kept as secondary entrypoint evidence",
      },
    ]);
  });

  it("downgrades library or runtime hints outside the primary runtime contour", () => {
    const moduleByPath = new Map([
      [
        "docs/guide.md",
        makeModule("docs/guide.md", {
          categories: ["docs"],
          entrypointHints: [
            makeHint({ confidence: 90, kind: "library", path: "docs/guide.md", reason: "seeded" }),
          ],
        }),
      ],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile: new Map([["docs/guide.md", 0]]),
        moduleByPath,
      }),
    ).toEqual([
      {
        confidence: 90,
        kind: "runtime",
        path: "docs/guide.md",
        reason: "seeded; downgraded because the file sits outside the primary runtime contour",
      },
    ]);
  });

  it("keeps a library hint that already sits inside the primary runtime contour", () => {
    const moduleByPath = new Map([
      [
        "src/index.ts",
        makeModule("src/index.ts", {
          entrypointHints: [
            makeHint({ confidence: 80, kind: "library", path: "src/index.ts", reason: "seeded" }),
          ],
        }),
      ],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile: new Map([["src/index.ts", 0]]),
        moduleByPath,
      }),
    ).toEqual([{ confidence: 80, kind: "library", path: "src/index.ts", reason: "seeded" }]);
  });

  it("downgrades runtime hints outside the primary runtime contour", () => {
    const moduleByPath = new Map([
      [
        "scripts/build.ts",
        makeModule("scripts/build.ts", {
          categories: ["tooling"],
          entrypointHints: [
            makeHint({
              confidence: 70,
              kind: "runtime",
              path: "scripts/build.ts",
              reason: "seeded",
            }),
          ],
        }),
      ],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile: new Map([["scripts/build.ts", 0]]),
        moduleByPath,
      }),
    ).toEqual([
      {
        confidence: 70,
        kind: "tooling",
        path: "scripts/build.ts",
        reason: "seeded; downgraded because the file sits outside the primary runtime contour",
      },
    ]);
  });

  it("does not infer an entrypoint when inbound references exist", () => {
    const moduleByPath = new Map([["src/app.ts", makeModule("src/app.ts", { apiSurface: 2 })]]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map([["src/app.ts", 2]]),
        exportsByFile: new Map(),
        inboundByFile: new Map([["src/app.ts", 2]]),
        moduleByPath,
      }),
    ).toEqual([]);
  });

  it("skips the runtime rule for a barrel primary kind", () => {
    const moduleByPath = new Map([
      ["src/shared/index.ts", makeModule("src/shared/index.ts", { apiSurface: 3 })],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map([["src/shared/index.ts", 3]]),
        exportsByFile: new Map(),
        inboundByFile: new Map([["src/shared/index.ts", 0]]),
        moduleByPath,
      }),
    ).toEqual([]);
  });

  it("requires an API surface or bootstrap hints for the runtime rule", () => {
    const moduleByPath = new Map([["src/foo.ts", makeModule("src/foo.ts")]]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile: new Map([["src/foo.ts", 0]]),
        moduleByPath,
      }),
    ).toEqual([]);
  });

  it("uses bootstrap hints at lower confidence when there is no API surface", () => {
    const moduleByPath = new Map([
      [
        "src/app.ts",
        makeModule("src/app.ts", {
          entrypointHints: [makeHint({ path: "src/app.ts" })],
        }),
      ],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile: new Map([["src/app.ts", 0]]),
        moduleByPath,
      }),
    ).toEqual([
      {
        confidence: 74,
        kind: "runtime",
        path: "src/app.ts",
        reason: "runtime source with bootstrap hints",
      },
    ]);
  });

  it("replaces a deduped entrypoint when the later one has higher confidence", () => {
    const moduleByPath = new Map([
      [
        "scripts/build.ts",
        makeModule("scripts/build.ts", {
          categories: ["tooling"],
          entrypointHints: [
            makeHint({
              confidence: 40,
              kind: "tooling",
              path: "scripts/build.ts",
              reason: "seeded low",
            }),
            makeHint({
              confidence: 60,
              kind: "tooling",
              path: "scripts/build.ts",
              reason: "seeded high",
            }),
          ],
        }),
      ],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile: new Map([["scripts/build.ts", 0]]),
        moduleByPath,
      }),
    ).toEqual([
      { confidence: 60, kind: "tooling", path: "scripts/build.ts", reason: "seeded high" },
    ]);
  });

  it("keeps the first entrypoint when confidences tie", () => {
    const moduleByPath = new Map([
      [
        "scripts/build.ts",
        makeModule("scripts/build.ts", {
          categories: ["tooling"],
          entrypointHints: [
            makeHint({
              confidence: 60,
              kind: "tooling",
              path: "scripts/build.ts",
              reason: "seeded first",
            }),
            makeHint({
              confidence: 60,
              kind: "tooling",
              path: "scripts/build.ts",
              reason: "seeded second",
            }),
          ],
        }),
      ],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile: new Map([["scripts/build.ts", 0]]),
        moduleByPath,
      }),
    ).toEqual([
      { confidence: 60, kind: "tooling", path: "scripts/build.ts", reason: "seeded first" },
    ]);
  });

  it("requires exports for the index-library rule", () => {
    const moduleByPath = new Map([["src/pkg/index.ts", makeModule("src/pkg/index.ts")]]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile: new Map([["src/pkg/index.ts", 0]]),
        moduleByPath,
      }),
    ).toEqual([]);
  });

  it("requires zero inbound references for the index-library rule", () => {
    const moduleByPath = new Map([["src/pkg/index.ts", makeModule("src/pkg/index.ts")]]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map([["src/pkg/index.ts", 3]]),
        inboundByFile: new Map([["src/pkg/index.ts", 2]]),
        moduleByPath,
      }),
    ).toEqual([]);
  });

  it("requires the primary-entrypoint policy for the index-library rule", () => {
    const moduleByPath = new Map([
      ["scripts/index.ts", makeModule("scripts/index.ts", { categories: ["tooling"] })],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map([["scripts/index.ts", 3]]),
        inboundByFile: new Map([["scripts/index.ts", 0]]),
        moduleByPath,
      }),
    ).toEqual([
      {
        confidence: 58,
        kind: "tooling",
        path: "scripts/index.ts",
        reason: "isolated non-runtime file kept as secondary entrypoint evidence",
      },
    ]);
  });

  it("requires the index file to end in a JavaScript or TypeScript extension", () => {
    const moduleByPath = new Map([["src/pkg/index.ts.map", makeModule("src/pkg/index.ts.map")]]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map([["src/pkg/index.ts.map", 5]]),
        inboundByFile: new Map([["src/pkg/index.ts.map", 0]]),
        moduleByPath,
      }),
    ).toEqual([]);
  });

  it("accepts CommonJS index files as library entrypoints", () => {
    const moduleByPath = new Map([["src/pkg/index.cjs", makeModule("src/pkg/index.cjs")]]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map([["src/pkg/index.cjs", 4]]),
        inboundByFile: new Map([["src/pkg/index.cjs", 0]]),
        moduleByPath,
      }),
    ).toEqual([
      {
        confidence: 72,
        kind: "library",
        path: "src/pkg/index.cjs",
        reason: "export-heavy index file with no inbound references suggests public surface",
      },
    ]);
  });

  it("keeps isolated infra files as secondary entrypoint evidence", () => {
    const moduleByPath = new Map([
      ["infra/main.tf", makeModule("infra/main.tf", { categories: ["infra"] })],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile: new Map([["infra/main.tf", 0]]),
        moduleByPath,
      }),
    ).toEqual([
      {
        confidence: 58,
        kind: "infra",
        path: "infra/main.tf",
        reason: "isolated non-runtime file kept as secondary entrypoint evidence",
      },
    ]);
  });

  it("does not flag non-runtime files with inbound references", () => {
    const moduleByPath = new Map([
      ["scripts/build.ts", makeModule("scripts/build.ts", { categories: ["tooling"] })],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile: new Map([["scripts/build.ts", 2]]),
        moduleByPath,
      }),
    ).toEqual([]);
  });

  it("deduplicates entrypoints by kind and path, keeping the highest confidence", () => {
    const moduleByPath = new Map([
      [
        "scripts/build.ts",
        makeModule("scripts/build.ts", {
          categories: ["tooling"],
          entrypointHints: [
            makeHint({
              confidence: 60,
              kind: "tooling",
              path: "scripts/build.ts",
              reason: "seeded low",
            }),
            makeHint({
              confidence: 40,
              kind: "tooling",
              path: "scripts/build.ts",
              reason: "seeded lower",
            }),
          ],
        }),
      ],
      [
        "scripts/deploy.ts",
        makeModule("scripts/deploy.ts", {
          categories: ["tooling"],
          entrypointHints: [
            makeHint({
              confidence: 90,
              kind: "tooling",
              path: "scripts/deploy.ts",
              reason: "seeded high",
            }),
          ],
        }),
      ],
    ]);
    const inboundByFile = new Map([
      ["scripts/build.ts", 0],
      ["scripts/deploy.ts", 0],
    ]);

    expect(
      inferEntrypoints({
        apiSurfaceByFile: new Map(),
        exportsByFile: new Map(),
        inboundByFile,
        moduleByPath,
      }),
    ).toEqual([
      { confidence: 90, kind: "tooling", path: "scripts/deploy.ts", reason: "seeded high" },
      { confidence: 60, kind: "tooling", path: "scripts/build.ts", reason: "seeded low" },
    ]);
  });
});

describe("buildMainEntrypointPaths", () => {
  it("keeps only runtime and library entrypoints that pass the primary policy", () => {
    const entrypoints: EntrypointRef[] = [
      { confidence: 86, kind: "runtime", path: "src/app.ts", reason: "runtime" },
      { confidence: 72, kind: "library", path: "src/index.ts", reason: "library" },
      { confidence: 58, kind: "test", path: "src/test.ts", reason: "test" },
    ];

    expect(buildMainEntrypointPaths(entrypoints)).toEqual(new Set(["src/app.ts", "src/index.ts"]));
  });

  it("drops runtime and library kinds whose paths fail the primary policy", () => {
    const entrypoints: EntrypointRef[] = [
      { confidence: 86, kind: "runtime", path: "scripts/build.ts", reason: "runtime" },
      { confidence: 72, kind: "library", path: "docs/guide.md", reason: "library" },
    ];

    expect(buildMainEntrypointPaths(entrypoints)).toEqual(new Set());
  });
});

describe("buildOrphanModules", () => {
  it("lists architecture-relevant modules with zero inbound references", () => {
    const modules = [
      makeModule("src/legacy/old.ts"),
      makeModule("docs/guide.md", { categories: ["docs"] }),
      makeModule("src/main.ts"),
      makeModule("src/util.ts"),
    ];
    const inboundByFile = new Map([
      ["src/legacy/old.ts", 0],
      ["docs/guide.md", 0],
      ["src/main.ts", 0],
      ["src/util.ts", 2],
    ]);
    const mainEntrypointPaths = new Set(["src/main.ts"]);

    expect(buildOrphanModules(modules, inboundByFile, mainEntrypointPaths)).toEqual([
      "src/legacy/old.ts",
    ]);
  });
});

describe("buildDependencyHotspots", () => {
  it("ranks modules by inbound, outbound, and exports with architecture weights", () => {
    const modules = [makeModule("src/a.ts"), makeModule("src/b.ts")];
    const exportsByFile = new Map([
      ["src/a.ts", 0],
      ["src/b.ts", 2],
    ]);
    const inboundByFile = new Map([
      ["src/a.ts", 2],
      ["src/b.ts", 0],
    ]);
    const graph = new Map([
      ["src/a.ts", new Set(["src/b.ts"])],
      ["src/b.ts", new Set(["src/a.ts", "src/c.ts", "src/d.ts", "src/e.ts"])],
    ]);

    const result = buildDependencyHotspots(modules, exportsByFile, inboundByFile, graph);

    expect(result).toEqual([
      { exports: 0, inbound: 2, outbound: 1, path: "src/a.ts" },
      { exports: 2, inbound: 0, outbound: 4, path: "src/b.ts" },
    ]);
  });

  it("skips modules that are not architecture relevant", () => {
    const modules = [makeModule("src/a.ts"), makeModule("docs/guide.md", { categories: ["docs"] })];

    expect(
      buildDependencyHotspots(
        modules,
        new Map([["docs/guide.md", 9]]),
        new Map([["docs/guide.md", 9]]),
        new Map([["docs/guide.md", new Set(["src/a.ts"])]]),
      ),
    ).toEqual([{ exports: 0, inbound: 0, outbound: 0, path: "src/a.ts" }]);
  });

  it("treats modules missing from the graph as zero outbound", () => {
    const modules = [makeModule("src/solo.ts")];

    expect(buildDependencyHotspots(modules, new Map(), new Map(), new Map())).toEqual([
      { exports: 0, inbound: 0, outbound: 0, path: "src/solo.ts" },
    ]);
  });

  it("ranks by weighted inbound, outbound, and exports", () => {
    const modules = [
      makeModule("src/exports.ts"),
      makeModule("src/outbound.ts"),
      makeModule("src/inbound.ts"),
    ];

    expect(
      buildDependencyHotspots(
        modules,
        new Map([["src/exports.ts", 6]]),
        new Map([["src/inbound.ts", 3]]),
        new Map([["src/outbound.ts", new Set(["a", "b", "c", "d", "e", "f", "g", "h"])]]),
      ).map((item) => item.path),
    ).toEqual(["src/inbound.ts", "src/outbound.ts", "src/exports.ts"]);
  });

  it("counts exports as positive weight", () => {
    const modules = [makeModule("src/exports.ts"), makeModule("src/outbound.ts")];

    expect(
      buildDependencyHotspots(
        modules,
        new Map([["src/exports.ts", 6]]),
        new Map(),
        new Map([["src/outbound.ts", new Set(["a"])]]),
      ).map((item) => item.path),
    ).toEqual(["src/exports.ts", "src/outbound.ts"]);
  });

  it("counts right-hand exports as positive weight", () => {
    const modules = [makeModule("src/inbound.ts"), makeModule("src/exports.ts")];

    expect(
      buildDependencyHotspots(
        modules,
        new Map([["src/exports.ts", 6]]),
        new Map([["src/inbound.ts", 1]]),
        new Map(),
      ).map((item) => item.path),
    ).toEqual(["src/exports.ts", "src/inbound.ts"]);
  });
});

describe("buildHotspotSignals", () => {
  it("computes risk scores with weighted complexity, inbound, outbound, and API surface", () => {
    const modules = [
      makeModule("src/hot.ts", { apiSurface: 3, exports: 2 }),
      makeModule("src/calm.ts", { apiSurface: 0, exports: 0 }),
    ];
    const complexityByFile = new Map([
      ["src/hot.ts", 10],
      ["src/calm.ts", 1],
    ]);
    const inboundByFile = new Map([
      ["src/hot.ts", 1],
      ["src/calm.ts", 0],
    ]);
    const graph = new Map([
      ["src/hot.ts", new Set(["src/calm.ts", "src/other.ts"])],
      ["src/calm.ts", new Set<string>()],
    ]);

    const result = buildHotspotSignals(modules, complexityByFile, inboundByFile, graph);

    expect(result[0]).toEqual({
      categories: ["runtime-source"],
      churnScore: 0,
      complexity: 10,
      confidence: 88,
      inbound: 1,
      outbound: 2,
      path: "src/hot.ts",
      score: 48,
      source: "risk-model",
    });
    expect(result[1]?.path).toBe("src/calm.ts");
  });

  it("ranks by score while skipping excluded modules and absent graph entries", () => {
    const modules = [
      makeModule("src/calm.ts"),
      makeModule("docs/guide.md", { categories: ["docs"] }),
      makeModule("src/hot.ts", { apiSurface: 3, exports: 2 }),
    ];
    const complexityByFile = new Map([
      ["src/calm.ts", 1],
      ["src/hot.ts", 10],
    ]);
    const inboundByFile = new Map([
      ["src/calm.ts", 0],
      ["src/hot.ts", 1],
    ]);
    const graph = new Map([["src/hot.ts", new Set(["src/calm.ts", "src/other.ts"])]]);

    const result = buildHotspotSignals(modules, complexityByFile, inboundByFile, graph);

    expect(result.map((item) => item.path)).toEqual(["src/hot.ts", "src/calm.ts"]);
  });
});

describe("buildFileCategoryBreakdown", () => {
  it("counts categories and sorts by count descending then category ascending", () => {
    const modules = [
      makeModule("src/a.ts"),
      makeModule("src/b.ts", { categories: ["config", "runtime-source"] }),
      makeModule("src/c.test.ts", { categories: ["test"] }),
    ];

    expect(buildFileCategoryBreakdown(modules)).toEqual([
      { category: "runtime-source", count: 2 },
      { category: "config", count: 1 },
      { category: "test", count: 1 },
    ]);
  });

  it("orders ties by category regardless of first-seen order", () => {
    const modules = [
      makeModule("src/a.ts", { categories: ["test"] }),
      makeModule("src/b.ts", { categories: ["runtime-source"] }),
      makeModule("src/c.ts", { categories: ["runtime-source", "config"] }),
    ];

    expect(buildFileCategoryBreakdown(modules)).toEqual([
      { category: "runtime-source", count: 2 },
      { category: "config", count: 1 },
      { category: "test", count: 1 },
    ]);
  });
});

describe("dedupeConfigs", () => {
  it("deduplicates by path and kind, then sorts by path", () => {
    const configs = [
      { confidence: 90, kind: "tsconfig", path: "tsconfig.json" },
      { confidence: 80, kind: "tsconfig", path: "tsconfig.json" },
      { confidence: 90, kind: "other", path: "tsconfig.json" },
    ];

    expect(dedupeConfigs(configs)).toEqual([
      { confidence: 90, kind: "tsconfig", path: "tsconfig.json" },
      { confidence: 90, kind: "other", path: "tsconfig.json" },
    ]);
  });

  it("sorts deduplicated configs by path", () => {
    const configs = [
      { confidence: 90, kind: "eslint", path: "z.json" },
      { confidence: 80, kind: "tsconfig", path: "a.json" },
    ];

    expect(dedupeConfigs(configs)).toEqual([
      { confidence: 80, kind: "tsconfig", path: "a.json" },
      { confidence: 90, kind: "eslint", path: "z.json" },
    ]);
  });
});
