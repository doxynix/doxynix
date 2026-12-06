import { describe, expect, it, vi } from "vitest";

import type { RepoWithLatestAnalysisAndDocs } from "../analysis.repository";
import type { AIResult } from "../engine/core/analysis-result.schemas";
import type { RepoMetrics } from "../engine/core/metrics.types";
import {
  buildStructureMapPayload,
  buildStructureMapPayloadFromContext,
  buildStructureNodePayload,
  buildStructureNodePayloadFromContext,
  buildTopLevelNodes,
} from "./graph-navigator";
import { rankStructureNode } from "./semantics";
import type * as structureContextModule from "./structure-context";
import { buildStructureContext } from "./structure-context";
import {
  createEmptyGroupEntry,
  type StructureContext,
  type StructureGroupEntry,
} from "./structure-shared";

vi.mock("./structure-context", async (importOriginal) => {
  const actual = await importOriginal<typeof structureContextModule>();
  return { ...actual, buildStructureContext: vi.fn() };
});

vi.mock("../analysis.mapper", () => ({
  analysisMapper: { toAnalysisRef: vi.fn(() => null) },
}));

const makeGroupEntry = (
  paths: string[],
  overrides: Partial<StructureGroupEntry> = {},
): StructureGroupEntry => {
  const entry = createEmptyGroupEntry();
  entry.paths.push(...paths);
  return Object.assign(entry, overrides);
};

const counts = (overrides: Partial<StructureGroupEntry["semanticCounts"]> = {}) => ({
  ...createEmptyGroupEntry().semanticCounts,
  ...overrides,
});

const makeDocInput = (
  body: { main?: Record<string, unknown>; onboarding?: Record<string, unknown> } = {},
) =>
  ({
    api: { publicSurfacePaths: [] },
    architecture: { dependencyCycles: [] },
    sections: {
      onboarding: { body: body.onboarding ?? {} },
      overview: { body: body.main ?? {} },
    },
  }) as unknown as StructureContext["docInput"];

const makeMetrics = (overrides: Partial<RepoMetrics> = {}): RepoMetrics =>
  ({
    configInventory: [],
    dependencyHotspots: [],
    hotspotFiles: [],
    orphanModules: [],
    techStack: ["TypeScript"],
    ...overrides,
  }) as unknown as RepoMetrics;

const makeAiResult = (): AIResult =>
  ({
    executive_summary: {
      architecture_style: "modular monolith",
      purpose: "Testing platform for engineering teams",
      stack_details: [],
    },
    findings: [],
    repository_facts: [],
  }) as unknown as AIResult;

const makeContext = (overrides: Partial<StructureContext> = {}): StructureContext => ({
  aiResult: makeAiResult(),
  allInterestingPaths: ["src/app.ts", "src/routes.ts", "src/features/x.ts", "api/v1/users.ts"],
  apiPaths: new Set(["src/routes.ts"]),
  docInput: null,
  groupMap: new Map([
    [
      "src",
      makeGroupEntry(["src/app.ts", "src/routes.ts", "src/features/x.ts"], {
        apiPaths: ["src/routes.ts"],
        semanticCounts: { ...createEmptyGroupEntry().semanticCounts, backend: 1 },
      }),
    ],
    [
      "api",
      makeGroupEntry(["api/v1/users.ts"], {
        entrypointDetails: [
          { confidence: 86, kind: "runtime", path: "api/v1/users.ts", reason: "seed" },
        ],
        semanticCounts: { ...createEmptyGroupEntry().semanticCounts, api: 1 },
      }),
    ],
  ]),
  meaningfulEntrypoints: ["src/app.ts"],
  metrics: makeMetrics(),
  normalizedConfigInventory: [],
  rawTopLevelEdges: [],
  signalMap: new Map(),
  ...overrides,
});

const mockedBuildStructureContext = vi.mocked(buildStructureContext);

