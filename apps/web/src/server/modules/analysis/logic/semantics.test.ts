import { describe, expect, it } from "vitest";

import type { RepoMetrics } from "../engine/core/metrics.types";
import { ProjectPolicy } from "../engine/core/project-policy";
import {
  buildGroupKeySet,
  collectGroupsByKind,
  collectSemanticKinds,
  describeGroup,
  filterMeaningfulEntrypoints,
  getGenericGroupPenalty,
  getStrongGroups,
  isLikelyBarrelPath,
  isMeaningfulChildNode,
  isMeaningfulTopLevelNode,
  rankStructureNode,
  SEMANTIC_META,
  shouldKeepStructurePath,
  summarizeGroupImportance,
} from "./semantics";
import { createEmptyGroupEntry, type StructureGroupEntry } from "./structure-shared";

const makeNode = (overrides: Record<string, unknown> = {}) =>
  ({
    kind: "unknown",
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
    score: 0,
    stats: {
      apiCount: 0,
      changeCouplingCount: 0,
      churnCount: 0,
      configCount: 0,
      dependencyHotspotCount: 0,
      entrypointCount: 0,
      frameworkCount: 0,
      graphWarningCount: 0,
      hotspotCount: 0,
      orphanCount: 0,
      pathCount: 0,
      riskCount: 0,
    },
    ...overrides,
  }) as Parameters<typeof rankStructureNode>[0];

type InspectNode = Parameters<typeof isMeaningfulTopLevelNode>[0];

const makeInspectNode = (overrides: Record<string, unknown> = {}): InspectNode =>
  makeNode(overrides);

const stats = (pathCount: number) => ({
  apiCount: 0,
  changeCouplingCount: 0,
  churnCount: 0,
  configCount: 0,
  dependencyHotspotCount: 0,
  entrypointCount: 0,
  frameworkCount: 0,
  graphWarningCount: 0,
  hotspotCount: 0,
  orphanCount: 0,
  pathCount,
  riskCount: 0,
});

const emptyMetrics = (): RepoMetrics =>
  ({
    dependencyHotspots: [],
    orphanModules: [],
  }) as unknown as RepoMetrics;

const groupEntry = (counts: {
  api?: number;
  entrypoint?: number;
  paths?: number;
  risk?: number;
}) => {
  const base = createEmptyGroupEntry();
  return {
    ...base,
    apiPaths: Array.from({ length: counts.api ?? 0 }, (_, index) => `api-${index}`),
    entrypointDetails: Array.from({ length: counts.entrypoint ?? 0 }, (_, index) => ({
      confidence: 1,
      kind: "runtime" as const,
      path: `entry-${index}`,
      reason: "fixture",
    })),
    paths: Array.from({ length: counts.paths ?? 0 }, (_, index) => `path-${index}`),
    riskTitles: Array.from({ length: counts.risk ?? 0 }, (_, index) => `risk-${index}`),
  };
};

const markersOf = (on: {
  api?: boolean;
  config?: boolean;
  entrypoint?: boolean;
  risk?: boolean;
  shared?: boolean;
}) => ({
  api: on.api ?? false,
  config: on.config ?? false,
  entrypoint: on.entrypoint ?? false,
  risk: on.risk ?? false,
  server: false,
  shared: on.shared ?? false,
});

describe("collectSemanticKinds", () => {
  it("passes semantic path kinds through ProjectPolicy", () => {
    const kinds = collectSemanticKinds("src/server/api/routes.ts", new Set());

    expect(kinds).toEqual(["api", "backend"]);
    expect(collectSemanticKinds("client/components/button.tsx", new Set())).toEqual(
      expect.arrayContaining(["frontend"]),
    );
  });

  it("classifies data and config paths", () => {
    expect(collectSemanticKinds("prisma/schema.prisma", new Set())).toEqual(["data", "config"]);
    expect(collectSemanticKinds("src/config/app.config.ts", new Set())).toEqual(["config"]);
  });

  it("classifies core, shared and infrastructure paths", () => {
    expect(collectSemanticKinds("src/engine/core/loop.ts", new Set())).toEqual(["core"]);
    expect(collectSemanticKinds("src/shared/utils/string.ts", new Set())).toEqual(["shared"]);
    expect(collectSemanticKinds("infra/terraform/main.tf", new Set())).toEqual(["infrastructure"]);
  });

  it("returns unknown when no kind matches", () => {
    expect(collectSemanticKinds("random/file.ts", new Set())).toEqual(["unknown"]);
  });

  it("treats an explicit apiPaths entry as api", () => {
    expect(collectSemanticKinds("weird/file.ts", new Set(["weird/file.ts"]))).toEqual(["api"]);
  });

  it("does not leak a kind into an unrelated path", () => {
    const app = collectSemanticKinds("src/app/page.tsx", new Set());
    expect(app).not.toContain("api");
    expect(app).not.toContain("backend");
    expect(app).not.toContain("data");

    const api = collectSemanticKinds("src/api/routes.ts", new Set());
    expect(api).not.toContain("frontend");
    expect(api).not.toContain("shared");
  });
});

