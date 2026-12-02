import { describe, expect, it } from "vitest";

import type { AnalysisRef, RepoWithLatestAnalysisAndDocs } from "../analysis.repository";
import { type AIResult, aiSchema } from "../engine/core/analysis-result.schemas";
import { EMPTY_REPO_METRICS } from "../engine/core/metrics.schemas";
import type { RepoMetrics } from "../engine/core/metrics.types";
import { buildNodeExplainPayload, buildNodeExplainPayloadFromContext } from "./node-explainer";
import type { StructureContext, StructureNodePayload } from "./structure-shared";

const makeMetrics = (overrides: Partial<RepoMetrics> = {}): RepoMetrics =>
  ({
    dependencyHotspots: [],
    orphanModules: [],
    ...overrides,
  }) as unknown as RepoMetrics;

const makeContext = (overrides: Partial<StructureContext> = {}): StructureContext => ({
  aiResult: {
    findings: [{ evidence: [{ path: "src/app.ts" }], title: "Finding X" }],
    repository_facts: [{ evidence: [{ path: "src/app.ts" }], title: "Fact X" }],
  } as unknown as AIResult,
  allInterestingPaths: ["src/app.ts", "src/routes.ts"],
  apiPaths: new Set(["src/routes.ts"]),
  docInput: null,
  groupMap: new Map(),
  meaningfulEntrypoints: ["src/app.ts"],
  metrics: makeMetrics(),
  normalizedConfigInventory: [],
  rawTopLevelEdges: [],
  signalMap: new Map(),
  ...overrides,
});

const makeDrilldown = (overrides: Record<string, unknown> = {}): StructureNodePayload =>
  ({
    breadcrumbs: [{ id: "group:src", label: "src", path: "src" }],
    canDrillDeeper: false,
    children: [],
    edges: [],
    inspect: {
      apiHints: [],
      configHints: [],
      contains: ["app.ts"],
      dependsOn: [],
      entrypointReason: null,
      frameworkHints: [],
      gitHints: [],
      graphHints: [],
      hotspotHints: [],
      neighborBuckets: {},
      neighborPaths: [],
      nextSuggestedPaths: ["src/routes.ts"],
      recommendedActions: ["Inspect entry flow first"],
      relatedPaths: [],
      reviewPriority: { level: "high", reason: "risky" },
      usedBy: [],
      whyImportant: "Important area",
    },
    node: {
      id: "file:src/app.ts",
      kind: "backend",
      label: "app.ts",
      markers: {
        api: false,
        config: false,
        entrypoint: true,
        risk: false,
        server: false,
        shared: false,
      },
      nodeType: "file",
      path: "src/app.ts",
      stats: { apiCount: 0, entrypointCount: 1 },
    },
    ...overrides,
  }) as unknown as StructureNodePayload;

const analysisRef = { analysisId: "a1", commitSha: "c1", createdAt: new Date("2024-01-01") };