describe("buildStructureMapPayloadFromContext", () => {
  it("builds the map: overview, filters, groups, inspect and defaultNodeId", () => {
    const context = makeContext({
      rawTopLevelEdges: [{ id: "e1", relation: "api", source: "api", target: "src", weight: 3 }],
    });

    const payload = buildStructureMapPayloadFromContext(context, null);

    expect(payload).not.toBeNull();
    expect(payload.overview).toEqual({
      architectureStyle: "modular monolith",
      primaryEntrypoints: ["src/app.ts"],
      primaryModules: [],
      purpose: "Testing platform for engineering teams",
      repositoryKind: "unknown",
      stack: ["TypeScript"],
    });
    expect(payload.graph.groups).toEqual(
      expect.arrayContaining([
        { description: expect.stringContaining("Backend"), id: "group:src", label: "src" },
        { description: expect.stringContaining("Public API"), id: "group:api", label: "api" },
      ]),
    );
    expect(payload.graph.nodes).toHaveLength(2);
    expect(payload.graph.edges).toEqual([
      expect.objectContaining({
        id: "group:api-group:src-api",
        relation: "api",
        source: "group:api",
        target: "group:src",
        weight: 3,
      }),
    ]);
    expect(payload.filters.api).toEqual(["group:src"]);
    expect(payload.filters.entrypoints).toEqual(["group:api"]);
    expect(Object.keys(payload.inspect.byNodeId)).toHaveLength(2);
    expect(payload.inspect.byNodeId["group:api"]?.whyImportant).toContain("Public API");
    expect(payload.selection.defaultNodeId).not.toBeNull();
  });

  it("selects the defaultNode from firstLookPaths", () => {
    const context = makeContext({
      docInput: {
        api: { publicSurfacePaths: [] },
        architecture: { dependencyCycles: [] },
        sections: {
          onboarding: { body: { firstLookPaths: ["api/v1/users.ts"] } },
          overview: { body: {} },
        },
      } as unknown as StructureContext["docInput"],
    });

    const payload = buildStructureMapPayloadFromContext(context, null);

    expect(payload.selection.defaultNodeId).toBe("group:api");
    expect(payload.inspect.defaultNodeId).toBe("group:api");
  });

  it("empty groupMap yields an empty graph and null default", () => {
    const payload = buildStructureMapPayloadFromContext(makeContext({ groupMap: new Map() }), null);

    expect(payload.graph.groups).toEqual([]);
    expect(payload.graph.nodes).toEqual([]);
    expect(payload.graph.edges).toEqual([]);
    expect(payload.inspect.byNodeId).toEqual({});
    expect(payload.selection.defaultNodeId).toBeNull();
  });
});

describe("buildTopLevelNodes", () => {
  it("caps the list to 14 nodes and sorts by rank/label", () => {
    const groupMap = new Map<string, StructureGroupEntry>();
    for (let index = 0; index < 16; index++) {
      groupMap.set(`g${index}`, makeGroupEntry([`g${index}/a.ts`]));
    }
    groupMap.set("other", makeGroupEntry(["x/a.ts"]));

    const nodes = buildTopLevelNodes(makeContext({ groupMap }));

    expect(nodes).toHaveLength(14);
    expect(nodes.some((node) => node.path === "other")).toBe(false);
    const expected = nodes
      .map((node) => node)
      .toSorted(
        (left, right) =>
          rankStructureNode(right) - rankStructureNode(left) ||
          left.label.localeCompare(right.label),
      );
    expect(nodes.map((node) => node.id)).toEqual(expected.map((node) => node.id));
  });

  it("prioritizes meaningful nodes over fallback", () => {
    const groupMap = new Map<string, StructureGroupEntry>([
      ["other", makeGroupEntry(["x/a.ts"])],
      [
        "aaa",
        makeGroupEntry(["aaa/main.ts"], {
          entrypointDetails: [
            { confidence: 86, kind: "runtime", path: "aaa/main.ts", reason: "seed" },
          ],
          semanticCounts: { ...createEmptyGroupEntry().semanticCounts, backend: 1 },
        }),
      ],
    ]);

    const nodes = buildTopLevelNodes(makeContext({ groupMap }));

    expect(nodes.map((node) => node.id)).toEqual(["group:aaa", "group:other"]);
  });

  it("empty groupMap yields an empty list", () => {
    expect(buildTopLevelNodes(makeContext({ groupMap: new Map() }))).toEqual([]);
  });
});

describe("buildStructureNodePayloadFromContext (file)", () => {
  it("returns a file payload with breadcrumbs and empty details", () => {
    const payload = buildStructureNodePayloadFromContext(makeContext(), null, "file:src/app.ts");

    expect(payload).not.toBeNull();
    expect(payload?.node).toEqual(
      expect.objectContaining({
        id: "file:src/app.ts",
        label: "app.ts",
        nodeType: "file",
        path: "src/app.ts",
      }),
    );
    expect(payload?.canDrillDeeper).toBe(false);
    expect(payload?.children).toEqual([]);
    expect(payload?.edges).toEqual([]);
    expect(payload?.node.score).toBe(1);
    expect(payload?.inspect.dependsOn).toEqual([]);
    expect(payload?.inspect.usedBy).toEqual([]);
    expect(payload?.inspect.contains).toEqual([]);
    expect(payload?.breadcrumbs).toEqual([
      expect.objectContaining({ id: "group:src", nodeType: "group" }),
      expect.objectContaining({ id: "file:src/app.ts", nodeType: "file" }),
    ]);
  });

  it("returns null for a file outside allInterestingPaths", () => {
    const payload = buildStructureNodePayloadFromContext(
      makeContext(),
      null,
      "file:src/missing.ts",
    );

    expect(payload).toBeNull();
  });
});

