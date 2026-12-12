import { describe, expect, it } from "vitest";

import type {
  DependencyGraphEvidence,
  HotspotSignal,
  ModuleRef,
  RepositoryEvidence,
  RouteInventory,
  SymbolRef,
} from "../core/discovery.types";
import { VALID_REPO_METRICS } from "../core/metrics.fixtures";
import type { RepoMetrics } from "../core/metrics.types";
import { buildDocumentationContext } from "./documentation-input-context";
import { buildDocumentationSections } from "./documentation-input-sections";

const EMPTY_GRAPH: DependencyGraphEvidence = {
  edges: [],
  resolvedEdges: 0,
  unresolvedImportSpecifiers: 0,
  unresolvedSamples: [],
};

function makeHotspot(path: string, score: number): HotspotSignal {
  return {
    categories: ["runtime-source"],
    churnScore: 1,
    complexity: 10,
    confidence: 80,
    inbound: 2,
    outbound: 1,
    path,
    score,
    source: "risk-model",
  };
}

function makeModule(path: string): ModuleRef {
  return {
    apiSurface: 1,
    categories: ["runtime-source"],
    entrypointHints: [],
    exports: 1,
    frameworkHints: [],
    imports: [],
    parseTier: "typescript-ast",
    path,
    routeCount: 0,
    symbols: [],
  };
}

function makeSymbol(path: string): SymbolRef {
  return { confidence: 80, exported: true, kind: "function", name: "handler", path };
}

function makeRouteInventory(overrides: Partial<RouteInventory> = {}): RouteInventory {
  return {
    estimatedOperations: 0,
    frameworks: [],
    httpRoutes: [],
    rpcProcedures: 0,
    source: "extracted",
    sourceFiles: [],
    ...overrides,
  };
}

function makeEvidence(overrides: Partial<RepositoryEvidence> = {}): RepositoryEvidence {
  return {
    configs: [],
    dependencyCycles: [],
    dependencyGraph: EMPTY_GRAPH,
    entrypoints: [],
    fileCategoryBreakdown: [],
    frameworkFacts: [],
    hotspotSignals: [],
    modules: [],
    orphanModules: [],
    publicSurface: [],
    routeInventory: makeRouteInventory(),
    routes: [],
    symbols: [],
    ...overrides,
  };
}

function makeMetrics(overrides: Partial<RepoMetrics> = {}): RepoMetrics {
  return { ...(VALID_REPO_METRICS as unknown as RepoMetrics), ...overrides };
}

function buildSections(evidence: RepositoryEvidence, metrics: RepoMetrics) {
  return buildDocumentationSections(
    evidence,
    metrics,
    buildDocumentationContext(evidence, metrics),
  );
}