describe("buildNodeExplainPayloadFromContext", () => {
  it("builds an explanation payload for a node with scoped paths", () => {
    const payload = buildNodeExplainPayloadFromContext(
      makeContext(),
      analysisRef,
      "file:src/app.ts",
      makeDrilldown(),
    );

    expect(payload).not.toBeNull();
    expect(payload?.node).toEqual({
      id: "file:src/app.ts",
      kind: "backend",
      label: "app.ts",
      nodeType: "file",
      path: "src/app.ts",
    });
    expect(payload?.analysisRef).toEqual(analysisRef);
    expect(payload?.relationships.riskTitles).toEqual(["Finding X"]);
    expect(payload?.relationships.factTitles).toEqual(["Fact X"]);
    expect(payload?.relationships.entrypoint).toBe(true);
    expect(payload?.relationships.entrypointReason).toBeNull();
    expect(payload?.nextSuggestedPaths).toEqual(["src/routes.ts"]);
    expect(payload?.role).toBe("File with localized entrypoint significance");
    expect(payload?.confidence).toEqual(expect.stringMatching(/^(high|medium|low)$/u));
    expect(payload?.whyImportant).toBe("Important area");
    expect(payload?.summary[0]).toBe(
      "app.ts acts as a file with localized entrypoint significance.",
    );
  });

  it("limits sourcePaths to 8 unique paths and deduplicates", () => {
    const paths = Array.from({ length: 12 }, (_, index) => `src/f${index}.ts`);

    const payload = buildNodeExplainPayloadFromContext(
      makeContext({ allInterestingPaths: paths }),
      null,
      "group:src",
      makeDrilldown(),
    );

    expect(payload?.sourcePaths).toEqual(paths.slice(0, 8));
  });

  it("returns null for a node outside interesting paths", () => {
    const payload = buildNodeExplainPayloadFromContext(
      makeContext(),
      null,
      "file:src/missing.ts",
      makeDrilldown(),
    );

    expect(payload).toBeNull();
  });

  it("for a group, builds a payload with group markers", () => {
    const payload = buildNodeExplainPayloadFromContext(
      makeContext(),
      null,
      "group:src",
      makeDrilldown({
        node: {
          id: "group:src",
          kind: "frontend",
          label: "src",
          markers: {
            api: false,
            config: false,
            entrypoint: false,
            risk: false,
            server: false,
            shared: false,
          },
          nodeType: "group",
          path: "src",
          stats: { apiCount: 1, entrypointCount: 0 },
        },
      }),
    );

    expect(payload).not.toBeNull();
    expect(payload?.node.nodeType).toBe("group");
  });
});

type ExplainNodeOverrides = {
  kind?: string;
  label?: string;
  markers?: Partial<StructureNodePayload["node"]["markers"]>;
  nodeType?: "file" | "group";
  path?: string;
  stats?: Partial<StructureNodePayload["node"]["stats"]>;
};

const makeNode = (overrides: ExplainNodeOverrides = {}) => ({
  id: `${overrides.nodeType ?? "file"}:${overrides.path ?? "src/app.ts"}`,
  kind: overrides.kind ?? "backend",
  label: overrides.label ?? "app.ts",
  markers: {
    api: false,
    config: false,
    entrypoint: false,
    risk: false,
    server: false,
    shared: false,
    ...overrides.markers,
  },
  nodeType: overrides.nodeType ?? "file",
  path: overrides.path ?? "src/app.ts",
  stats: { apiCount: 0, entrypointCount: 0, ...overrides.stats },
});

const explainNode = (params: {
  context?: Partial<StructureContext>;
  nodeId?: string;
  node?: ExplainNodeOverrides;
}) =>
  buildNodeExplainPayloadFromContext(
    makeContext(params.context),
    null,
    params.nodeId ?? `file:${params.node?.path ?? "src/app.ts"}`,
    makeDrilldown({ node: makeNode(params.node) }),
  );

describe("buildNodeExplainPayloadFromContext roles", () => {
  // breaks when: a marker branch moves above another, changing which label wins
  it.each([
    [{ api: true }, "File participating in the public API surface"],
    [{ config: true }, "Configuration-heavy file"],
    [{ shared: true }, "Shared support file"],
    [{}, "File with localized architectural importance"],
  ] as const)("labels a file node with %o as %s", (markers, expected) => {
    const payload = explainNode({ node: { markers } });

    expect(payload?.role).toBe(expected);
  });

  it.each([
    [{ api: true }, "API-facing structural zone"],
    [{ config: true }, "Configuration-heavy area"],
    [{ shared: true }, "Shared support module"],
    [{}, "Frontend structural area"],
  ] as const)("labels a group node with %o as %s", (markers, expected) => {
    const payload = explainNode({
      node: { kind: "frontend", label: "src", markers, nodeType: "group", path: "src" },
      nodeId: "group:src",
    });

    expect(payload?.role).toBe(expected);
  });

  it("prefers the backend entry area label when a group is both entrypoint and server", () => {
    const payload = explainNode({
      node: {
        kind: "backend",
        label: "src",
        markers: { api: true, entrypoint: true, server: true },
        nodeType: "group",
        path: "src",
      },
      nodeId: "group:src",
    });

    expect(payload?.role).toBe("Backend entry area");
  });

  // breaks when: the entrypoint/server conjunction becomes a disjunction
  it.each([[{ entrypoint: true }], [{ server: true }]] as const)(
    "keeps a group with only %o out of the backend entry area label",
    (markers) => {
      const payload = explainNode({
        node: { kind: "backend", label: "src", markers, nodeType: "group", path: "src" },
        nodeId: "group:src",
      });

      expect(payload?.role).toBe("Backend structural area");
    },
  );
});