describe("buildStructureNodePayloadFromContext (group)", () => {
  it("builds children (groups before files) and canDrillDeeper", () => {
    const payload = buildStructureNodePayloadFromContext(makeContext(), null, "group:src");

    expect(payload).not.toBeNull();
    expect(payload?.node).toEqual(expect.objectContaining({ id: "group:src", nodeType: "group" }));
    expect(payload?.canDrillDeeper).toBe(true);
    const childIds = payload?.children.map((child) => child.id) ?? [];
    expect(childIds[0]).toBe("group:src/features");
    expect(childIds).toEqual(expect.arrayContaining(["file:src/app.ts", "file:src/routes.ts"]));
    expect(payload?.breadcrumbs.at(-1)).toEqual(
      expect.objectContaining({ id: "group:src", nodeType: "group" }),
    );
    expect(Array.isArray(payload?.edges)).toBe(true);
    expect(payload?.inspect.contains).toEqual(payload?.children.map((child) => child.label));
  });

  it("returns null for a group without scoped paths", () => {
    const payload = buildStructureNodePayloadFromContext(makeContext(), null, "group:void");

    expect(payload).toBeNull();
  });

  it("describes and labels a nested group by its path segments", () => {
    const paths = Array.from({ length: 8 }, (_, index) => `src/features/f${index}.ts`);
    const context = makeContext({
      allInterestingPaths: paths,
      groupMap: new Map([
        ["src/features", makeGroupEntry(paths, { semanticCounts: counts({ backend: 1 }) })],
      ]),
    });

    const payload = buildStructureNodePayloadFromContext(context, null, "group:src/features");

    expect(payload?.node.label).toBe("src / features");
    expect(payload?.node.description).toBe(
      "src / features: UI, app shell or client-facing flow composition.",
    );
    expect(payload?.node.previewPaths).toHaveLength(6);
  });
});

describe("buildStructureMapPayloadFromContext (graph edges)", () => {
  it("orders neighbors by weight, falls back to the group label, and caps usedBy at five", () => {
    const context = makeContext({
      groupMap: new Map([
        ["src", makeGroupEntry(["src/a.ts"])],
        ["api", makeGroupEntry(["api/v1/users.ts"])],
      ]),
      rawTopLevelEdges: [
        { id: "o1", relation: "api", source: "src", target: "api", weight: 1 },
        { id: "o2", relation: "config", source: "src", target: "ghost", weight: 9 },
        { id: "i1", relation: "entrypoint", source: "api", target: "src", weight: 1 },
        { id: "i2", relation: "config", source: "ghost-a", target: "src", weight: 6 },
        { id: "i3", relation: "config", source: "ghost-b", target: "src", weight: 2 },
        { id: "i4", relation: "config", source: "ghost-c", target: "src", weight: 3 },
        { id: "i5", relation: "config", source: "ghost-d", target: "src", weight: 4 },
        { id: "i6", relation: "config", source: "ghost-e", target: "src", weight: 5 },
      ],
    });

    const src = buildStructureMapPayloadFromContext(context, null).inspect.byNodeId["group:src"];

    expect(src?.dependsOn).toEqual(["ghost", "api"]);
    expect(src?.usedBy).toEqual(["ghost a", "ghost e", "ghost d", "ghost c", "ghost b"]);
  });

  it("derives client, shared and server filter lists from semantic counts", () => {
    const context = makeContext({
      groupMap: new Map([
        ["web", makeGroupEntry(["web/app.tsx"], { semanticCounts: counts({ frontend: 1 }) })],
        ["common", makeGroupEntry(["common/util.ts"], { semanticCounts: counts({ shared: 1 }) })],
        ["data", makeGroupEntry(["data/repo.ts"], { semanticCounts: counts({ data: 1 }) })],
      ]),
    });

    const payload = buildStructureMapPayloadFromContext(context, null);

    expect(payload.filters.client).toEqual(["group:web"]);
    expect(payload.filters.shared).toEqual(["group:common"]);
    expect(payload.filters.server).toEqual(["group:data"]);
    expect(payload.filters.api).toEqual([]);
    expect(payload.filters.entrypoints).toEqual([]);
  });
});

