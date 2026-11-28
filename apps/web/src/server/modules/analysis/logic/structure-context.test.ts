import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

import { appLogger } from "@/server/core/app-logger";

import type { RepoSnapshot } from "../analysis.repository";
import { type AIResult, aiSchema } from "../engine/core/analysis-result.schemas";
import { EMPTY_REPO_METRICS } from "../engine/core/metrics.schemas";
import type { RepoMetrics } from "../engine/core/metrics.types";
import {
  aggregateEntryForPaths,
  buildBreadcrumbs,
  buildStructureContext,
  collectNodeScopePaths,
} from "./structure-context";
import type { StructureContext } from "./structure-shared";

const makeMetrics = (overrides: Partial<RepoMetrics> = {}): RepoMetrics =>
  ({
    dependencyHotspots: [],
    orphanModules: [],
    ...overrides,
  }) as unknown as RepoMetrics;

const makeContext = (overrides: Partial<StructureContext> = {}): StructureContext =>
  ({
    aiResult: {
      findings: [{ evidence: [{ path: "src/app.ts" }], title: "Risk A" }],
      repository_facts: [{ evidence: [{ path: "src/app.ts" }], title: "Fact A" }],
    } as unknown as AIResult,
    allInterestingPaths: ["src/app.ts", "src/routes.ts", "src/features/x.ts", "api/v1/users.ts"],
    apiPaths: new Set(["src/routes.ts"]),
    docInput: { api: { publicSurfacePaths: ["src/app.ts"] } },
    groupMap: new Map(),
    meaningfulEntrypoints: ["src/app.ts"],
    metrics: makeMetrics({
      entrypointDetails: [{ confidence: 86, kind: "runtime", path: "src/app.ts", reason: "main" }],
      frameworkFacts: [
        { category: "framework", confidence: 0.9, name: "React", sources: ["src/app.ts"] },
      ],
      graphPreviewEdges: [{ fromPath: "src/app.ts", toPath: "src/features/x.ts", weight: 2 }],
    }),
    normalizedConfigInventory: ["src/routes.ts"],
    rawTopLevelEdges: [],
    signalMap: new Map(),
    ...overrides,
  }) as unknown as StructureContext;

describe("buildBreadcrumbs", () => {
  it("builds a chain down to the file node for a file", () => {
    expect(buildBreadcrumbs("file", "src/features/ui/button.tsx")).toEqual([
      expect.objectContaining({ id: "group:src", nodeType: "group", path: "src" }),
      expect.objectContaining({
        id: "group:src/features",
        nodeType: "group",
        path: "src/features",
      }),
      expect.objectContaining({
        id: "group:src/features/ui",
        nodeType: "group",
        path: "src/features/ui",
      }),
      expect.objectContaining({
        id: "file:src/features/ui/button.tsx",
        label: "button.tsx",
        nodeType: "file",
      }),
    ]);
  });

  it("appends a final group node for a group", () => {
    const crumbs = buildBreadcrumbs("group", "src/features");

    expect(crumbs.at(-1)).toEqual(
      expect.objectContaining({ id: "group:src/features", nodeType: "group" }),
    );
    expect(crumbs).toHaveLength(2);
  });

  it("root path yields a single node", () => {
    const crumbs = buildBreadcrumbs("file", "app.ts");

    expect(crumbs).toEqual([
      expect.objectContaining({ id: "file:app.ts", label: "app.ts", nodeType: "file" }),
    ]);
  });

  // `NodeContextOutputSchema` requires `nodeType` on every breadcrumb, so each path must emit one of the two literals
  it.each([
    ["file", "src/features/ui/button.tsx"],
    ["file", "app.ts"],
    ["group", "src/features"],
    ["group", "src"],
  ] as const)("always stamps nodeType on every crumb for %s %s", (nodeType, path) => {
    const crumbs = buildBreadcrumbs(nodeType, path);

    expect(crumbs.length).toBeGreaterThan(0);
    for (const crumb of crumbs) {
      expect(["file", "group"]).toContain(crumb.nodeType);
    }
    // Only the final crumb may be a file; everything above it is a group.
    expect(crumbs.slice(0, -1).every((crumb) => crumb.nodeType === "group")).toBe(true);
    expect(crumbs.at(-1)?.nodeType).toBe(nodeType);
  });

  // Only inputs `pathe.normalize` collapses to "/" hit the early return, and it emits zero crumbs rather than a crumb missing the required `nodeType`
  it.each(["/", "//", "///"])("returns no crumbs at all for the root path %o", (path) => {
    expect(buildBreadcrumbs("file", path)).toEqual([]);
    expect(buildBreadcrumbs("group", path)).toEqual([]);
  });
});