describe("buildNodeExplainPayloadFromContext summary", () => {
  // breaks when: the api/shared else-if chain or the config fallback is reordered
  it.each([
    [{ api: true }, "This area touches the public-facing surface of the repository."],
    [{ shared: true }, "This area is reused across multiple parts of the repository."],
    [
      { config: true },
      "Configuration and runtime setup signals make this area operationally important.",
    ],
  ] as const)("adds the %o summary line", (markers, expected) => {
    const payload = explainNode({
      context: { aiResult: emptyAiResult() },
      node: { markers },
    });

    expect(payload?.summary).toContain(expected);
  });

  it("adds the hotspot line when a scoped hot spot exists", () => {
    const payload = explainNode({
      context: {
        aiResult: emptyAiResult(),
        metrics: makeMetrics({
          hotspotSignals: [{ path: "src/app.ts", score: 7 }] as RepoMetrics["hotspotSignals"],
        }),
      },
    });

    expect(payload?.summary).toContain(
      "Hotspot and dependency-centrality signals suggest this node can amplify change impact.",
    );
  });

  it("falls back to the git-history line when only change coupling matches", () => {
    const payload = explainNode({
      context: {
        aiResult: emptyAiResult(),
        metrics: makeMetrics({
          changeCoupling: [{ commits: 4, fromPath: "src/app.ts", toPath: "src/other.ts" }],
        }),
      },
    });

    expect(payload?.summary).toContain(
      "Recent git history suggests this node changes often or changes alongside nearby files.",
    );
  });

  it("falls back to the framework line when no hotspot or churn signal matches", () => {
    const payload = explainNode({
      context: {
        aiResult: emptyAiResult(),
        metrics: makeMetrics({
          frameworkFacts: [
            { category: "framework", confidence: 0.9, name: "React", sources: ["src/app.ts"] },
          ],
        }),
      },
    });

    expect(payload?.summary).toContain(
      "Framework/runtime hints suggest this area anchors important integration behavior.",
    );
  });

  it("warns about partial dependency evidence when an unresolved import starts here", () => {
    const payload = explainNode({
      context: {
        aiResult: emptyAiResult(),
        metrics: makeMetrics({
          graphReliability: {
            resolvedEdges: 0,
            unresolvedImportSpecifiers: 1,
            unresolvedSamples: [{ fromPath: "src/app.ts", specifier: "missing-pkg" }],
          },
        }),
      },
    });

    expect(payload?.summary).toContain(
      "Some dependency evidence around this node is partial or isolated, so manual verification may help.",
    );
  });

  it("is silent about graph warnings when the node has no edges or unresolved imports", () => {
    const payload = explainNode({ context: { aiResult: emptyAiResult() } });

    expect(payload?.summary).not.toContain(
      "Some dependency evidence around this node is partial or isolated, so manual verification may help.",
    );
  });

  it("reports the scoped path count once more than one path is in scope", () => {
    const payload = explainNode({ node: { nodeType: "group", path: "src" }, nodeId: "group:src" });

    expect(payload?.summary).toContain("The current scope covers 2 meaningful paths.");
  });

  it("does not report a scope count for a single-path file node", () => {
    const payload = explainNode({ context: { aiResult: emptyAiResult() } });

    expect(payload?.summary.join("\n")).not.toContain("The current scope covers");
  });

  it("does not claim shared reuse, config setup, or framework hints for a plain file node", () => {
    const payload = explainNode({ context: { aiResult: emptyAiResult() } });

    expect(payload?.summary).toEqual([
      "app.ts acts as a file with localized architectural importance.",
    ]);
  });

  it("adds the risk summary line for a risk marker without findings", () => {
    const payload = explainNode({
      context: { aiResult: emptyAiResult() },
      node: { markers: { risk: true } },
    });

    expect(payload?.summary).toContain(
      "Risk-related evidence points here, so changes in this area deserve extra review.",
    );
  });

  it("adds the risk summary line for a finding without a risk marker", () => {
    const payload = explainNode({
      context: {
        aiResult: {
          findings: [{ evidence: [{ path: "src/app.ts" }], title: "Risk" }],
          repository_facts: [],
        } as unknown as AIResult,
      },
    });

    expect(payload?.summary).toContain(
      "Risk-related evidence points here, so changes in this area deserve extra review.",
    );
  });

  it("does not add the risk line for a node without risk evidence", () => {
    const payload = explainNode({ context: { aiResult: emptyAiResult() } });

    expect(payload?.summary.join("\n")).not.toContain("Risk-related evidence points here");
  });

  it("adds the hotspot line when only a dependency hotspot matches", () => {
    const payload = explainNode({
      context: {
        aiResult: emptyAiResult(),
        metrics: makeMetrics({
          dependencyHotspots: [{ exports: 1, inbound: 2, outbound: 0, path: "src/app.ts" }],
        }),
      },
    });

    expect(payload?.summary).toContain(
      "Hotspot and dependency-centrality signals suggest this node can amplify change impact.",
    );
  });

  it("falls back to the git-history line when only churn matches", () => {
    const payload = explainNode({
      context: {
        aiResult: emptyAiResult(),
        metrics: makeMetrics({
          churnHotspots: [{ churnScore: 4, commitsInWindow: 7, path: "src/app.ts" }],
        }),
      },
    });

    expect(payload?.summary).toContain(
      "Recent git history suggests this node changes often or changes alongside nearby files.",
    );
  });

  it("warns about partial dependency evidence when the node is orphaned", () => {
    const payload = explainNode({
      context: {
        aiResult: emptyAiResult(),
        metrics: makeMetrics({ orphanModules: ["src/app.ts"] }),
      },
    });

    expect(payload?.summary).toContain(
      "Some dependency evidence around this node is partial or isolated, so manual verification may help.",
    );
  });

  it("adds the repository-fact line for a single-path file with related facts", () => {
    const payload = explainNode({
      context: {
        aiResult: {
          findings: [],
          repository_facts: [{ evidence: [{ path: "src/app.ts" }], title: "Fact" }],
        } as unknown as AIResult,
      },
    });

    expect(payload?.summary).toContain(
      "Repository facts reinforce the structural importance of this node.",
    );
  });

  it("omits the repository-fact line when no fact matches the scope", () => {
    const payload = explainNode({ context: { aiResult: emptyAiResult() } });

    expect(payload?.summary.join("\n")).not.toContain("Repository facts reinforce");
  });

  it("caps the summary at four lines and keeps insertion order", () => {
    const payload = explainNode({
      context: {
        aiResult: emptyAiResult(),
        metrics: makeMetrics({
          graphReliability: {
            resolvedEdges: 0,
            unresolvedImportSpecifiers: 1,
            unresolvedSamples: [{ fromPath: "src/app.ts", specifier: "missing-pkg" }],
          },
          hotspotSignals: [{ path: "src/app.ts", score: 7 }] as RepoMetrics["hotspotSignals"],
        }),
      },
      node: {
        markers: { api: true, config: true, entrypoint: true, risk: true },
      },
    });

    expect(payload?.summary).toEqual([
      "app.ts acts as a file with localized entrypoint significance.",
      "This area includes likely entrypoints, so it influences where execution begins.",
      "Risk-related evidence points here, so changes in this area deserve extra review.",
      "Hotspot and dependency-centrality signals suggest this node can amplify change impact.",
    ]);
  });
});