describe("selectDefaultTopLevelNode scoring", () => {
  const makeTieGroupMap = () =>
    new Map([
      ["alpha", makeGroupEntry(["alpha/a.ts"])],
      ["zeta", makeGroupEntry(["zeta/a.ts"])],
    ]);

  it.each<[string, Partial<StructureContext>]>([
    [
      "firstLookPaths",
      { docInput: makeDocInput({ onboarding: { firstLookPaths: ["zeta/a.ts"] } }) },
    ],
    ["primaryModules", { docInput: makeDocInput({ main: { primaryModules: ["zeta/a.ts"] } }) }],
    ["meaningfulEntrypoints", { meaningfulEntrypoints: ["zeta/a.ts"] }],
    [
      "routeInventory",
      {
        metrics: makeMetrics({
          routeInventory: {
            sourceFiles: ["zeta/a.ts"],
          } as unknown as RepoMetrics["routeInventory"],
        }),
      },
    ],
    ["riskPaths", { docInput: makeDocInput({ onboarding: { riskPaths: ["zeta/a.ts"] } }) }],
  ])("boosts the default node for %s evidence", (_label, overrides) => {
    const payload = buildStructureMapPayloadFromContext(
      makeContext({ groupMap: makeTieGroupMap(), ...overrides }),
      null,
    );

    expect(payload.selection.defaultNodeId).toBe("group:zeta");
  });

  it.each<[string, Partial<StructureGroupEntry["semanticCounts"]>]>([
    ["frontend", { frontend: 1 }],
    ["data", { data: 1 }],
  ])("prefers the %s kind over an equally ranked config group", (_kind, semanticCounts) => {
    const payload = buildStructureMapPayloadFromContext(
      makeContext({
        groupMap: new Map([
          ["alpha", makeGroupEntry(["alpha/a.ts"], { semanticCounts: counts({ config: 1 }) })],
          ["zeta", makeGroupEntry(["zeta/a.ts"], { semanticCounts: counts(semanticCounts) })],
        ]),
      }),
      null,
    );

    expect(payload.selection.defaultNodeId).toBe("group:zeta");
  });

  it("penalizes a config group so a higher-ranked plain group stays the default", () => {
    const payload = buildStructureMapPayloadFromContext(
      makeContext({
        groupMap: new Map([
          [
            "alpha",
            makeGroupEntry(["alpha/a.ts", "alpha/b.ts", "alpha/c.ts"], {
              semanticCounts: counts({ ml: 1 }),
            }),
          ],
          [
            "zeta",
            makeGroupEntry(["zeta/a.ts"], {
              configPaths: ["zeta/x.ts", "zeta/y.ts", "zeta/z.ts", "zeta/w.ts"],
              semanticCounts: counts({ config: 1 }),
            }),
          ],
        ]),
      }),
      null,
    );

    expect(payload.selection.defaultNodeId).toBe("group:alpha");
  });

  it("penalizes a shared group so a wider plain group stays the default", () => {
    const alphaPaths = Array.from({ length: 12 }, (_, index) => `alpha/f${index}.ts`);
    const payload = buildStructureMapPayloadFromContext(
      makeContext({
        groupMap: new Map([
          ["alpha", makeGroupEntry(alphaPaths, { semanticCounts: counts({ ml: 1 }) })],
          [
            "zeta",
            makeGroupEntry(["zeta/a.ts", "zeta/b.ts", "zeta/c.ts"], {
              semanticCounts: counts({ shared: 1 }),
            }),
          ],
        ]),
      }),
      null,
    );

    expect(payload.selection.defaultNodeId).toBe("group:alpha");
  });
});

describe("selectDefaultTopLevelNode graph evidence", () => {
  const defaultNodeId = (context: StructureContext) =>
    buildStructureMapPayloadFromContext(context, null).selection.defaultNodeId;

  // Two plain groups: `alpha` has +28 firstLook evidence, `zeta` a raw graph weight of 30.
  // The cap turns 30 into 14, so `alpha` must stay the default; Math.max would hand it to zeta.
  it("caps an oversized graph weight at 14 so weaker evidence still wins", () => {
    const context = makeContext({
      docInput: makeDocInput({ onboarding: { firstLookPaths: ["alpha/a.ts"] } }),
      groupMap: new Map([
        ["alpha", makeGroupEntry(["alpha/a.ts"])],
        ["zeta", makeGroupEntry(["zeta/a.ts"])],
      ]),
      rawTopLevelEdges: [
        { id: "e1", relation: "risk", source: "zeta", target: "ghost", weight: 30 },
      ],
    });

    expect(defaultNodeId(context)).toBe("group:alpha");
  });

  // `alpha` has +10 risk evidence, `zeta` two 10-weight edges (one incoming, one outgoing).
  // Summing both endpoints gives zeta 20 -> capped 14, so zeta wins by 4; subtracting or
  // dropping either endpoint leaves alpha ahead.
  it("accumulates edge weight over both endpoints before capping", () => {
    const context = makeContext({
      docInput: makeDocInput({ onboarding: { riskPaths: ["alpha/a.ts"] } }),
      groupMap: new Map([
        ["alpha", makeGroupEntry(["alpha/a.ts"])],
        ["zeta", makeGroupEntry(["zeta/a.ts"])],
      ]),
      rawTopLevelEdges: [
        { id: "e1", relation: "risk", source: "zeta", target: "ghost-a", weight: 10 },
        { id: "e2", relation: "risk", source: "ghost-b", target: "zeta", weight: 10 },
      ],
    });

    expect(defaultNodeId(context)).toBe("group:zeta");
  });

  // `other` carries the 20-point generic penalty (12 path + 4 no-signal + 6 thin), `zeta` only 8.
  // Subtracting the penalty keeps zeta ahead; adding it would invert the winner.
  it("subtracts the generic group penalty instead of adding it", () => {
    const context = makeContext({
      groupMap: new Map([
        ["other", makeGroupEntry(["x/a.ts"])],
        ["zeta", makeGroupEntry(["zeta/a.ts"])],
      ]),
    });

    expect(defaultNodeId(context)).toBe("group:zeta");
  });
});

