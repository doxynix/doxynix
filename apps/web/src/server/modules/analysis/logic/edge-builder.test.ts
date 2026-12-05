import { describe, expect, it } from "vitest";

import type { AIResult } from "../engine/core/analysis-result.schemas";
import type { RepoMetrics } from "../engine/core/metrics.types";
import { buildDrilldownEdges, createStructuralContextEdges } from "./edge-builder";
import type { StructureContext, StructureGroupEntry } from "./structure-shared";

const emptyGroupEntry = (semanticCounts: Record<string, number> = {}): StructureGroupEntry => ({
  apiPaths: [],
  changeCoupling: [],
  churnHotspots: [],
  configPaths: [],
  dependencyHotspots: [],
  entrypointDetails: [],
  factTitles: [],
  frameworkNames: [],
  graphNeighborPaths: [],
  graphUnresolvedSamples: [],
  hotspotSignals: [],
  orphanPaths: [],
  paths: [],
  publicSurfacePaths: [],
  riskTitles: [],
  semanticCounts: {
    api: 0,
    backend: 0,
    config: 0,
    core: 0,
    data: 0,
    frontend: 0,
    infrastructure: 0,
    ml: 0,
    mobile: 0,
    shared: 0,
    unknown: 0,
    ...semanticCounts,
  },
});

const makeMetrics = (overrides: Partial<RepoMetrics> = {}): RepoMetrics =>
  ({
    configInventory: [],
    dependencyHotspots: [],
    entrypoints: [],
    hotspotFiles: [],
    ...overrides,
  }) as unknown as RepoMetrics;

type DocInputOverrides = {
  cycles?: string[][];
  onboarding?: Partial<{
    apiPaths: string[];
    configPaths: string[];
    firstLookPaths: string[];
    newcomerSteps: string[];
    riskPaths: string[];
  }>;
  primaryModules?: string[];
  publicSurfacePaths?: string[];
};

const makeDocInput = (overrides: DocInputOverrides = {}) =>
  ({
    api: { publicSurfacePaths: overrides.publicSurfacePaths ?? [] },
    architecture: { dependencyCycles: overrides.cycles ?? [] },
    sections: {
      onboarding: {
        body: {
          apiPaths: [],
          configPaths: [],
          firstLookPaths: [],
          newcomerSteps: [],
          riskPaths: [],
          ...overrides.onboarding,
        },
      },
      overview: { body: { primaryModules: overrides.primaryModules ?? [] } },
    },
  }) as unknown as NonNullable<RepoMetrics["documentationInput"]>;