describe("buildNodeExplainPayloadFromContext confidence", () => {
  // breaks when: the strong-signal threshold drops from 3 to 2
  it("is high when three strong signals agree", () => {
    const payload = explainNode({
      context: { aiResult: emptyAiResult() },
      node: { markers: { api: true, entrypoint: true, risk: true } },
    });

    expect(payload?.confidence).toBe("high");
  });

  it("is medium for a known kind without three strong signals", () => {
    const payload = explainNode({
      context: { aiResult: emptyAiResult() },
      node: { kind: "backend" },
    });

    expect(payload?.confidence).toBe("medium");
  });

  it("is low for an unknown kind with no strong signals", () => {
    const payload = explainNode({
      context: { aiResult: emptyAiResult() },
      node: { kind: "unknown", label: "src", nodeType: "group", path: "src" },
      nodeId: "group:src",
    });

    expect(payload?.confidence).toBe("low");
  });

  it("is medium for an unknown kind with exactly two strong signals", () => {
    const payload = explainNode({
      context: { aiResult: emptyAiResult() },
      node: { kind: "unknown", markers: { entrypoint: true, risk: true } },
    });

    expect(payload?.confidence).toBe("medium");
  });

  // breaks when: a zero-valued count/flag still contributes a strong signal
  it.each([
    ["api count", { stats: { apiCount: 1 } }],
    ["entrypoint count", { stats: { entrypointCount: 1 } }],
    ["a matching finding", { findings: true }],
    ["three source paths", { sourcePaths: true }],
  ] as const)("is high when two markers plus %s agree", (_label, extra) => {
    const payload = explainNode({
      context: { aiResult: confidenceContext(extra) },
      node: {
        kind: "unknown",
        markers: { entrypoint: true, risk: true },
        ...(("stats" in extra ? { stats: extra.stats } : {}) as ExplainNodeOverrides),
      },
    });

    expect(payload?.confidence).toBe("high");
  });

  it.each([
    ["api count", { stats: { apiCount: 0 } }],
    ["entrypoint count", { stats: { entrypointCount: 0 } }],
    ["no matching finding", { findings: false }],
    ["a single source path", { sourcePaths: false }],
  ] as const)("is only medium when two markers agree and %s is empty", (_label, extra) => {
    const payload = explainNode({
      context: { aiResult: confidenceContext(extra) },
      node: {
        kind: "unknown",
        markers: { entrypoint: true, risk: true },
        ...(("stats" in extra ? { stats: extra.stats } : {}) as ExplainNodeOverrides),
      },
    });

    expect(payload?.confidence).toBe("medium");
  });
});