describe("selectDefaultTopLevelNode kind bonus", () => {
  const defaultNodeId = (context: StructureContext) =>
    buildStructureMapPayloadFromContext(context, null).selection.defaultNodeId;

  // zeta gets the +6 kind bonus, alpha (ml) does not. An 8-point edge for alpha leaves a
  // 5-point lead for alpha without the bonus, so losing it for zeta flips the default for every
  // one of the three kinds.
  it.each([["api"], ["backend"], ["core"]] as const)(
    "awards the heavy kind bonus to a %s group",
    (kind) => {
      const context = makeContext({
        groupMap: new Map([
          ["alpha", makeGroupEntry(["alpha/a.ts"], { semanticCounts: counts({ ml: 1 }) })],
          ["zeta", makeGroupEntry(["zeta/a.ts"], { semanticCounts: counts({ [kind]: 1 }) })],
        ]),
        rawTopLevelEdges: [
          { id: "e1", relation: "risk", source: "alpha", target: "ghost", weight: 8 },
        ],
      });

      expect(defaultNodeId(context)).toBe("group:zeta");
    },
  );
});

describe("buildStructureNodeSummary scoring table", () => {
  const scoreNode = (overrides: Partial<StructureGroupEntry>, paths = ["w/a.ts"]) =>
    buildTopLevelNodes(
      makeContext({ groupMap: new Map([["w", makeGroupEntry(paths, overrides)]]) }),
    )[0];

  const hotspotSignal = {
    categories: [],
    churnScore: 5,
    complexity: 2,
    confidence: 80,
    inbound: 1,
    outbound: 1,
    path: "w/hot.ts",
    score: 7,
    source: "risk-model" as const,
  };

  it.each<[string, Partial<StructureGroupEntry>, number]>([
    [
      "entrypoint x4",
      {
        entrypointDetails: [{ confidence: 90, kind: "runtime", path: "w/main.ts", reason: "seed" }],
      },
      5,
    ],
    ["api x3", { apiPaths: ["w/api.ts"] }, 4],
    ["risk x2", { riskTitles: ["Risk"] }, 3],
    ["hotspot x2", { hotspotSignals: [hotspotSignal] }, 3],
    ["churn x2", { churnHotspots: [{ churnScore: 4, commitsInWindow: 3, path: "w/a.ts" }] }, 3],
    [
      "change coupling x2 per endpoint",
      { changeCoupling: [{ commits: 2, fromPath: "w/a.ts", toPath: "w/b.ts" }] },
      5,
    ],
    [
      "dependency hotspot x2",
      { dependencyHotspots: [{ exports: 1, inbound: 2, outbound: 3, path: "w/dep.ts" }] },
      3,
    ],
    [
      "graph warning x1",
      { graphUnresolvedSamples: [{ fromPath: "w/unknown.ts", specifier: "./a" }] },
      2,
    ],
    ["orphan x1", { orphanPaths: ["w/orphan.ts"] }, 2],
    ["framework x1", { frameworkNames: ["React"] }, 2],
    ["config x1", { configPaths: ["w/config.ts"] }, 2],
  ])("weights %s", (_label, overrides, expected) => {
    expect(scoreNode(overrides)?.score).toBe(expected);
  });

  it("counts every unique path once", () => {
    expect(scoreNode({}, ["w/a.ts", "w/b.ts", "w/c.ts"])?.score).toBe(3);
  });

  it("counts distinct paths per evidence category instead of collapsing them", () => {
    const entry = makeGroupEntry(["w/a.ts", "w/b.ts"], {
      apiPaths: ["w/api-a.ts", "w/api-b.ts"],
      changeCoupling: [
        { commits: 2, fromPath: "w/a.ts", toPath: "w/b.ts" },
        { commits: 1, fromPath: "w/c.ts", toPath: "w/d.ts" },
      ],
      churnHotspots: [
        { churnScore: 4, commitsInWindow: 3, path: "w/churn-a.ts" },
        { churnScore: 2, commitsInWindow: 1, path: "w/churn-b.ts" },
      ],
      configPaths: ["w/config-a.ts", "w/config-b.ts"],
      dependencyHotspots: [
        { exports: 1, inbound: 2, outbound: 3, path: "w/dep-a.ts" },
        { exports: 2, inbound: 3, outbound: 4, path: "w/dep-b.ts" },
      ],
      entrypointDetails: [
        { confidence: 90, kind: "runtime", path: "w/main-a.ts", reason: "seed" },
        { confidence: 80, kind: "runtime", path: "w/main-b.ts", reason: "seed" },
      ],
      frameworkNames: ["React", "Next"],
      graphUnresolvedSamples: [
        { fromPath: "w/unknown-a.ts", specifier: "./a" },
        { fromPath: "w/unknown-b.ts", specifier: "./b" },
      ],
      hotspotSignals: [
        { ...hotspotSignal, path: "w/hot-a.ts" },
        { ...hotspotSignal, path: "w/hot-b.ts" },
      ],
      orphanPaths: ["w/orphan-a.ts", "w/orphan-b.ts"],
      riskTitles: ["Risk A", "Risk B"],
    });

    const node = buildTopLevelNodes(makeContext({ groupMap: new Map([["w", entry]]) }))[0];

    expect(node?.stats).toEqual({
      apiCount: 2,
      changeCouplingCount: 4,
      churnCount: 2,
      configCount: 2,
      dependencyHotspotCount: 2,
      entrypointCount: 2,
      frameworkCount: 2,
      graphWarningCount: 2,
      hotspotCount: 2,
      orphanCount: 2,
      pathCount: 2,
      riskCount: 2,
    });
    // 2 paths + 2*4 entrypoint + 2*3 api + 2*2 risk + 2*2 hotspot + 2*2 churn
    // + 4*2 coupling + 2*2 dependency + 2 warning + 2 orphan + 2 framework + 2 config
    expect(node?.score).toBe(48);
  });
});