describe("collectNodeScopePaths", () => {
  const context = makeContext();

  it("returns the path for a file only when it is interesting", () => {
    expect(collectNodeScopePaths(context, "file", "src/app.ts")).toEqual(["src/app.ts"]);
    expect(collectNodeScopePaths(context, "file", "src/other.ts")).toEqual([]);
  });

  it("filters interesting paths within scope for a group", () => {
    expect(collectNodeScopePaths(context, "group", "src")).toEqual([
      "src/app.ts",
      "src/routes.ts",
      "src/features/x.ts",
    ]);
    expect(collectNodeScopePaths(context, "group", "api")).toEqual(["api/v1/users.ts"]);
  });
});

function makeAiResult(overrides: { findings?: unknown[]; facts?: unknown[] } = {}): AIResult {
  return aiSchema.parse({
    executive_summary: {
      architecture_style: "Layered",
      purpose: "Analyse repositories",
      stack_details: ["TypeScript"],
    },
    onboarding_guide: { prerequisites: [], setup_steps: [] },
    refactoring_targets: [],
    sections: { api_structure: "", data_flow: "", security_audit: { risks: [], score: 8 } },
    ...(overrides.findings == null ? {} : { findings: overrides.findings }),
    ...(overrides.facts == null ? {} : { repository_facts: overrides.facts }),
  });
}

const findingAt = (path: string, title = "Deep nesting") => ({
  category: "maintainability",
  confidence: 80,
  evidence: [{ path }],
  id: `finding-${title}`,
  score: 70,
  severity: "HIGH",
  suggestedNextChange: "Split the function",
  summary: "A function is deeply nested",
  title,
  whyItMatters: "It is hard to follow",
});

const factAt = (path: string, title = "REST API") => ({
  category: "architecture",
  confidence: "high",
  detail: "Routes are declared in this file",
  evidence: [{ path }],
  id: `fact-${title}`,
  title,
});

function makeRepo(resultJson: unknown, metricsJson: unknown): RepoSnapshot {
  return {
    analyses: [{ commitSha: "sha-1", id: "analysis-1", metricsJson, resultJson }],
  } as unknown as RepoSnapshot;
}

const FULL_METRICS = {
  ...EMPTY_REPO_METRICS,
  configInventory: ["package.json"],
  entrypointDetails: [
    { confidence: 86, kind: "runtime", path: "src/core/engine.ts", reason: "main" },
    { confidence: 70, kind: "library", path: "src/core/services/index.ts", reason: "barrel" },
  ],
  entrypoints: ["src/server.ts", "src/core/index.ts"],
  frameworkFacts: [
    { category: "framework", confidence: 0.9, name: "React", sources: ["src/core/engine.ts"] },
  ],
  graphPreviewEdges: [{ fromPath: "src/core/engine.ts", toPath: "src/core/helpers.ts", weight: 2 }],
  hotspotFiles: ["src/core/hotspot.ts"],
  routeInventory: {
    estimatedOperations: 1,
    frameworks: [],
    httpRoutes: [],
    rpcProcedures: 0,
    source: "extracted",
    sourceFiles: ["src/api/users.ts"],
  },
};