describe("createStructuralContextEdges", () => {
  it("empty inputs yield an empty edge list", () => {
    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap: new Map(),
      metrics: makeMetrics(),
    });

    expect(result).toEqual([]);
  });

  it("builds topological edges between semantic groups", () => {
    const groupMap = new Map<string, StructureGroupEntry>([
      ["src", emptyGroupEntry({ backend: 1 })],
      ["api", emptyGroupEntry({ api: 1 })],
      ["web", emptyGroupEntry({ frontend: 1 })],
      ["packages", emptyGroupEntry({ shared: 1 })],
    ]);

    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap,
      metrics: makeMetrics({ entrypoints: ["src/app.ts"] }),
    });

    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ relation: "api", source: "api", target: "src", weight: 4 }),
        expect.objectContaining({
          relation: "entrypoint",
          source: "src/app.ts",
          target: "api",
          weight: 4,
        }),
        expect.objectContaining({
          relation: "entrypoint",
          source: "src/app.ts",
          target: "src",
          weight: 3,
        }),
        expect.objectContaining({ relation: "focus", source: "web", target: "api", weight: 3 }),
        expect.objectContaining({
          relation: "focus",
          source: "web",
          target: "packages",
          weight: 2,
        }),
      ]),
    );
  });

  it("sorts edges by descending weight", () => {
    const groupMap = new Map<string, StructureGroupEntry>([
      ["src", emptyGroupEntry({ backend: 1 })],
      ["api", emptyGroupEntry({ api: 1 })],
    ]);

    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap,
      metrics: makeMetrics({ entrypoints: ["src/app.ts"] }),
    });

    const weights = result.map((edge) => edge.weight);
    expect(weights).toEqual([...weights].sort((a, b) => b - a));
  });

  it("graphPreviewEdges: api relation from apiPaths, skips same-group and sensitive paths", () => {
    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(["src/app/a.ts"]),
      groupMap: new Map(),
      metrics: makeMetrics({
        graphPreviewEdges: [
          { fromPath: "src/app/a.ts", toPath: "api/routes.ts", weight: 2 },
          { fromPath: "src/app/lib/a.ts", toPath: "src/app/lib/b.ts", weight: 9 },
          { fromPath: ".env", toPath: "api/routes.ts", weight: 5 },
        ],
      }),
    });

    expect(result).toEqual([
      expect.objectContaining({
        id: "src/app/a.ts-api-api",
        relation: "api",
        source: "src/app/a.ts",
        target: "api",
        weight: 2,
      }),
    ]);
  });

  it("caps the result to 24 edges and keeps the ordering", () => {
    const graphPreviewEdges = Array.from({ length: 30 }, (_, i) => ({
      fromPath: `g${i}/a.ts`,
      toPath: `g${i + 10}/a.ts`,
      weight: 30 - i,
    }));

    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap: new Map(),
      metrics: makeMetrics({ graphPreviewEdges }),
    });

    expect(result).toHaveLength(24);
    expect(result[0]?.weight).toBe(30);
    const weights = result.map((edge) => edge.weight);
    expect(weights).toEqual([...weights].sort((a, b) => b - a));
  });

  it("adds cycle edges from dependencyCycles and entrypoint edges to primaryModules", () => {
    const metrics = makeMetrics({
      documentationInput: {
        api: { publicSurfacePaths: [] },
        architecture: { dependencyCycles: [["api/routes.ts", "src/app.ts"]] },
        sections: {
          onboarding: {
            body: {
              apiPaths: [],
              configPaths: [],
              firstLookPaths: [],
              newcomerSteps: [],
              riskPaths: [],
            },
          },
          overview: { body: { primaryModules: ["src/app.ts"] } },
        },
      } as unknown as RepoMetrics["documentationInput"],
      entrypoints: ["api/routes.ts"],
    });

    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap: new Map(),
      metrics,
    });

    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          relation: "cycle",
          source: "api",
          target: "src/app.ts",
          weight: 3,
        }),
        expect.objectContaining({
          relation: "cycle",
          source: "src/app.ts",
          target: "api",
          weight: 3,
        }),
        expect.objectContaining({
          relation: "entrypoint",
          source: "api",
          target: "src/app.ts",
          weight: 3,
        }),
      ]),
    );
  });

  it("accounts for evidence from findings (risk) and repository_facts (focus)", () => {
    const aiResult = {
      findings: [{ evidence: [{ path: "hot/a.ts" }, { path: "deploy/util.ts" }], title: "F1" }],
      repository_facts: [
        { evidence: [{ path: "hot/a.ts" }, { path: "deploy/util.ts" }], title: "R1" },
      ],
    } as unknown as AIResult;
    const groupMap = new Map<string, StructureGroupEntry>([
      ["hot", emptyGroupEntry()],
      ["deploy", emptyGroupEntry()],
    ]);

    const result = createStructuralContextEdges({
      aiResult,
      apiPaths: new Set(),
      groupMap,
      metrics: makeMetrics({ hotspotFiles: ["hot/a.ts"] }),
    });

    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ relation: "risk", source: "hot", target: "deploy", weight: 2 }),
        expect.objectContaining({ relation: "risk", source: "deploy", target: "hot", weight: 2 }),
        expect.objectContaining({ relation: "focus", source: "hot", target: "deploy", weight: 1 }),
        expect.objectContaining({ relation: "focus", source: "deploy", target: "hot", weight: 1 }),
      ]),
    );
  });

  it("skips a self-edge when a group is both an entrypoint and an api group", () => {
    const groupMap = new Map<string, StructureGroupEntry>([["api", emptyGroupEntry({ api: 1 })]]);

    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap,
      metrics: makeMetrics({ entrypoints: ["api/routes.ts"] }),
    });

    expect(result).toEqual([]);
  });

  it("accumulates the weight of a duplicate preview edge", () => {
    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(["src/app/a.ts"]),
      groupMap: new Map(),
      metrics: makeMetrics({
        graphPreviewEdges: [
          { fromPath: "src/app/a.ts", toPath: "api/routes.ts", weight: 2 },
          { fromPath: "src/app/a.ts", toPath: "api/routes.ts", weight: 3 },
        ],
      }),
    });

    expect(result).toEqual([
      expect.objectContaining({
        relation: "api",
        source: "src/app/a.ts",
        target: "api",
        weight: 5,
      }),
    ]);
  });

  it("skips a self-referencing preview edge and an ignored target", () => {
    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap: new Map(),
      metrics: makeMetrics({
        graphPreviewEdges: [
          { fromPath: "src/app/a.ts", toPath: "src/app/a.ts", weight: 1 },
          { fromPath: "dist/a.ts", toPath: "src/app/a.ts", weight: 1 },
          { fromPath: "src/app/b.ts", toPath: "lib/x.ts", weight: 1 },
        ],
      }),
    });

    expect(result).toEqual([
      expect.objectContaining({
        relation: "focus",
        source: "src/app/b.ts",
        target: "lib/x.ts",
      }),
    ]);
  });

  it("classifies a preview edge that touches a config file as config", () => {
    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap: new Map(),
      metrics: makeMetrics({
        graphPreviewEdges: [{ fromPath: "package.json", toPath: "src/app/a.ts", weight: 1 }],
      }),
    });

    expect(result).toEqual([
      expect.objectContaining({
        relation: "config",
        source: "package.json",
        target: "src/app/a.ts",
      }),
    ]);
  });

  it("drops a preview edge whose two files land in the same group", () => {
    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap: new Map(),
      metrics: makeMetrics({
        graphPreviewEdges: [{ fromPath: "src/foo/a/x.ts", toPath: "src/foo/a/y.ts", weight: 5 }],
      }),
    });

    expect(result).toEqual([]);
  });

  it("links every semantic kind to the kinds it depends on", () => {
    const groupMap = new Map<string, StructureGroupEntry>([
      ["src", emptyGroupEntry({ backend: 1 })],
      ["api", emptyGroupEntry({ api: 1 })],
      ["web", emptyGroupEntry({ frontend: 1 })],
      ["packages", emptyGroupEntry({ shared: 1 })],
      ["core", emptyGroupEntry({ core: 1 })],
      ["data", emptyGroupEntry({ data: 1 })],
      ["config", emptyGroupEntry({ config: 1 })],
      ["infra", emptyGroupEntry({ infrastructure: 1 })],
    ]);

    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap,
      metrics: makeMetrics({ entrypoints: ["src/app.ts"] }),
    });

    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          relation: "entrypoint",
          source: "src/app.ts",
          target: "web",
          weight: 2,
        }),
        expect.objectContaining({ relation: "api", source: "api", target: "data", weight: 2 }),
        expect.objectContaining({ relation: "focus", source: "src", target: "core", weight: 3 }),
        expect.objectContaining({ relation: "focus", source: "src", target: "data", weight: 3 }),
        expect.objectContaining({
          relation: "focus",
          source: "src",
          target: "packages",
          weight: 2,
        }),
        expect.objectContaining({ relation: "focus", source: "core", target: "data", weight: 2 }),
        expect.objectContaining({ relation: "config", source: "infra", target: "src", weight: 2 }),
        expect.objectContaining({ relation: "config", source: "infra", target: "data", weight: 2 }),
        expect.objectContaining({ relation: "config", source: "config", target: "src", weight: 2 }),
        expect.objectContaining({ relation: "config", source: "config", target: "api", weight: 1 }),
      ]),
    );
  });

  it("labels route, surface, hotspot and inventory group sets with their relation", () => {
    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap: new Map(),
      metrics: makeMetrics({
        configInventory: ["src/g.ts", "src/h.ts"],
        documentationInput: makeDocInput({ publicSurfacePaths: ["src/c.ts", "src/d.ts"] }),
        hotspotFiles: ["src/e.ts", "src/f.ts"],
        routeInventory: {
          estimatedOperations: 0,
          frameworks: [],
          httpRoutes: [],
          rpcProcedures: 0,
          source: "extracted",
          sourceFiles: ["src/a.ts", "src/b.ts"],
        },
      }),
    });

    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ relation: "api", source: "src/a.ts", target: "src/b.ts" }),
        expect.objectContaining({ relation: "api", source: "src/c.ts", target: "src/d.ts" }),
        expect.objectContaining({ relation: "risk", source: "src/e.ts", target: "src/f.ts" }),
        expect.objectContaining({ relation: "config", source: "src/g.ts", target: "src/h.ts" }),
      ]),
    );
  });

  it("links onboarding first-look paths as focus edges", () => {
    const result = createStructuralContextEdges({
      aiResult: {} as unknown as AIResult,
      apiPaths: new Set(),
      groupMap: new Map(),
      metrics: makeMetrics({
        documentationInput: makeDocInput({
          onboarding: { firstLookPaths: ["src/i.ts", "src/j.ts"] },
        }),
      }),
    });

    expect(result).toEqual([
      expect.objectContaining({
        relation: "focus",
        source: "src/i.ts",
        target: "src/j.ts",
        weight: 1,
      }),
      expect.objectContaining({
        relation: "focus",
        source: "src/j.ts",
        target: "src/i.ts",
        weight: 1,
      }),
    ]);
  });
});