describe("buildStructureNodeSummary markers", () => {
  const nodeFor = (overrides: Partial<StructureGroupEntry>) =>
    buildTopLevelNodes(
      makeContext({ groupMap: new Map([["w", makeGroupEntry(["w/a.ts"], overrides)]]) }),
    )[0];

  const hotspotSignal = {
    categories: [],
    churnScore: 5,
    complexity: 2,
    confidence: 80,
    inbound: 1,
    outbound: 1,
    path: "w/hot.ts",
    score: 7,
    source: "risk-model" as const,
  };

  it.each<[string, Partial<StructureGroupEntry>]>([
    ["risk titles", { riskTitles: ["Risk"] }],
    ["hotspot signals", { hotspotSignals: [hotspotSignal] }],
    ["churn hotspots", { churnHotspots: [{ churnScore: 4, commitsInWindow: 3, path: "w/a.ts" }] }],
    ["change coupling", { changeCoupling: [{ commits: 2, fromPath: "w/a.ts", toPath: "w/b.ts" }] }],
    [
      "dependency hotspots",
      { dependencyHotspots: [{ exports: 1, inbound: 2, outbound: 3, path: "w/dep.ts" }] },
    ],
    [
      "graph warnings",
      { graphUnresolvedSamples: [{ fromPath: "w/unknown.ts", specifier: "./a" }] },
    ],
    ["orphan paths", { orphanPaths: ["w/orphan.ts"] }],
  ])("marks risk for %s", (_label, overrides) => {
    expect(nodeFor(overrides)?.markers.risk).toBe(true);
  });

  it("leaves risk unmarked when no risk evidence exists", () => {
    expect(nodeFor({ semanticCounts: counts({ ml: 1 }) })?.markers.risk).toBe(false);
  });

  it.each<[string, Partial<StructureGroupEntry["semanticCounts"]>]>([
    ["api", { api: 1 }],
    ["backend", { backend: 1 }],
    ["core", { core: 1 }],
    ["data", { data: 1 }],
    ["infrastructure", { infrastructure: 1 }],
  ])("marks server for %s semantic counts", (_kind, semanticCounts) => {
    expect(nodeFor({ semanticCounts: counts(semanticCounts) })?.markers.server).toBe(true);
  });

  it.each<[string, Partial<StructureGroupEntry["semanticCounts"]>]>([
    ["frontend", { frontend: 1 }],
    ["shared", { shared: 1 }],
    ["ml", { ml: 1 }],
  ])("leaves server unmarked for %s semantic counts", (_kind, semanticCounts) => {
    expect(nodeFor({ semanticCounts: counts(semanticCounts) })?.markers.server).toBe(false);
  });

  it("marks config only when config paths exist", () => {
    expect(nodeFor({ configPaths: ["w/config.ts"] })?.markers.config).toBe(true);
    expect(nodeFor({ semanticCounts: counts({ ml: 1 }) })?.markers.config).toBe(false);
  });
});

describe("buildStructureNodeSummary canDrillDeeper", () => {
  const nodeFor = (paths: string[]) =>
    buildTopLevelNodes(makeContext({ groupMap: new Map([["src", makeGroupEntry(paths)]]) }))[0];

  it("drills when a path sits under the group prefix", () => {
    expect(nodeFor(["src/a.ts"])?.canDrillDeeper).toBe(true);
  });

  it("does not drill when the path equals the group scope", () => {
    expect(nodeFor(["src"])?.canDrillDeeper).toBe(false);
  });

  it("drills when at least one path sits under the group prefix", () => {
    expect(nodeFor(["src/a.ts", "other/b.ts"])?.canDrillDeeper).toBe(true);
  });
});

describe("buildStructureNodePayloadFromContext (scope edge cases)", () => {
  it("ignores a path equal to the group scope when collecting children", () => {
    const context = makeContext({
      allInterestingPaths: ["src", "src/app.ts", "src/features/x.ts"],
    });

    const payload = buildStructureNodePayloadFromContext(context, null, "group:src");

    expect(payload).not.toBeNull();
    expect(payload?.children.map((child) => child.path)).not.toContain("src");
    expect(payload?.children.map((child) => child.id)).toEqual(
      expect.arrayContaining(["file:src/app.ts", "group:src/features"]),
    );
  });
});