describe("describeGroup", () => {
  it("joins group label with semantic kind description", () => {
    expect(describeGroup("src/features", "frontend")).toBe(
      "src / features: UI, app shell or client-facing flow composition.",
    );
  });
});

describe("getGenericGroupPenalty", () => {
  it("applies no penalty for files", () => {
    expect(getGenericGroupPenalty(makeNode({ nodeType: "file", path: "src/app.ts" }))).toBe(0);
  });

  it("raises penalty for a generic group with unknown kind and weak signals", () => {
    const penalty = getGenericGroupPenalty(
      makeNode({
        kind: "unknown",
        markers: {
          api: false,
          config: false,
          entrypoint: false,
          risk: false,
          server: false,
          shared: false,
        },
        path: "src",
        stats: {
          apiCount: 0,
          changeCouplingCount: 0,
          churnCount: 0,
          configCount: 0,
          dependencyHotspotCount: 0,
          entrypointCount: 0,
          frameworkCount: 0,
          graphWarningCount: 0,
          hotspotCount: 0,
          orphanCount: 0,
          pathCount: 1,
          riskCount: 0,
        },
      }),
    );

    expect(penalty).toBeGreaterThan(0);
  });

  it("strong signals and backend-kind lower the penalty (10 − 6 − 2 = 2)", () => {
    const penalty = getGenericGroupPenalty(
      makeNode({
        kind: "backend",
        markers: {
          api: false,
          config: false,
          entrypoint: true,
          risk: false,
          server: false,
          shared: false,
        },
        path: "src",
      }),
    );

    expect(penalty).toBe(2);
  });
});

describe("isLikelyBarrelPath", () => {
  it("recognizes index files and root index files", () => {
    expect(isLikelyBarrelPath("src/index.ts")).toBe(true);
    expect(isLikelyBarrelPath("lib/features/index.jsx")).toBe(true);
    expect(isLikelyBarrelPath("index.js")).toBe(true);
  });

  it("does not treat regular files as barrels", () => {
    expect(isLikelyBarrelPath("src/app.ts")).toBe(false);
    expect(isLikelyBarrelPath("src/my-index.ts")).toBe(false);
    expect(isLikelyBarrelPath("src/index.ts.bak")).toBe(false);
  });
});

describe("buildGroupKeySet", () => {
  it("deduplicates and groups paths via deriveGroupId", () => {
    expect(buildGroupKeySet(["src/app.ts", "src/app.ts", "lib/x.ts"], new Set())).toEqual([
      "src/app.ts",
      "lib/x.ts",
    ]);
  });
});

describe("filterMeaningfulEntrypoints", () => {
  it("discards barrel files when alternatives exist", () => {
    expect(filterMeaningfulEntrypoints(["src/index.ts", "lib/main.ts"])).toEqual(["lib/main.ts"]);
  });

  it("returns original paths when all are barrels", () => {
    expect(filterMeaningfulEntrypoints(["src/index.ts", "lib/index.ts"])).toEqual([
      "src/index.ts",
      "lib/index.ts",
    ]);
  });
});