describe("buildStructureContext", () => {
  it("returns null when the newest analysis carries no stored payload", () => {
    expect(buildStructureContext(makeRepo(null, null))).toBeNull();
    expect(buildStructureContext({ analyses: [] } as unknown as RepoSnapshot)).toBeNull();
  });

  it("returns null when the stored result JSON no longer satisfies the AI schema", () => {
    const repo = makeRepo({ not: "a result" }, FULL_METRICS);

    expect(buildStructureContext(repo)).toBeNull();
    expect(appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ id: "analysis-1", msg: "Zod mismatch" }),
    );
  });

  it("falls back to empty metrics when the stored metrics JSON is invalid", () => {
    const repo = makeRepo(makeAiResult({ findings: [findingAt("src/core/engine.ts")] }), {
      fileCount: "not-a-number",
    });

    const context = buildStructureContext(repo);

    expect(context).not.toBeNull();
    expect(context?.metrics.fileCount).toBe(0);
    expect(context?.normalizedConfigInventory).toEqual([]);
    expect(context?.allInterestingPaths).toEqual(["src/core/engine.ts"]);
    expect(appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "analysis-1",
        msg: "metricsJson failed validation; falling back to empty metrics",
      }),
    );
  });

  it("assembles the interesting paths, api surface, groups and signals from every source", () => {
    const repo = makeRepo(
      makeAiResult({
        facts: [factAt("src/api/users.ts")],
        findings: [findingAt("src/core/engine.ts")],
      }),
      FULL_METRICS,
    );

    const context = buildStructureContext(repo);

    expect(context).not.toBeNull();
    expect(context?.allInterestingPaths).toEqual([
      "src/server.ts",
      "src/api/users.ts",
      "src/core/hotspot.ts",
      "package.json",
      "src/core/engine.ts",
    ]);
    expect([...(context?.apiPaths ?? [])]).toEqual(["src/api/users.ts"]);
    expect(context?.meaningfulEntrypoints).toEqual(["src/server.ts"]);
    expect(context?.normalizedConfigInventory).toEqual(["package.json"]);
    expect(context?.docInput).toBeNull();
  });

  it("keeps only meaningful entrypoint details, dropping barrels", () => {
    const repo = makeRepo(makeAiResult(), FULL_METRICS);

    const context = buildStructureContext(repo);

    expect(context?.groupMap.get("src/core/engine.ts")?.entrypointDetails).toEqual([
      { confidence: 86, kind: "runtime", path: "src/core/engine.ts", reason: "main" },
    ]);
    expect(context?.groupMap.has("src/core/services")).toBe(false);
  });

  it("lists each group path once when a file is both evidence and an entrypoint", () => {
    const repo = makeRepo(
      makeAiResult({ findings: [findingAt("src/core/engine.ts", "Deep nesting")] }),
      FULL_METRICS,
    );

    const context = buildStructureContext(repo);

    expect(context?.groupMap.get("src/core/engine.ts")?.paths).toEqual(["src/core/engine.ts"]);
  });

  it("stamps api/config/risk evidence onto the groups that own it", () => {
    const repo = makeRepo(
      makeAiResult({
        facts: [factAt("src/api/users.ts")],
        findings: [findingAt("src/core/engine.ts", "Deep nesting")],
      }),
      FULL_METRICS,
    );

    const context = buildStructureContext(repo);
    const engine = context?.groupMap.get("src/core/engine.ts");
    const users = context?.groupMap.get("src/api/users.ts");
    const hotspot = context?.groupMap.get("src/core/hotspot.ts");
    const manifest = context?.groupMap.get("package.json");

    expect(engine?.riskTitles).toEqual(["Deep nesting"]);
    expect(engine?.frameworkNames).toEqual(["React"]);
    expect(engine?.graphNeighborPaths).toEqual(["src/core/helpers.ts"]);
    expect(users?.apiPaths).toEqual(["src/api/users.ts"]);
    expect(users?.factTitles).toEqual(["REST API"]);
    expect(users?.semanticCounts.api).toBeGreaterThan(0);
    expect(hotspot?.paths).toEqual(["src/core/hotspot.ts"]);
    expect(manifest?.configPaths).toEqual(["package.json"]);
    expect(manifest?.semanticCounts.config).toBe(1);
    expect(context?.signalMap.get("src/core/engine.ts")).toEqual(new Set(["finding"]));
    expect(context?.signalMap.get("package.json")).toEqual(new Set(["config"]));
  });

  it("carries a documentation public surface path into the api map and group entry", () => {
    const documentationInput = {
      api: { publicSurfacePaths: ["src/api/public.ts"] },
      architecture: { dependencyCycles: [], modules: [] },
      sections: {
        onboarding: { body: { apiPaths: [], configPaths: [], firstLookPaths: [], riskPaths: [] } },
        overview: { body: { primaryModules: [] } },
      },
    };
    const repo = makeRepo(makeAiResult(), {
      ...FULL_METRICS,
      documentationInput,
    });

    const context = buildStructureContext(repo);

    expect(context?.allInterestingPaths).toContain("src/api/public.ts");
    expect(context?.apiPaths.has("src/api/public.ts")).toBe(true);
    expect(context?.groupMap.get("src/api/public.ts")?.publicSurfacePaths).toEqual([
      "src/api/public.ts",
    ]);
  });

  it("adds onboarding paths from every section bucket to the signal map", () => {
    const documentationInput = {
      api: { publicSurfacePaths: [] },
      architecture: { dependencyCycles: [], modules: [] },
      sections: {
        onboarding: {
          body: {
            apiPaths: ["src/api/onboarding-api.ts"],
            configPaths: ["tsconfig.onboarding.json"],
            firstLookPaths: ["src/onboarding.ts"],
            riskPaths: ["src/risky.ts"],
          },
        },
        overview: { body: { primaryModules: [] } },
      },
    };
    const repo = makeRepo(makeAiResult(), {
      ...FULL_METRICS,
      documentationInput,
    });

    const context = buildStructureContext(repo);

    for (const path of [
      "src/api/onboarding-api.ts",
      "tsconfig.onboarding.json",
      "src/onboarding.ts",
      "src/risky.ts",
    ]) {
      expect(context?.signalMap.get(path)).toEqual(new Set(["onboarding"]));
    }
  });

  it("derives the top-level graph edges from the same groups, capped at 24", () => {
    const repo = makeRepo(makeAiResult(), FULL_METRICS);

    const context = buildStructureContext(repo);

    expect(context?.rawTopLevelEdges).toContainEqual({
      id: "src/core/engine.ts-src/core/helpers.ts-focus",
      relation: "focus",
      source: "src/core/engine.ts",
      target: "src/core/helpers.ts",
      weight: 2,
    });
    expect((context?.rawTopLevelEdges.length ?? 0) <= 24).toBe(true);
  });
});