function confidenceContext(extra: {
  findings?: boolean;
  sourcePaths?: boolean;
  stats?: unknown;
}): AIResult {
  if (extra.findings === true) {
    return {
      findings: [{ evidence: [{ path: "src/app.ts" }], title: "Risk" }],
      repository_facts: [],
    } as unknown as AIResult;
  }
  if (extra.sourcePaths === true) {
    return {
      findings: [],
      repository_facts: [
        {
          evidence: [{ path: "src/app.ts" }, { path: "src/one.ts" }, { path: "src/two.ts" }],
          title: "Fact",
        },
      ],
    } as unknown as AIResult;
  }
  return emptyAiResult();
}

describe("buildNodeExplainPayloadFromContext listed collaborators", () => {
  it("orders source paths as scope, then facts, then findings", () => {
    const payload = explainNode({
      context: {
        aiResult: {
          findings: [
            {
              evidence: [{ path: "src/app.ts" }, { path: "src/finding.ts" }],
              title: "Risk",
            },
          ],
          repository_facts: [
            {
              evidence: [{ path: "src/app.ts" }, { path: "src/fact.ts" }],
              title: "Fact",
            },
          ],
        } as unknown as AIResult,
      },
    });

    expect(payload?.sourcePaths).toEqual(["src/app.ts", "src/fact.ts", "src/finding.ts"]);
  });

  it("keeps the first five finding titles in input order", () => {
    const findings = Array.from({ length: 7 }, (_, index) => ({
      evidence: [{ path: "src/app.ts" }],
      title: `Risk ${index + 1}`,
    }));

    const payload = explainNode({
      context: { aiResult: { findings, repository_facts: [] } as unknown as AIResult },
    });

    expect(payload?.relationships.riskTitles).toEqual([
      "Risk 1",
      "Risk 2",
      "Risk 3",
      "Risk 4",
      "Risk 5",
    ]);
  });

  it("keeps the first five fact titles without duplicating the aggregated entry", () => {
    const facts = Array.from({ length: 7 }, (_, index) => ({
      evidence: [{ path: "src/app.ts" }],
      title: `Fact ${index + 1}`,
    }));

    const payload = explainNode({
      context: { aiResult: { findings: [], repository_facts: facts } as unknown as AIResult },
    });

    expect(payload?.relationships.factTitles).toEqual([
      "Fact 1",
      "Fact 2",
      "Fact 3",
      "Fact 4",
      "Fact 5",
    ]);
  });

  it("carries inbound-only and outbound-only edges from the drilldown", () => {
    const payload = buildNodeExplainPayloadFromContext(
      makeContext(),
      null,
      "file:src/app.ts",
      makeDrilldown({
        inspect: {
          ...makeDrilldown().inspect,
          dependsOn: ["src/outbound.ts"],
          usedBy: ["src/inbound.ts"],
        },
      }),
    );

    expect(payload?.relationships.dependsOn).toEqual(["src/outbound.ts"]);
    expect(payload?.relationships.usedBy).toEqual(["src/inbound.ts"]);
  });
});