describe("summarizeGroupImportance", () => {
  it("lists reasons by counters", () => {
    const summary = summarizeGroupImportance({
      apiCount: 1,
      changeCouplingCount: 0,
      churnCount: 1,
      configCount: 0,
      dependencyHotspotCount: 0,
      entrypointCount: 2,
      frameworkCount: 0,
      graphWarningCount: 0,
      groupId: "src/api",
      hotspotCount: 0,
      orphanCount: 0,
      primaryKind: "api",
      riskCount: 0,
      sampleCount: 3,
    });

    expect(summary).toContain("contains likely entrypoints");
    expect(summary).toContain("surfaces public API or route files");
    expect(summary).toContain("shows recent git activity concentration");
  });

  it("returns only describeGroup when there are no reasons", () => {
    const summary = summarizeGroupImportance({
      apiCount: 0,
      changeCouplingCount: 0,
      churnCount: 0,
      configCount: 0,
      dependencyHotspotCount: 0,
      entrypointCount: 0,
      frameworkCount: 0,
      graphWarningCount: 0,
      groupId: "src/api",
      hotspotCount: 0,
      orphanCount: 0,
      primaryKind: "api",
      riskCount: 0,
      sampleCount: 1,
    });

    expect(summary).toBe("src / api: Public API and externally reachable interface paths.");
  });

  it("lists every counter as a reason including orphan and graph warnings", () => {
    const summary = summarizeGroupImportance({
      apiCount: 1,
      changeCouplingCount: 1,
      churnCount: 1,
      configCount: 1,
      dependencyHotspotCount: 1,
      entrypointCount: 1,
      frameworkCount: 1,
      graphWarningCount: 1,
      groupId: "src/api",
      hotspotCount: 1,
      orphanCount: 1,
      primaryKind: "api",
      riskCount: 1,
      sampleCount: 8,
    });

    expect(summary).toContain("contains likely entrypoints");
    expect(summary).toContain("surfaces public API or route files");
    expect(summary).toContain("appears in high-risk or hotspot evidence");
    expect(summary).toContain("shows recent git activity concentration");
    expect(summary).toContain("changes here tend to move with neighboring paths");
    expect(summary).toContain("contains configuration or runtime setup");
    expect(summary).toContain("shows framework or runtime integration signals");
    expect(summary).toContain("contains dependency-central files");
    expect(summary).toContain("includes isolated runtime paths worth reviewing");
    expect(summary).toContain("has partial dependency-resolution evidence");
  });

  it("adds the hotspot reason only when there is no risk signal", () => {
    const summary = summarizeGroupImportance({
      apiCount: 0,
      changeCouplingCount: 0,
      churnCount: 0,
      configCount: 0,
      dependencyHotspotCount: 0,
      entrypointCount: 0,
      frameworkCount: 0,
      graphWarningCount: 0,
      groupId: "src/api",
      hotspotCount: 1,
      orphanCount: 0,
      primaryKind: "api",
      riskCount: 0,
      sampleCount: 0,
    });

    expect(summary).toContain("concentrates hotspot candidates");
  });

  it("reports a large structural area when no counter fires", () => {
    const summary = summarizeGroupImportance({
      apiCount: 0,
      changeCouplingCount: 0,
      churnCount: 0,
      configCount: 0,
      dependencyHotspotCount: 0,
      entrypointCount: 0,
      frameworkCount: 0,
      graphWarningCount: 0,
      groupId: "src/api",
      hotspotCount: 0,
      orphanCount: 0,
      primaryKind: "api",
      riskCount: 0,
      sampleCount: 8,
    });

    expect(summary).toContain("covers a large structural area");
  });
});