describe("aggregateEntryForPaths", () => {
  it("aggregates paths, signals, metrics and facts into a group entry", () => {
    const entry = aggregateEntryForPaths(
      ["src/app.ts", "src/routes.ts", "src/app.ts"],
      makeContext(),
    );

    expect(entry.paths).toEqual(["src/app.ts", "src/routes.ts"]);
    expect(entry.apiPaths).toEqual(["src/routes.ts"]);
    expect(entry.configPaths).toEqual(["src/routes.ts"]);
    expect(entry.publicSurfacePaths).toEqual(["src/app.ts"]);
    expect(entry.apiPaths.length).toBe(1);
    expect(entry.entrypointDetails).toEqual([
      { confidence: 86, kind: "runtime", path: "src/app.ts", reason: "main" },
    ]);
    expect(entry.riskTitles).toEqual(["Risk A"]);
    expect(entry.factTitles).toEqual(["Fact A"]);
    expect(entry.frameworkNames).toEqual(["React"]);
    expect(entry.graphNeighborPaths).toEqual(["src/features/x.ts"]);
    expect(
      Object.values(entry.semanticCounts).reduce((sum, count) => sum + count, 0),
    ).toBeGreaterThan(0);
  });

  it("does not add signals for paths outside scope", () => {
    const entry = aggregateEntryForPaths(["zzz/unrelated.ts"], makeContext());

    expect(entry.paths).toEqual(["zzz/unrelated.ts"]);
    expect(entry.apiPaths).toEqual([]);
    expect(entry.riskTitles).toEqual([]);
    expect(entry.frameworkNames).toEqual([]);
  });
});