describe("buildDrilldownEdges", () => {
  const childNodes = [
    {
      id: "file:src/app.ts",
      kind: "backend",
      markers: { api: false, config: false },
      nodeType: "file" as const,
      path: "src/app.ts",
    },
    {
      id: "file:src/routes.ts",
      kind: "api",
      markers: { api: false, config: false },
      nodeType: "file" as const,
      path: "src/routes.ts",
    },
    {
      id: "group:src/features",
      kind: "frontend",
      markers: { api: false, config: false },
      nodeType: "group" as const,
      path: "src/features",
    },
  ];

  const makeContext = (overrides: Partial<StructureContext> = {}): StructureContext =>
    ({
      aiResult: {} as unknown as AIResult,
      allInterestingPaths: [],
      apiPaths: new Set(),
      docInput: null,
      groupMap: new Map(),
      meaningfulEntrypoints: [],
      metrics: makeMetrics(),
      normalizedConfigInventory: [],
      rawTopLevelEdges: [],
      signalMap: new Map(),
      ...overrides,
    }) as unknown as StructureContext;

  it("builds a bidirectional edge from graphPreviewEdges with relation api", () => {
    const context = makeContext({
      apiPaths: new Set(["src/routes.ts"]),
      metrics: makeMetrics({
        graphPreviewEdges: [{ fromPath: "src/app.ts", toPath: "src/routes.ts", weight: 3 }],
      }),
    });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result).toEqual([
      expect.objectContaining({
        id: "file:src/app.ts-file:src/routes.ts-api",
        relation: "api",
        source: "file:src/app.ts",
        target: "file:src/routes.ts",
        weight: 4,
      }),
      expect.objectContaining({
        relation: "api",
        source: "file:src/routes.ts",
        target: "file:src/app.ts",
        weight: 4,
      }),
    ]);
  });

  it("ignores paths outside parentPath and lone child nodes (no edges)", () => {
    const context = makeContext({
      meaningfulEntrypoints: ["other/file.ts", "src/app.ts"],
      metrics: makeMetrics({
        graphPreviewEdges: [{ fromPath: "src/app.ts", toPath: "outside/other.ts", weight: 1 }],
      }),
    });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result).toEqual([]);
  });

  it("builds risk edges between sibling hotspot files", () => {
    const context = makeContext({
      metrics: makeMetrics({ hotspotFiles: ["src/app.ts", "src/routes.ts"] }),
    });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result).toEqual([
      expect.objectContaining({
        relation: "risk",
        source: "file:src/app.ts",
        target: "file:src/routes.ts",
        weight: 2,
      }),
      expect.objectContaining({
        relation: "risk",
        source: "file:src/routes.ts",
        target: "file:src/app.ts",
        weight: 2,
      }),
    ]);
  });

  it("drops hotspot paths whose immediate child is outside the node set", () => {
    const context = makeContext({
      metrics: makeMetrics({
        hotspotFiles: ["src/app.ts", "src/ghost.ts", "src/routes.ts"],
      }),
    });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result.map((edge) => `${edge.source}->${edge.target}`)).toEqual([
      "file:src/app.ts->file:src/routes.ts",
      "file:src/routes.ts->file:src/app.ts",
    ]);
  });

  it("skips same-scope and out-of-graph preview edges and keeps a config edge", () => {
    const nodes = [
      ...childNodes,
      {
        id: "file:src/package.json",
        kind: "config",
        markers: { api: false, config: true },
        nodeType: "file" as const,
        path: "src/package.json",
      },
    ];
    const context = makeContext({
      metrics: makeMetrics({
        graphPreviewEdges: [
          { fromPath: "src/features/a.ts", toPath: "src/features/b.ts", weight: 1 },
          { fromPath: "src/app.ts", toPath: "src/unknown/deep.ts", weight: 1 },
          { fromPath: "src/package.json", toPath: "src/app.ts", weight: 2 },
        ],
      }),
    });

    const result = buildDrilldownEdges({ childNodes: nodes, context, parentPath: "src" });

    expect(result).toHaveLength(2);
    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          relation: "config",
          source: "file:src/package.json",
          target: "file:src/app.ts",
          weight: 3,
        }),
        expect.objectContaining({
          relation: "config",
          source: "file:src/app.ts",
          target: "file:src/package.json",
          weight: 3,
        }),
      ]),
    );
  });

  it("builds cycle edges from documented dependency cycles", () => {
    const docInput = {
      api: { publicSurfacePaths: [] },
      architecture: { dependencyCycles: [["src/app.ts", "src/routes.ts"]] },
      sections: {
        onboarding: {
          body: {
            apiPaths: [],
            configPaths: [],
            firstLookPaths: [],
            newcomerSteps: [],
            riskPaths: [],
          },
        },
        overview: { body: { primaryModules: [] } },
      },
    } as unknown as NonNullable<StructureContext["docInput"]>;
    const context = makeContext({ docInput });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result).toEqual([
      expect.objectContaining({
        relation: "cycle",
        source: "file:src/app.ts",
        target: "file:src/routes.ts",
        weight: 3,
      }),
      expect.objectContaining({
        relation: "cycle",
        source: "file:src/routes.ts",
        target: "file:src/app.ts",
        weight: 3,
      }),
    ]);
  });

  it("classifies a preview edge between two plain files as focus", () => {
    const context = makeContext({
      metrics: makeMetrics({
        graphPreviewEdges: [{ fromPath: "src/app.ts", toPath: "src/routes.ts", weight: 1 }],
      }),
    });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result).toEqual([
      expect.objectContaining({
        relation: "focus",
        source: "file:src/app.ts",
        target: "file:src/routes.ts",
        weight: 2,
      }),
      expect.objectContaining({
        relation: "focus",
        source: "file:src/routes.ts",
        target: "file:src/app.ts",
        weight: 2,
      }),
    ]);
  });

  it("builds risk and focus edges from findings and facts evidence", () => {
    const aiResult = {
      findings: [{ evidence: [{ path: "src/app.ts" }, { path: "src/routes.ts" }] }],
      repository_facts: [{ evidence: [{ path: "src/app.ts" }, { path: "src/features/x.ts" }] }],
    } as unknown as AIResult;
    const context = makeContext({ aiResult });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          relation: "risk",
          source: "file:src/app.ts",
          target: "file:src/routes.ts",
          weight: 2,
        }),
        expect.objectContaining({
          relation: "risk",
          source: "file:src/routes.ts",
          target: "file:src/app.ts",
          weight: 2,
        }),
        expect.objectContaining({
          relation: "focus",
          source: "file:src/app.ts",
          target: "group:src/features",
          weight: 1,
        }),
        expect.objectContaining({
          relation: "focus",
          source: "group:src/features",
          target: "file:src/app.ts",
          weight: 1,
        }),
      ]),
    );
  });

  it("builds entrypoint edges between sibling entrypoints", () => {
    const context = makeContext({ meaningfulEntrypoints: ["src/app.ts", "src/routes.ts"] });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result).toEqual([
      expect.objectContaining({
        relation: "entrypoint",
        source: "file:src/app.ts",
        target: "file:src/routes.ts",
        weight: 2,
      }),
      expect.objectContaining({
        relation: "entrypoint",
        source: "file:src/routes.ts",
        target: "file:src/app.ts",
        weight: 2,
      }),
    ]);
  });

  it("stacks route and public-surface api edges on the same pair", () => {
    const context = makeContext({
      docInput: makeDocInput({
        publicSurfacePaths: ["src/app.ts", "src/routes.ts"],
      }) as unknown as StructureContext["docInput"],
      metrics: makeMetrics({
        routeInventory: {
          estimatedOperations: 0,
          frameworks: [],
          httpRoutes: [],
          rpcProcedures: 0,
          source: "extracted",
          sourceFiles: ["src/app.ts", "src/routes.ts"],
        },
      }),
    });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result).toEqual([
      expect.objectContaining({
        relation: "api",
        source: "file:src/app.ts",
        target: "file:src/routes.ts",
        weight: 4,
      }),
      expect.objectContaining({
        relation: "api",
        source: "file:src/routes.ts",
        target: "file:src/app.ts",
        weight: 4,
      }),
    ]);
  });

  it("builds config edges between sibling config files", () => {
    const context = makeContext({
      metrics: makeMetrics({ configInventory: ["src/app.ts", "src/routes.ts"] }),
    });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result).toEqual([
      expect.objectContaining({
        relation: "config",
        source: "file:src/app.ts",
        target: "file:src/routes.ts",
        weight: 1,
      }),
      expect.objectContaining({
        relation: "config",
        source: "file:src/routes.ts",
        target: "file:src/app.ts",
        weight: 1,
      }),
    ]);
  });

  it("links onboarding first-look paths as focus edges", () => {
    const context = makeContext({
      docInput: makeDocInput({
        onboarding: { firstLookPaths: ["src/app.ts", "src/routes.ts"] },
      }) as unknown as StructureContext["docInput"],
    });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result).toEqual([
      expect.objectContaining({
        relation: "focus",
        source: "file:src/app.ts",
        target: "file:src/routes.ts",
        weight: 1,
      }),
      expect.objectContaining({
        relation: "focus",
        source: "file:src/routes.ts",
        target: "file:src/app.ts",
        weight: 1,
      }),
    ]);
  });

  it("drops a preview edge whose source is outside the parent scope", () => {
    const context = makeContext({
      metrics: makeMetrics({
        graphPreviewEdges: [{ fromPath: "outside/a.ts", toPath: "src/app.ts", weight: 1 }],
      }),
    });

    const result = buildDrilldownEdges({ childNodes, context, parentPath: "src" });

    expect(result).toEqual([]);
  });

  it("orders edges by descending weight and breaks ties by source", () => {
    const nodes = [
      ...childNodes,
      {
        id: "file:src/z.ts",
        kind: "backend",
        markers: { api: false, config: false },
        nodeType: "file" as const,
        path: "src/z.ts",
      },
    ];
    const context = makeContext({
      metrics: makeMetrics({
        graphPreviewEdges: [
          { fromPath: "src/app.ts", toPath: "src/routes.ts", weight: 1 },
          { fromPath: "src/z.ts", toPath: "src/routes.ts", weight: 5 },
        ],
      }),
    });

    const result = buildDrilldownEdges({ childNodes: nodes, context, parentPath: "src" });

    expect(result.map((edge) => `${edge.source}->${edge.target}:${edge.weight}`)).toEqual([
      "file:src/routes.ts->file:src/z.ts:6",
      "file:src/z.ts->file:src/routes.ts:6",
      "file:src/app.ts->file:src/routes.ts:2",
      "file:src/routes.ts->file:src/app.ts:2",
    ]);
  });
});