describe("buildStructureNodeSummary stats", () => {
  it("counts unique paths per evidence category", () => {
    const entry = makeGroupEntry(["stats/a.ts"], {
      apiPaths: ["stats/api.ts", "stats/api.ts"],
      changeCoupling: [
        { commits: 2, fromPath: "stats/a.ts", toPath: "stats/b.ts" },
        { commits: 1, fromPath: "stats/b.ts", toPath: "stats/c.ts" },
      ],
      churnHotspots: [
        { churnScore: 4, commitsInWindow: 3, path: "stats/a.ts" },
        { churnScore: 2, commitsInWindow: 1, path: "stats/a.ts" },
      ],
      configPaths: ["stats/config.ts"],
      dependencyHotspots: [{ exports: 1, inbound: 2, outbound: 3, path: "stats/dep.ts" }],
      entrypointDetails: [
        { confidence: 90, kind: "runtime", path: "stats/main.ts", reason: "seed" },
      ],
      frameworkNames: ["React", "React"],
      graphUnresolvedSamples: [
        { fromPath: "stats/unknown.ts", specifier: "./a" },
        { fromPath: "stats/unknown.ts", specifier: "./b" },
      ],
      hotspotSignals: [
        {
          categories: [],
          churnScore: 5,
          complexity: 2,
          confidence: 80,
          inbound: 1,
          outbound: 1,
          path: "stats/hot.ts",
          score: 7,
          source: "risk-model",
        },
      ],
      orphanPaths: ["stats/orphan.ts", "stats/orphan.ts"],
      riskTitles: ["Risk"],
      semanticCounts: counts({ backend: 1 }),
    });

    const node = buildTopLevelNodes(makeContext({ groupMap: new Map([["stats", entry]]) }))[0];

    expect(node?.stats).toEqual({
      apiCount: 1,
      changeCouplingCount: 3,
      churnCount: 1,
      configCount: 1,
      dependencyHotspotCount: 1,
      entrypointCount: 1,
      frameworkCount: 1,
      graphWarningCount: 1,
      hotspotCount: 1,
      orphanCount: 1,
      pathCount: 1,
      riskCount: 1,
    });
    // 1 path + 4 entrypoint + 3 api + 2 risk + 2 hotspot + 2 churn + 3*2 coupling
    // + 2 dependency + 1 warning + 1 orphan + 1 framework + 1 config
    expect(node?.score).toBe(26);
  });
});

describe("repo wrappers (buildStructureMapPayload / buildStructureNodePayload)", () => {
  const repo = { analyses: [] } as unknown as RepoWithLatestAnalysisAndDocs;

  it("builds payload via the mocked buildStructureContext", () => {
    mockedBuildStructureContext.mockReturnValue(makeContext());

    const payload = buildStructureMapPayload(repo);

    expect(payload).not.toBeNull();
    expect(payload?.overview.architectureStyle).toBe("modular monolith");
    expect(mockedBuildStructureContext).toHaveBeenCalledWith(repo);
  });

  it("returns null when context is missing", () => {
    mockedBuildStructureContext.mockReturnValue(null);

    expect(buildStructureMapPayload(repo)).toBeNull();
    expect(buildStructureNodePayload(repo, "file:src/app.ts")).toBeNull();
  });

  it("builds node payload via buildStructureNodePayload", () => {
    mockedBuildStructureContext.mockReturnValue(makeContext());

    const payload = buildStructureNodePayload(repo, "file:src/app.ts");

    expect(payload).not.toBeNull();
    expect(payload?.node.id).toBe("file:src/app.ts");
  });
});

describe("buildStructureNodePayloadFromContext (child aggregation)", () => {
  const paths = [
    "src/c.ts",
    "src/features/a.ts",
    "src/a.ts",
    "src/b.ts",
    "src/features/b.ts",
    "src/readme.md",
    "src/features/c.ts",
  ];

  const buildChildContext = () =>
    makeContext({
      allInterestingPaths: paths,
      apiPaths: new Set(["src/b.ts"]),
      groupMap: new Map([
        ["src", makeGroupEntry(paths, { semanticCounts: counts({ backend: 1 }) })],
      ]),
    });

  it("aggregates each child from its own scope and sorts groups before files", () => {
    const payload = buildStructureNodePayloadFromContext(buildChildContext(), null, "group:src");
    const children = payload?.children ?? [];

    expect(children.map((child) => child.id)).toEqual([
      "group:src/features",
      "file:src/b.ts",
      "file:src/a.ts",
      "file:src/c.ts",
    ]);

    const groupChild = children.find((child) => child.id === "group:src/features");
    expect(groupChild?.stats.pathCount).toBe(3);
    expect(groupChild?.previewPaths).toEqual([
      "src/features/a.ts",
      "src/features/b.ts",
      "src/features/c.ts",
    ]);

    const fileChild = children.find((child) => child.id === "file:src/b.ts");
    expect(fileChild?.stats.pathCount).toBe(1);
    expect(fileChild?.previewPaths).toEqual(["src/b.ts"]);

    expect(children.some((child) => child.id === "file:src/readme.md")).toBe(false);
    expect(payload?.inspect.contains).toEqual(children.map((child) => child.label));
    expect(payload?.inspect.usedBy).toEqual([]);
    expect(payload?.canDrillDeeper).toBe(true);
  });
});