describe("shouldKeepStructurePath", () => {
  const signalMap = new Map<
    string,
    Set<"api" | "config" | "entrypoint" | "fact" | "finding" | "hotspot" | "onboarding">
  >();

  it("discards sensitive and ignored paths", () => {
    expect(shouldKeepStructurePath(".env", signalMap, emptyMetrics(), new Set(), new Set())).toBe(
      false,
    );
    expect(
      shouldKeepStructurePath("generated/foo.ts", signalMap, emptyMetrics(), new Set(), new Set()),
    ).toBe(false);
  });

  it("keeps a path with a strong signal", () => {
    signalMap.set("src/app.ts", new Set(["entrypoint"]));

    expect(
      shouldKeepStructurePath("src/app.ts", signalMap, emptyMetrics(), new Set(), new Set()),
    ).toBe(true);
  });

  it("single-segment path without signals fails the threshold", () => {
    signalMap.clear();
    expect(
      shouldKeepStructurePath("other.ts", signalMap, emptyMetrics(), new Set(), new Set()),
    ).toBe(false);
  });

  it("accounts for routeInventory and publicSurfacePaths in scoring", () => {
    const metrics = {
      ...emptyMetrics(),
      routeInventory: { sourceFiles: ["src/api/routes.ts"] },
    } as RepoMetrics;

    expect(
      shouldKeepStructurePath("src/api/routes.ts", signalMap, metrics, new Set(), new Set()),
    ).toBe(true);
  });

  it("discards a path that is ignored but not sensitive", () => {
    expect(
      shouldKeepStructurePath("dist/a.ts", new Map(), emptyMetrics(), new Set(), new Set()),
    ).toBe(false);
  });

  it("keeps or drops a config-signalled path by its low-signal status", () => {
    const configSignal = new Map([["tsconfig.json", new Set(["config"] as const)]]);
    const lowSignal = new Map([["gradlew", new Set(["config"] as const)]]);

    expect(
      shouldKeepStructurePath("tsconfig.json", configSignal, emptyMetrics(), new Set(), new Set()),
    ).toBe(true);
    expect(
      shouldKeepStructurePath("gradlew", lowSignal, emptyMetrics(), new Set(), new Set()),
    ).toBe(false);
  });

  it("discards barrel, docs, test, asset and tooling paths without signals", () => {
    for (const path of [
      "src/features/ui/index.ts",
      "docs/guide.md",
      "src/a.test.ts",
      "assets/logo.svg",
      "scripts/x.ts",
    ]) {
      expect(shouldKeepStructurePath(path, new Map(), emptyMetrics(), new Set(), new Set())).toBe(
        false,
      );
    }
  });

  it("keeps a path reachable through the dependency graph and penalizes a broad group", () => {
    expect(
      shouldKeepStructurePath(
        "src/app.ts",
        new Map(),
        emptyMetrics(),
        new Set(),
        new Set(["src/app.ts"]),
      ),
    ).toBe(true);
  });

  it("adds seed weight for a public surface path", () => {
    const metrics = {
      ...emptyMetrics(),
      documentationInput: { api: { publicSurfacePaths: ["src/app.ts"] } },
    } as unknown as RepoMetrics;

    expect(shouldKeepStructurePath("src/app.ts", new Map(), metrics, new Set(), new Set())).toBe(
      true,
    );
  });

  it("counts a config file as seed weight even when it is not architecture-relevant", () => {
    expect(
      shouldKeepStructurePath(
        "prisma/schema.prisma",
        new Map(),
        emptyMetrics(),
        new Set(),
        new Set(["prisma/schema.prisma"]),
      ),
    ).toBe(true);
  });

  it("drops a low-signal config file used as a graph node", () => {
    expect(
      shouldKeepStructurePath(
        "gradlew",
        new Map(),
        emptyMetrics(),
        new Set(),
        new Set(["gradlew"]),
      ),
    ).toBe(false);
  });
});

describe("rankStructureNode", () => {
  it("rewards groups and meaningful markers", () => {
    const base = rankStructureNode(makeNode());
    const marked = rankStructureNode(
      makeNode({
        kind: "api",
        markers: {
          api: true,
          config: false,
          entrypoint: true,
          risk: true,
          server: false,
          shared: false,
        },
        nodeType: "group",
        score: 10,
      }),
    );

    expect(marked).toBeGreaterThan(base);
  });

  it("rewards a shared marker by three points and lifts the weak-signal penalty", () => {
    const base = rankStructureNode(makeNode());
    const shared = rankStructureNode(
      makeNode({
        markers: {
          api: false,
          config: false,
          entrypoint: false,
          risk: false,
          server: false,
          shared: true,
        },
      }),
    );

    expect(shared).toBe(base + 7);
  });

  it("penalizes a barrel file by eight points", () => {
    const plain = rankStructureNode(makeNode({ nodeType: "file", path: "src/features/foo.ts" }));
    const barrel = rankStructureNode(
      makeNode({ nodeType: "file", path: "src/features/ui/index.ts" }),
    );

    expect(barrel).toBe(plain - 8);
  });

  it("rewards a config marker by four points", () => {
    const baseMarkers = {
      api: false,
      config: false,
      entrypoint: true,
      risk: false,
      server: false,
      shared: false,
    };
    const entry = rankStructureNode(
      makeNode({ kind: "backend", markers: baseMarkers, path: "src/features/foo.ts" }),
    );
    const withConfig = rankStructureNode(
      makeNode({
        kind: "backend",
        markers: { ...baseMarkers, config: true },
        path: "src/features/foo.ts",
      }),
    );

    expect(withConfig).toBe(entry + 4);
  });
});