describe("buildNodeExplainPayload", () => {
  // breaks when: the wrapper stops reading the stored analysis or drops the node lookup
  it("builds from the stored analysis payload and returns null outside the evidence", () => {
    const createdAt = new Date("2024-01-02T00:00:00.000Z");
    const repo = makeRepo(createdAt);

    const payload = buildNodeExplainPayload(repo, "file:src/core/engine.ts");

    expect(payload).not.toBeNull();
    expect(payload?.analysisRef).toEqual({
      analysisId: "analysis-1",
      commitSha: "sha-1",
      createdAt,
    } satisfies AnalysisRef);
    expect(payload?.node.path).toBe("src/core/engine.ts");
    expect(buildNodeExplainPayload(repo, "file:src/not-indexed.ts")).toBeNull();
  });

  it("returns null when the newest analysis carries no stored payload", () => {
    expect(
      buildNodeExplainPayload(makeRepo(new Date(0), null), "file:src/core/engine.ts"),
    ).toBeNull();
  });
});

function emptyAiResult(): AIResult {
  return { findings: [], repository_facts: [] } as unknown as AIResult;
}

function makeRepo(createdAt: Date, resultJson: unknown = fullAiResult()) {
  return {
    analyses: [
      {
        commitSha: "sha-1",
        createdAt,
        id: "analysis-1",
        metricsJson: { ...EMPTY_REPO_METRICS, entrypoints: ["src/core/engine.ts"] },
        resultJson,
      },
    ],
    documents: [],
  } as unknown as RepoWithLatestAnalysisAndDocs;
}

function fullAiResult(): AIResult {
  return aiSchema.parse({
    executive_summary: {
      architecture_style: "Layered",
      purpose: "Analyse repositories",
      stack_details: ["TypeScript"],
    },
    onboarding_guide: { prerequisites: [], setup_steps: [] },
    refactoring_targets: [],
    sections: { api_structure: "", data_flow: "", security_audit: { risks: [], score: 8 } },
  });
}