describe("buildStructureNodePayloadFromContext (child filtering)", () => {
  it("falls back to every child when none is meaningful", () => {
    const context = makeContext({
      allInterestingPaths: ["src/readme.md"],
      groupMap: new Map([["src", makeGroupEntry(["src/readme.md"])]]),
    });

    const payload = buildStructureNodePayloadFromContext(context, null, "group:src");

    expect(payload?.children.map((child) => child.id)).toEqual(["file:src/readme.md"]);
  });
});

describe("buildStructureNodePayloadFromContext (drilldown capability)", () => {
  it("reports no deeper children for a group with only its own scope path", () => {
    const context = makeContext({
      allInterestingPaths: ["src"],
      groupMap: new Map([["src", makeGroupEntry(["src"])]]),
    });

    const payload = buildStructureNodePayloadFromContext(context, null, "group:src");

    expect(payload?.children).toEqual([]);
    expect(payload?.canDrillDeeper).toBe(false);
  });

  it("can drill into a group whose children are all files", () => {
    const context = makeContext({
      allInterestingPaths: ["src/a.ts", "src/b.ts"],
      groupMap: new Map([["src", makeGroupEntry(["src/a.ts", "src/b.ts"])]]),
    });

    const payload = buildStructureNodePayloadFromContext(context, null, "group:src");

    expect(payload?.children.every((child) => child.nodeType === "file")).toBe(true);
    expect(payload?.canDrillDeeper).toBe(true);
  });
});

describe("buildStructureNodePayloadFromContext (child caps)", () => {
  const contextFor = (paths: string[]) =>
    makeContext({
      allInterestingPaths: paths,
      groupMap: new Map([["src", makeGroupEntry(paths)]]),
    });

  it("caps groups at ten and files at six", () => {
    const paths = [
      ...Array.from({ length: 12 }, (_, index) => [
        `src/g${index}/f0.ts`,
        `src/g${index}/f1.ts`,
      ]).flat(),
      ...Array.from({ length: 8 }, (_, index) => `src/f${index}.ts`),
    ];

    const payload = buildStructureNodePayloadFromContext(contextFor(paths), null, "group:src");
    const children = payload?.children ?? [];
    const groupChildren = children.filter((child) => child.nodeType === "group");
    const fileChildren = children.filter((child) => child.nodeType === "file");

    expect(groupChildren).toHaveLength(10);
    expect(fileChildren).toHaveLength(6);
    expect(children.slice(0, 10).every((child) => child.nodeType === "group")).toBe(true);
    expect(children.slice(10).every((child) => child.nodeType === "file")).toBe(true);
    expect(new Set(children.map((child) => child.id)).size).toBe(children.length);
    expect(payload?.inspect.dependsOn).toEqual(children.slice(0, 5).map((child) => child.label));
  });

  it("keeps the group and file buckets disjoint when there are few groups", () => {
    const paths = [
      "src/g0/f0.ts",
      "src/g0/f1.ts",
      "src/g1/f0.ts",
      "src/g1/f1.ts",
      ...Array.from({ length: 8 }, (_, index) => `src/f${index}.ts`),
    ];

    const payload = buildStructureNodePayloadFromContext(contextFor(paths), null, "group:src");
    const children = payload?.children ?? [];

    expect(children.filter((child) => child.nodeType === "group")).toHaveLength(2);
    expect(children.filter((child) => child.nodeType === "file")).toHaveLength(6);
    expect(new Set(children.map((child) => child.id)).size).toBe(children.length);
  });
});

describe("buildTopLevelNodes prioritization", () => {
  it("keeps a meaningful node that ranks below the capped fallback set", () => {
    const groupMap = new Map<string, StructureGroupEntry>();
    for (let index = 0; index < 14; index++) {
      groupMap.set(`zeta${index}`, makeGroupEntry([], { semanticCounts: counts({ unknown: 1 }) }));
    }
    groupMap.set(
      "src/zzz",
      makeGroupEntry(["src/zzz/a.ts", "src/zzz/b.ts", "src/zzz/c.ts"], {
        semanticCounts: counts({ unknown: 1 }),
      }),
    );

    const nodes = buildTopLevelNodes(makeContext({ groupMap }));

    expect(nodes.some((node) => node.path === "src/zzz")).toBe(true);
    expect(nodes).toHaveLength(14);
  });
});

describe("buildStructureNodeSummary description", () => {
  it("prefixes a file description with its full path, not the group label", () => {
    const payload = buildStructureNodePayloadFromContext(makeContext(), null, "file:src/app.ts");

    expect(payload?.node.description.startsWith("src/app.ts: ")).toBe(true);
  });
});