describe("isMeaningfulTopLevelNode", () => {
  it("generic group with a single path and no markers is not meaningful", () => {
    const generic = makeInspectNode({
      markers: {
        api: false,
        config: false,
        entrypoint: false,
        risk: false,
        server: false,
        shared: false,
      },
      path: "src",
      stats: {
        apiCount: 0,
        changeCouplingCount: 0,
        churnCount: 0,
        configCount: 0,
        dependencyHotspotCount: 0,
        entrypointCount: 0,
        frameworkCount: 0,
        graphWarningCount: 0,
        hotspotCount: 0,
        orphanCount: 0,
        pathCount: 1,
        riskCount: 0,
      },
    });
    expect(isMeaningfulTopLevelNode(generic)).toBe(false);
  });

  it("entrypoint marker makes the node meaningful", () => {
    const node = makeInspectNode({
      markers: {
        api: false,
        config: false,
        entrypoint: true,
        risk: false,
        server: false,
        shared: false,
      },
    });
    expect(isMeaningfulTopLevelNode(node)).toBe(true);
  });

  it("a config marker alone makes a non-generic node meaningful", () => {
    const node = makeInspectNode({
      markers: {
        api: false,
        config: true,
        entrypoint: false,
        risk: false,
        server: false,
        shared: false,
      },
      path: "src/features/foo.ts",
      stats: stats(0),
    });

    expect(isMeaningfulTopLevelNode(node)).toBe(true);
  });

  it("two or more paths make an unmarked node meaningful", () => {
    const node = makeInspectNode({ path: "src/features/foo.ts", stats: stats(2) });

    expect(isMeaningfulTopLevelNode(node)).toBe(true);
  });

  it("falls back to the non-unknown kind for a single unmarked path", () => {
    const known = makeInspectNode({
      kind: "backend",
      path: "src/features/foo.ts",
      stats: stats(1),
    });
    const unknown = makeInspectNode({
      kind: "unknown",
      path: "src/features/foo.ts",
      stats: stats(1),
    });

    expect(isMeaningfulTopLevelNode(known)).toBe(true);
    expect(isMeaningfulTopLevelNode(unknown)).toBe(false);
  });
});

describe("isMeaningfulChildNode", () => {
  it("file-barrel is not meaningful, api file is meaningful", () => {
    expect(
      isMeaningfulChildNode(makeNode({ nodeType: "file", path: "src/features/ui/index.ts" })),
    ).toBe(false);
    expect(
      isMeaningfulChildNode(
        makeNode({
          markers: {
            api: true,
            config: false,
            entrypoint: false,
            risk: false,
            server: false,
            shared: false,
          },
          nodeType: "file",
          path: "src/app.ts",
        }),
      ),
    ).toBe(true);
  });

  it("a non-barrel file is meaningful only when architecture-relevant or api", () => {
    expect(isMeaningfulChildNode(makeNode({ nodeType: "file", path: "src/features/foo.ts" }))).toBe(
      true,
    );
    expect(isMeaningfulChildNode(makeNode({ nodeType: "file", path: "docs/guide.md" }))).toBe(
      false,
    );
  });

  it("a group child is meaningful from any marker, enough paths, or a known kind", () => {
    const markers = {
      api: false,
      config: false,
      entrypoint: true,
      risk: false,
      server: false,
      shared: false,
    };

    expect(isMeaningfulChildNode(makeNode({ markers, nodeType: "group" }))).toBe(true);
    expect(isMeaningfulChildNode(makeNode({ nodeType: "group", stats: stats(2) }))).toBe(true);
    expect(isMeaningfulChildNode(makeNode({ kind: "frontend", nodeType: "group" }))).toBe(true);
    expect(
      isMeaningfulChildNode(makeNode({ kind: "unknown", nodeType: "group", stats: stats(0) })),
    ).toBe(false);
  });
});

describe("collectGroupsByKind", () => {
  it("groups group ids by primary kind", () => {
    const base = createEmptyGroupEntry();
    const groupMap = new Map<string, StructureGroupEntry>([
      ["src", { ...base, semanticCounts: { ...base.semanticCounts, backend: 1 } }],
      ["api", { ...base, semanticCounts: { ...base.semanticCounts, api: 1 } }],
    ]);

    const byKind = collectGroupsByKind(groupMap);

    expect(byKind.get("backend")).toEqual(["src"]);
    expect(byKind.get("api")).toEqual(["api"]);
  });
});

describe("getStrongGroups", () => {
  it("sorts by scoring and truncates by limit", () => {
    const base = createEmptyGroupEntry();
    const groupMap = new Map<string, StructureGroupEntry>([
      ["weak", base],
      ["strong", { ...base, paths: ["a.ts", "b.ts"], riskTitles: ["r1"] }],
    ]);

    const result = getStrongGroups(["weak", "strong"], groupMap, 1);

    expect(result).toEqual(["strong"]);
  });

  it("scores groups missing from the map as zero", () => {
    const result = getStrongGroups(["ghost-a", "ghost-b"], new Map(), 5);

    expect(result).toEqual(["ghost-a", "ghost-b"]);
  });

  it("returns an empty list when the group list is undefined", () => {
    expect(getStrongGroups(undefined, new Map(), 5)).toEqual([]);
  });
});