describe("buildDocumentationSections", () => {
  it("builds all five sections from an empty repository", () => {
    const sections = buildSections(makeEvidence(), makeMetrics({ techStack: [] }));

    expect(Object.keys(sections)).toEqual([
      "api_reference",
      "architecture",
      "onboarding",
      "overview",
      "risks",
    ]);

    expect(sections.overview.body).toEqual({
      configFiles: [],
      primaryEntrypoints: [],
      primaryModules: [],
      repositoryKind: "unknown",
      stackProfile: [],
    });
    expect(sections.overview.confidence).toBe(60);
    expect(sections.overview.summary).toEqual([
      "Repository kind inferred as unknown.",
      "Stack profile is only partially known.",
      "Primary entrypoints are only partially known.",
    ]);
    expect(sections.overview.unknowns).toHaveLength(3);

    expect(sections.architecture.confidence).toBe(62);
    expect(sections.architecture.summary).toEqual([
      "Primary runtime module boundaries are only partially known.",
      "No dependency cycles were detected in the analyzed graph.",
      "Resolved dependency edges: 0.",
    ]);
    expect(sections.architecture.unknowns).toEqual([]);

    expect(sections.api_reference.body.sourceOfTruth).toBe("unknown");
    expect(sections.api_reference.body.publicSurfacePaths).toEqual([]);
    expect(sections.api_reference.confidence).toBe(55);
    expect(sections.api_reference.summary).toEqual([
      "No explicit HTTP operation inventory was extracted.",
      "Public interface paths are only partially known.",
      "API/reference source of truth: unknown.",
    ]);
    expect(sections.api_reference.unknowns).toEqual([
      "Public interface surface could not be identified confidently.",
      "HTTP operation inventory is intentionally treated as partial because no strong runtime route evidence was found.",
    ]);

    expect(sections.onboarding.body).toEqual({
      apiPaths: [],
      configPaths: [],
      firstLookPaths: [],
      newcomerSteps: [
        "Start with the highest-signal runtime modules because no clear primary entrypoint was inferred.",
        "Configuration files were not confidently identified from the analyzed selection.",
        "Public API/reference entry files were not confidently identified from the analyzed selection.",
        "No strong structural hotspots were identified from the analyzed selection.",
      ],
      riskPaths: [],
    });
    expect(sections.onboarding.confidence).toBe(58);
    expect(sections.onboarding.summary).toEqual([
      "No clear first-look paths were inferred.",
      "No strong risk paths were inferred for onboarding.",
    ]);
    expect(sections.onboarding.unknowns).toHaveLength(2);

    expect(sections.risks.summary).toEqual([
      "No strong structural hotspots were inferred.",
      "No dependency cycles were detected.",
      "No strong change-coupling pairs were detected.",
    ]);
    expect(sections.risks.unknowns).toHaveLength(2);
    expect(sections.risks.confidence).toBe(60);
  });

  it("derives section bodies from a populated repository", () => {
    const evidence = makeEvidence({
      configs: [{ confidence: 90, kind: "package", path: "package.json" }],
      dependencyCycles: [["src/a.ts", "src/b.ts", "src/a.ts"]],
      dependencyGraph: {
        edges: [],
        resolvedEdges: 5,
        unresolvedImportSpecifiers: 2,
        unresolvedSamples: [{ fromPath: "src/a.ts", specifier: "@/missing" }],
      },
      entrypoints: [{ confidence: 95, kind: "runtime", path: "src/app.ts", reason: "main" }],
      frameworkFacts: [
        { category: "framework", confidence: 95, name: "Hono", sources: ["src/app.ts"] },
      ],
      hotspotSignals: [makeHotspot("src/app.ts", 70)],
      modules: [makeModule("src/app.ts")],
      orphanModules: ["src/legacy.ts"],
      publicSurface: [makeSymbol("src/api/users.ts")],
      routeInventory: makeRouteInventory({
        estimatedOperations: 1,
        httpRoutes: [{ method: "GET", path: "/users", sourcePath: "src/api/users.ts" }],
        sourceFiles: ["src/api/users.ts"],
      }),
    });
    const metrics = makeMetrics({
      changeCoupling: [{ commits: 4, fromPath: "src/a.ts", toPath: "src/b.ts" }],
    });

    const sections = buildSections(evidence, metrics);

    expect(sections.overview.body.repositoryKind).toBe("service");
    expect(sections.overview.body.configFiles).toEqual(["package.json"]);
    expect(sections.overview.body.primaryModules).toEqual(["src/app.ts"]);
    expect(sections.overview.body.stackProfile).toEqual(["Hono", "TypeScript"]);
    expect(sections.overview.confidence).toBe(100);

    expect(sections.architecture.body.modules.map((module) => module.path)).toEqual(["src/app.ts"]);
    expect(sections.architecture.confidence).toBe(88);
    expect(sections.architecture.summary).toEqual([
      "Primary runtime-relevant modules: src/app.ts.",
      "Dependency cycle groups detected: 1.",
      "Resolved dependency edges: 5.",
    ]);
    expect(sections.architecture.unknowns).toHaveLength(2);

    expect(sections.api_reference.body.entrypoints.map((entrypoint) => entrypoint.path)).toEqual([
      "src/app.ts",
    ]);
    expect(sections.api_reference.body.publicSurfacePaths).toEqual(["src/api/users.ts"]);
    expect(sections.api_reference.body.routeInventory.estimatedOperations).toBe(1);
    expect(sections.api_reference.body.sourceOfTruth).toBe("extracted");
    expect(sections.api_reference.confidence).toBe(100);
    expect(sections.api_reference.summary).toEqual([
      "Estimated public API operations: 1.",
      "Public interface paths: src/api/users.ts.",
      "API/reference source of truth: extracted.",
    ]);
    expect(sections.api_reference.unknowns).toEqual([]);

    expect(sections.onboarding.body.firstLookPaths).toEqual(["src/app.ts", "package.json"]);
    expect(sections.onboarding.body.configPaths).toEqual(["package.json"]);
    expect(sections.onboarding.body.apiPaths).toEqual(["src/api/users.ts"]);
    expect(sections.onboarding.body.riskPaths).toEqual(["src/app.ts"]);
    expect(sections.onboarding.body.newcomerSteps).toHaveLength(4);
    expect(sections.onboarding.confidence).toBe(94);
    expect(sections.onboarding.summary).toEqual([
      "Suggested first-look paths: src/app.ts, package.json.",
      "Inspect risky files early: src/app.ts.",
    ]);
    expect(sections.onboarding.unknowns).toEqual([]);
    expect(sections.onboarding.evidencePaths).toEqual([
      "src/app.ts",
      "package.json",
      "src/api/users.ts",
    ]);

    expect(sections.risks.summary[0]).toMatch(/^Top risk signals: /u);
    expect(sections.risks.summary[1]).toBe("Dependency cycles detected: 1.");
    expect(sections.risks.summary[2]).toBe("Change coupling pairs detected: 1.");
    expect(sections.risks.unknowns).toEqual([
      "Some internal dependencies remain unresolved, so architectural risk is only partially known.",
    ]);
  });

  it("marks a library surface without runtime routes as unknown API evidence", () => {
    const evidence = makeEvidence({
      entrypoints: [
        { confidence: 72, kind: "library", path: "packages/core/index.ts", reason: "exports" },
      ],
      publicSurface: [makeSymbol("packages/core/index.ts")],
    });

    const sections = buildSections(evidence, makeMetrics());

    expect(sections.overview.body.repositoryKind).toBe("library");
    expect(sections.api_reference.body.sourceOfTruth).toBe("unknown");
    expect(sections.api_reference.body.publicSurfacePaths).toEqual(["packages/core/index.ts"]);
    expect(sections.api_reference.summary[0]).toBe(
      "Repository exposes a framework/library public surface rather than a concrete application HTTP API.",
    );
    expect(sections.api_reference.summary[1]).toBe(
      "Public interface paths: packages/core/index.ts.",
    );
    expect(sections.api_reference.unknowns).toEqual([
      "This repository looks more like a framework/library public surface than a concrete application API.",
      "HTTP operation inventory is intentionally treated as partial because no strong runtime route evidence was found.",
    ]);
  });

  it("falls back to library entrypoints when no public surface symbols exist", () => {
    const evidence = makeEvidence({
      entrypoints: [
        { confidence: 72, kind: "library", path: "packages/core/index.ts", reason: "exports" },
      ],
    });

    const sections = buildSections(evidence, makeMetrics());

    expect(sections.api_reference.body.entrypoints.map((entrypoint) => entrypoint.path)).toEqual([
      "packages/core/index.ts",
    ]);
    expect(sections.api_reference.body.publicSurfacePaths).toEqual(["packages/core/index.ts"]);
    expect(sections.api_reference.summary[1]).toBe(
      "Public interface paths: packages/core/index.ts.",
    );
  });

  it("counts rpc procedures as a concrete runtime API", () => {
    const evidence = makeEvidence({
      entrypoints: [{ confidence: 95, kind: "runtime", path: "src/app.ts", reason: "main" }],
      routeInventory: makeRouteInventory({
        estimatedOperations: 2,
        rpcProcedures: 2,
        source: "mixed",
        sourceFiles: ["src/api/users.ts"],
      }),
    });

    const sections = buildSections(evidence, makeMetrics());

    expect(sections.api_reference.body.routeInventory.rpcProcedures).toBe(2);
    expect(sections.api_reference.body.routeInventory.estimatedOperations).toBe(2);
    expect(sections.api_reference.body.sourceOfTruth).toBe("mixed");
    expect(sections.api_reference.summary[0]).toBe("Estimated public API operations: 2.");
    expect(sections.api_reference.unknowns).toEqual([]);
  });
});