describe("ProjectPolicy integration", () => {
  it("deriveGroupId handles obvious cases", () => {
    expect(ProjectPolicy.deriveGroupId("api/routes.ts")).toBe("api");
    expect(ProjectPolicy.deriveGroupId("g0/a.ts")).toBe("g0");
    expect(ProjectPolicy.deriveGroupId(".env")).toBe(".env");
  });
});

describe("SEMANTIC_META", () => {
  it("publishes the label and description shown for every semantic kind", () => {
    expect(SEMANTIC_META).toEqual({
      api: { description: "Public API and externally reachable interface paths.", label: "API" },
      backend: {
        description: "Backend runtime, orchestration, services or server-side logic.",
        label: "Backend",
      },
      config: {
        description: "Configuration, environment or runtime setup surface.",
        label: "Config",
      },
      core: {
        description: "Core domain or engine logic that anchors important behavior.",
        label: "Core",
      },
      data: {
        description: "Persistence, schema, migrations or data-access concerns.",
        label: "Data",
      },
      frontend: {
        description: "UI, app shell or client-facing flow composition.",
        label: "Frontend",
      },
      infrastructure: {
        description: "Adapters and infrastructure integrations around the main runtime.",
        label: "Infrastructure",
      },
      ml: {
        description: "Machine learning models, training pipelines, datasets or inference logic.",
        label: "Machine Learning",
      },
      mobile: {
        description: "Mobile-specific application code, platform assets or cross-platform flows.",
        label: "Mobile",
      },
      shared: {
        description: "Cross-cutting shared primitives reused across the codebase.",
        label: "Shared",
      },
      unknown: {
        description: "A structural area without a stronger semantic signal yet.",
        label: "Module",
      },
    });
  });
});

describe("getGenericGroupPenalty weights", () => {
  const penalty = (kind: string, pathCount: number) =>
    getGenericGroupPenalty(makeNode({ kind, path: "src", stats: stats(pathCount) }));

  // breaks when: the unknown premium, weak-signal premium, strong-signal rebate or
  // core/backend/api rebate changes value or direction.
  it("charges the unknown premium and the core/backend/api rebate exactly", () => {
    expect(penalty("unknown", 3)).toBe(20);
    expect(penalty("frontend", 3)).toBe(14);
    expect(penalty("core", 3)).toBe(12);
    expect(penalty("backend", 3)).toBe(12);
    expect(penalty("api", 3)).toBe(12);
  });

  it("charges the small-area premium only below three paths", () => {
    expect(penalty("unknown", 2)).toBe(26);
    expect(penalty("unknown", 3)).toBe(20);
  });
});

describe("summarizeGroupImportance precedence", () => {
  it("omits the hotspot reason when risk already fires and the area reason when reasons exist", () => {
    const summary = summarizeGroupImportance({
      apiCount: 0,
      changeCouplingCount: 0,
      churnCount: 0,
      configCount: 0,
      dependencyHotspotCount: 0,
      entrypointCount: 1,
      frameworkCount: 0,
      graphWarningCount: 0,
      groupId: "src/api",
      hotspotCount: 1,
      orphanCount: 0,
      primaryKind: "api",
      riskCount: 1,
      sampleCount: 8,
    });

    expect(summary).not.toContain("concentrates hotspot candidates");
    expect(summary).not.toContain("covers a large structural area");
  });

  it("formats the summary sentence exactly", () => {
    const summary = summarizeGroupImportance({
      apiCount: 0,
      changeCouplingCount: 0,
      churnCount: 0,
      configCount: 0,
      dependencyHotspotCount: 0,
      entrypointCount: 1,
      frameworkCount: 0,
      graphWarningCount: 0,
      groupId: "src/api",
      hotspotCount: 0,
      orphanCount: 0,
      primaryKind: "api",
      riskCount: 0,
      sampleCount: 1,
    });

    expect(summary).toBe(
      "src / api: Public API and externally reachable interface paths. This area contains likely entrypoints.",
    );
  });
});

describe("shouldKeepStructurePath seed weights", () => {
  it("keeps a public-surface path through the public-surface weight alone", () => {
    const metrics = {
      ...emptyMetrics(),
      documentationInput: { api: { publicSurfacePaths: ["perf/foo.bench.ts"] } },
    } as unknown as RepoMetrics;

    expect(
      shouldKeepStructurePath("perf/foo.bench.ts", new Map(), metrics, new Set(), new Set()),
    ).toBe(true);
    expect(
      shouldKeepStructurePath("perf/foo.bench.ts", new Map(), emptyMetrics(), new Set(), new Set()),
    ).toBe(false);
  });

  it("keeps a route-inventory path through the route weight alone", () => {
    const metrics = {
      ...emptyMetrics(),
      routeInventory: { sourceFiles: ["perf/foo.bench.ts"] },
    } as unknown as RepoMetrics;

    expect(
      shouldKeepStructurePath("perf/foo.bench.ts", new Map(), metrics, new Set(), new Set()),
    ).toBe(true);
    expect(
      shouldKeepStructurePath("perf/foo.bench.ts", new Map(), emptyMetrics(), new Set(), new Set()),
    ).toBe(false);
  });

  it("keeps an api path that is not architecture-relevant", () => {
    expect(
      shouldKeepStructurePath(
        "bench/api/route.ts",
        new Map(),
        emptyMetrics(),
        new Set(),
        new Set(),
      ),
    ).toBe(true);
  });

  it("keeps an architecture-relevant path that is not an entrypoint or api", () => {
    expect(
      shouldKeepStructurePath("misc/thing.ts", new Map(), emptyMetrics(), new Set(), new Set()),
    ).toBe(true);
  });

  it("keeps an entrypoint that only clears the threshold with its entrypoint weight", () => {
    expect(
      shouldKeepStructurePath("main.ts", new Map(), emptyMetrics(), new Set(), new Set()),
    ).toBe(true);
  });

  it("keeps a config path only when the config weight lifts it over the threshold", () => {
    expect(
      shouldKeepStructurePath(
        "other/package.json",
        new Map(),
        emptyMetrics(),
        new Set(),
        new Set(["other/package.json"]),
      ),
    ).toBe(true);
    expect(
      shouldKeepStructurePath(
        "other/package.json",
        new Map(),
        emptyMetrics(),
        new Set(),
        new Set(),
      ),
    ).toBe(false);
  });

  it("penalizes a broad generic group but keeps a narrow one", () => {
    expect(
      shouldKeepStructurePath(
        "other/bench.ts",
        new Map(),
        emptyMetrics(),
        new Set(),
        new Set(["other/bench.ts"]),
      ),
    ).toBe(false);
    expect(
      shouldKeepStructurePath(
        "misc/bench.ts",
        new Map(),
        emptyMetrics(),
        new Set(),
        new Set(["misc/bench.ts"]),
      ),
    ).toBe(true);
  });

  it("discards a sensitive path that would otherwise clear the threshold", () => {
    expect(
      shouldKeepStructurePath("src/keys/app.ts", new Map(), emptyMetrics(), new Set(), new Set()),
    ).toBe(false);
  });

  it("discards an ignored path that would otherwise clear the threshold", () => {
    expect(
      shouldKeepStructurePath("coverage/app.ts", new Map(), emptyMetrics(), new Set(), new Set()),
    ).toBe(false);
  });

  it("keeps a path for each strong signal even when its file type is filtered", () => {
    for (const signal of [
      "entrypoint",
      "api",
      "hotspot",
      "finding",
      "fact",
      "onboarding",
    ] as const) {
      const signalMap = new Map([["docs/guide.md", new Set([signal])]]);
      expect(
        shouldKeepStructurePath("docs/guide.md", signalMap, emptyMetrics(), new Set(), new Set()),
      ).toBe(true);
    }
  });

  it("drops docs, generated, test, asset and tooling paths that only clear the score threshold", () => {
    const metrics = {
      ...emptyMetrics(),
      routeInventory: { sourceFiles: ["src/a.test.ts", "src/assets/logo.svg"] },
    } as unknown as RepoMetrics;
    const noSignals = new Map();

    expect(
      shouldKeepStructurePath(
        "docs/guide.md",
        noSignals,
        emptyMetrics(),
        new Set(),
        new Set(["docs/guide.md"]),
      ),
    ).toBe(false);
    expect(
      shouldKeepStructurePath(
        "generated/foo.ts",
        noSignals,
        emptyMetrics(),
        new Set(),
        new Set(["generated/foo.ts"]),
      ),
    ).toBe(false);
    expect(
      shouldKeepStructurePath(
        "src/a.test.ts",
        noSignals,
        metrics,
        new Set(),
        new Set(["src/a.test.ts"]),
      ),
    ).toBe(false);
    expect(
      shouldKeepStructurePath(
        "src/assets/logo.svg",
        noSignals,
        metrics,
        new Set(),
        new Set(["src/assets/logo.svg"]),
      ),
    ).toBe(false);
    expect(
      shouldKeepStructurePath(
        "scripts/x.ts",
        noSignals,
        emptyMetrics(),
        new Set(),
        new Set(["scripts/x.ts"]),
      ),
    ).toBe(false);
  });
});

describe("rankStructureNode weights", () => {
  const fileNode = (overrides: Record<string, unknown> = {}) =>
    makeNode({ nodeType: "file", path: "src/features/foo", ...overrides });

  it("awards the group bonus exactly six points", () => {
    const markers = markersOf({ entrypoint: true });

    expect(
      rankStructureNode(
        makeNode({ kind: "backend", markers, nodeType: "group", path: "src/features/foo" }),
      ),
    ).toBe(20);
    expect(rankStructureNode(fileNode({ kind: "backend", markers }))).toBe(14);
  });

  it("awards entrypoint twelve, api ten, risk eight and a known kind two", () => {
    expect(rankStructureNode(fileNode({ kind: "backend" }))).toBe(2);
    expect(rankStructureNode(fileNode({ kind: "unknown" }))).toBe(0);
    expect(
      rankStructureNode(fileNode({ kind: "backend", markers: markersOf({ entrypoint: true }) })),
    ).toBe(14);
    expect(
      rankStructureNode(fileNode({ kind: "backend", markers: markersOf({ api: true }) })),
    ).toBe(12);
    expect(
      rankStructureNode(fileNode({ kind: "backend", markers: markersOf({ risk: true }) })),
    ).toBe(10);
  });

  it("applies the barrel penalty only to files", () => {
    expect(
      rankStructureNode(
        makeNode({ kind: "backend", nodeType: "group", path: "src/features/ui/index.ts" }),
      ),
    ).toBe(0);
  });
});

describe("isMeaningfulTopLevelNode broad group guard", () => {
  it("drops a broad generic group with two paths but no markers or known kind", () => {
    expect(isMeaningfulTopLevelNode(makeInspectNode({ path: "src", stats: stats(2) }))).toBe(false);
  });

  it("keeps a broad generic group with three paths through the path-count rule", () => {
    expect(isMeaningfulTopLevelNode(makeInspectNode({ path: "src", stats: stats(3) }))).toBe(true);
  });
});

describe("isMeaningfulChildNode file marker chain", () => {
  const fileNode = (markers: ReturnType<typeof markersOf>) =>
    makeNode({ markers, nodeType: "file", path: "bench/fixture.bin", stats: stats(0) });

  it("keeps a file for each individual marker", () => {
    expect(isMeaningfulChildNode(fileNode(markersOf({ entrypoint: true })))).toBe(true);
    expect(isMeaningfulChildNode(fileNode(markersOf({ api: true })))).toBe(true);
    expect(isMeaningfulChildNode(fileNode(markersOf({ risk: true })))).toBe(true);
    expect(isMeaningfulChildNode(fileNode(markersOf({ config: true })))).toBe(true);
  });

  it("drops an unmarked file that is neither architecture-relevant nor api", () => {
    expect(isMeaningfulChildNode(fileNode(markersOf({})))).toBe(false);
  });
});

describe("getStrongGroups signal weights", () => {
  // z carries the weighted signal, a carries the plain paths baseline.
  // Both array orders put z on each side of the comparator.
  const bothOrders = (
    weighted: ReturnType<typeof groupEntry>,
    baseline: ReturnType<typeof groupEntry>,
  ) => {
    const forward = getStrongGroups(
      ["z", "a"],
      new Map([
        ["z", weighted],
        ["a", baseline],
      ]),
      2,
    );
    const reverse = getStrongGroups(
      ["a", "z"],
      new Map([
        ["a", baseline],
        ["z", weighted],
      ]),
      2,
    );

    return [forward, reverse];
  };

  it("weighs entrypoints at four points each", () => {
    const [forward, reverse] = bothOrders(groupEntry({ entrypoint: 1 }), groupEntry({ paths: 3 }));

    expect(forward).toEqual(["z", "a"]);
    expect(reverse).toEqual(["z", "a"]);
  });

  it("weighs api paths at three points each", () => {
    const [forward, reverse] = bothOrders(groupEntry({ api: 1 }), groupEntry({ paths: 2 }));

    expect(forward).toEqual(["z", "a"]);
    expect(reverse).toEqual(["z", "a"]);
  });

  it("weighs risk titles at two points each", () => {
    const [forward, reverse] = bothOrders(groupEntry({ risk: 1 }), groupEntry({ paths: 1 }));

    expect(forward).toEqual(["z", "a"]);
    expect(reverse).toEqual(["z", "a"]);
  });

  it("weighs plain paths at one point each", () => {
    const [forward, reverse] = bothOrders(groupEntry({ paths: 2 }), groupEntry({ paths: 1 }));

    expect(forward).toEqual(["z", "a"]);
    expect(reverse).toEqual(["z", "a"]);
  });
});
