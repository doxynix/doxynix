import { describe, expect, it } from "vitest";

import type {
  DependencyGraphEvidence,
  HotspotSignal,
  ModuleRef,
  RepositoryEvidence,
  RouteInventory,
  SymbolRef,
} from "../core/discovery.types";
import type { ArtifactBuildParams } from "../core/metrics.types";
import { buildRepositoryArtifacts } from "./artifacts";

type ArtifactMetrics = ArtifactBuildParams["metrics"];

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
    apiSurface: 0,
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

function makeClone(primaryPath: string, secondaryPath: string) {
  return {
    fragmentPreview: "shared block",
    lines: 5,
    primary: { endLine: 5, path: primaryPath, startLine: 1 },
    secondary: { endLine: 5, path: secondaryPath, startLine: 1 },
  };
}

function makeCoverage(overrides: Partial<ArtifactMetrics["analysisCoverage"]> = {}) {
  return {
    heuristicFiles: 0,
    languagesByMode: { heuristic: [], treeSitter: [], typeScriptAst: ["TypeScript"] },
    parserCoveragePercent: 80,
    totalFiles: 1,
    treeSitterFiles: 0,
    typeScriptAstFiles: 1,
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

function makeMetrics(overrides: Partial<ArtifactMetrics> = {}): ArtifactMetrics {
  return {
    analysisCoverage: makeCoverage(),
    apiSurface: 1,
    churnHotspots: [],
    complexityScore: 10,
    configFiles: 0,
    configInventory: [],
    dependencyCycles: [],
    docDensity: 20,
    duplicationReport: { clones: [], duplicationPercentage: 0, totalDuplicatedLines: 0 },
    entrypoints: [],
    fileCount: 10,
    hotspotFiles: [],
    languages: [{ color: "#3178c6", lines: 300, name: "TypeScript" }],
    mostComplexFiles: [],
    orphanModules: [],
    publicExports: 0,
    securityFindings: [],
    securityScanStatus: "ok",
    totalLoc: 300,
    ...overrides,
  };
}

function makeParams(overrides: Partial<ArtifactBuildParams> = {}): ArtifactBuildParams {
  return {
    busFactor: 2,
    evidence: makeEvidence(),
    metrics: makeMetrics(),
    teamRoles: [],
    ...overrides,
  };
}

describe("buildRepositoryArtifacts", () => {
  it("creates facts and findings from a minimal repository snapshot", () => {
    const params = makeParams({
      evidence: makeEvidence({
        entrypoints: [{ confidence: 95, kind: "runtime", path: "src/app.ts", reason: "main" }],
        fileCategoryBreakdown: [{ category: "runtime-source", count: 2 }],
        hotspotSignals: [makeHotspot("src/app.ts", 60)],
        modules: [makeModule("src/app.ts")],
        routeInventory: makeRouteInventory({
          estimatedOperations: 1,
          source: "mixed",
          sourceFiles: ["src/app.ts"],
        }),
      }),
      metrics: makeMetrics({
        complexityScore: 55,
        graphReliability: EMPTY_GRAPH,
        hotspotSignals: [makeHotspot("src/app.ts", 60)],
        mostComplexFiles: ["src/app.ts"],
        openapiInventory: undefined,
      }),
      teamRoles: [{ login: "alice", role: "owner", share: 70 }],
    });

    const artifacts = buildRepositoryArtifacts(params);

    expect(artifacts.facts.map((fact) => fact.id)).toEqual([
      "codebase-shape",
      "configuration-inventory",
      "analysis-coverage",
      "entrypoints",
      "dependency-cycles",
      "primary-architecture-contour",
      "api-surface",
      "ownership-distribution",
    ]);
    expect(artifacts.facts.find((fact) => fact.id === "ownership-distribution")?.detail).toBe(
      "alice currently owns about 70% of visible contribution share.",
    );

    const ownership = artifacts.findings.find(
      (finding) => finding.id === "ownership-concentration",
    );
    expect(ownership).toMatchObject({
      score: 100,
      severity: "CRITICAL",
      summary: "Bus factor is 2, with visible ownership concentrated around alice.",
    });
    // docDensity 20 + entrypoints present + no configs = 15, below the onboarding threshold.
    expect(artifacts.findings.some((finding) => finding.id === "onboarding-friction")).toBe(false);
  });

  it("reports configuration, framework, openapi, churn, and security facts", () => {
    const params = makeParams({
      evidence: makeEvidence({
        configs: [{ confidence: 90, kind: "vite", path: "vite.config.ts" }],
        entrypoints: [{ confidence: 95, kind: "runtime", path: "src/app.ts", reason: "main" }],
        frameworkFacts: [
          { category: "framework", confidence: 95, name: "Hono", sources: ["src/app.ts"] },
          { category: "database", confidence: 80, name: "Redis", sources: [] },
        ],
        hotspotSignals: [makeHotspot("src/app.ts", 60)],
        modules: [makeModule("src/app.ts")],
        routeInventory: makeRouteInventory({ sourceFiles: ["src/api/users.ts"] }),
      }),
      metrics: makeMetrics({
        analysisCoverage: makeCoverage({ parserCoveragePercent: 40 }),
        apiSurface: 0,
        churnHotspots: [{ churnScore: 5, commitsInWindow: 7, path: "src/app.ts" }],
        configFiles: 1,
        duplicationReport: {
          clones: [makeClone("src/one.ts", "src/two.ts")],
          duplicationPercentage: 20,
          totalDuplicatedLines: 40,
        },
        openapiInventory: {
          estimatedOperations: 5,
          pathPatterns: ["/users"],
          sourceFiles: ["openapi.yaml"],
        },
        securityFindings: [
          { line: 3, message: "possible secret", path: "src/config.ts", severity: "error" },
        ],
      }),
      teamRoles: [{ login: "alice", role: "owner", share: 55 }],
    });

    const artifacts = buildRepositoryArtifacts(params);
    const fact = (id: string) => artifacts.facts.find((candidate) => candidate.id === id);

    expect(artifacts.facts.map((candidate) => candidate.id)).toEqual([
      "codebase-shape",
      "configuration-inventory",
      "analysis-coverage",
      "entrypoints",
      "dependency-cycles",
      "primary-architecture-contour",
      "framework-profile",
      "api-surface",
      "openapi-inventory",
      "git-churn-hotspots",
      "ownership-distribution",
      "security-signals",
    ]);
    expect(fact("configuration-inventory")?.detail).toBe(
      "1 configuration files were indexed for runtime and build context.",
    );
    expect(fact("analysis-coverage")?.confidence).toBe("medium");
    expect(fact("framework-profile")?.confidence).toBe("high");
    expect(fact("framework-profile")?.detail).toBe(
      "Detected framework/runtime profile: Hono, Redis.",
    );
    expect(fact("framework-profile")?.evidence.map((item) => item.note)).toEqual([
      "framework (95%)",
      "database (80%)",
    ]);
    expect(fact("framework-profile")?.evidence[1]?.path).toContain("frameworks");
    expect(fact("api-surface")?.detail).toBe(
      "No clear API surface was detected from the selected files.",
    );
    expect(fact("api-surface")?.evidence.map((item) => item.path)).toEqual(["src/api/users.ts"]);
    expect(fact("openapi-inventory")?.confidence).toBe("high");
    expect(fact("git-churn-hotspots")?.detail).toContain("src/app.ts (7 touches)");
    expect(fact("ownership-distribution")?.detail).toBe(
      "alice currently owns about 55% of visible contribution share.",
    );
    expect(fact("security-signals")?.detail).toBe(
      "1 secret or sensitive-pattern signals were raised during static scanning.",
    );

    expect(artifacts.findings.map((finding) => finding.id)).toEqual([
      "duplication-pressure",
      "ownership-concentration",
      "secret-signals",
      "churn-static-overlap",
      "risk-hotspots",
    ]);
    expect(
      artifacts.findings.find((finding) => finding.id === "ownership-concentration")?.severity,
    ).toBe("HIGH");
    expect(artifacts.findings.find((finding) => finding.id === "secret-signals")).toMatchObject({
      score: 71,
      severity: "HIGH",
    });
  });

  it("falls back to empty evidence when nothing was detected", () => {
    const params = makeParams({
      evidence: makeEvidence({
        orphanModules: ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts"],
      }),
      metrics: makeMetrics({
        analysisCoverage: makeCoverage({
          heuristicFiles: 0,
          languagesByMode: { heuristic: [], treeSitter: [], typeScriptAst: [] },
          parserCoveragePercent: 0,
          totalFiles: 0,
          treeSitterFiles: 0,
          typeScriptAstFiles: 0,
        }),
        apiSurface: 0,
        docDensity: 5,
        mostComplexFiles: [],
      }),
      teamRoles: [],
    });

    const artifacts = buildRepositoryArtifacts(params);
    const fact = (id: string) => artifacts.facts.find((candidate) => candidate.id === id);

    expect(artifacts.facts.map((candidate) => candidate.id)).toEqual([
      "codebase-shape",
      "configuration-inventory",
      "analysis-coverage",
      "dependency-cycles",
      "api-surface",
    ]);
    expect(fact("codebase-shape")?.evidence).toEqual([]);
    expect(fact("configuration-inventory")?.detail).toBe(
      "No dedicated configuration files were recognized by the analyzer.",
    );
    expect(fact("analysis-coverage")?.confidence).toBe("medium");
    expect(fact("analysis-coverage")?.evidence.map((item) => item.note)).toEqual([
      "TypeScript AST: none",
      "Tree-sitter: none",
      "Heuristic fallback: none",
    ]);
    expect(fact("dependency-cycles")?.confidence).toBe("medium");
    expect(fact("dependency-cycles")?.evidence).toEqual([]);
    expect(fact("api-surface")?.detail).toBe(
      "No clear API surface was detected from the selected files.",
    );
    expect(fact("api-surface")?.evidence).toEqual([]);

    const onboarding = artifacts.findings.find((finding) => finding.id === "onboarding-friction");
    expect(onboarding).toMatchObject({
      score: 100,
      severity: "HIGH",
      summary: "The analyzer could not confidently infer clear project entrypoints.",
    });
    expect(onboarding?.evidence.map((item) => item.path)).toEqual([
      "src/a.ts",
      "src/b.ts",
      "src/c.ts",
      "src/d.ts",
      "src/e.ts",
    ]);
    expect(artifacts.findings.map((finding) => finding.id)).toEqual([
      "onboarding-friction",
      "risk-orphan-modules",
    ]);
  });

  it("produces moderate findings for low documentation density and duplication", () => {
    const params = makeParams({
      busFactor: 5,
      evidence: makeEvidence({
        configs: [{ confidence: 90, kind: "package", path: "package.json" }],
        entrypoints: [{ confidence: 95, kind: "runtime", path: "src/app.ts", reason: "main" }],
        hotspotSignals: [makeHotspot("src/hot.ts", 70)],
        modules: [makeModule("src/app.ts")],
        orphanModules: ["src/legacy.ts"],
      }),
      metrics: makeMetrics({
        churnHotspots: [{ churnScore: 3, commitsInWindow: 2, path: "src/churn.ts" }],
        docDensity: 5,
        duplicationReport: {
          clones: [],
          duplicationPercentage: 10,
          totalDuplicatedLines: 10,
        },
        mostComplexFiles: ["src/big.ts"],
      }),
      teamRoles: [{ login: "alice", role: "owner", share: 80 }],
    });

    const artifacts = buildRepositoryArtifacts(params);

    expect(artifacts.findings.map((finding) => finding.id)).toEqual([
      "duplication-pressure",
      "onboarding-friction",
      "risk-hotspots",
      "risk-orphan-modules",
    ]);
    expect(
      artifacts.findings.find((finding) => finding.id === "duplication-pressure"),
    ).toMatchObject({
      score: 60,
      severity: "MODERATE",
      summary: "Approximate duplication is 10% of analyzed source lines.",
    });
    expect(
      artifacts.findings.find((finding) => finding.id === "duplication-pressure")?.evidence,
    ).toEqual([{ note: "Identified code clone module", path: "src/big.ts" }]);
    expect(
      artifacts.findings.find((finding) => finding.id === "onboarding-friction"),
    ).toMatchObject({
      score: 40,
      severity: "MODERATE",
      summary: "Documentation density is 5%, which is low for fast onboarding.",
    });
    expect(
      artifacts.findings.find((finding) => finding.id === "onboarding-friction")?.evidence,
    ).toEqual([{ note: "Onboarding starting point", path: "src/app.ts" }]);
    expect(artifacts.findings.some((finding) => finding.id === "ownership-concentration")).toBe(
      false,
    );
    expect(artifacts.findings.some((finding) => finding.id === "churn-static-overlap")).toBe(false);
    expect(
      artifacts.facts.find((fact) => fact.id === "api-surface")?.evidence.map((item) => item.path),
    ).toEqual(["src/app.ts"]);
  });

  it("caps fact and finding evidence at fifteen entries", () => {
    const teamRoles = Array.from({ length: 20 }, (_, index) => ({
      login: `dev${index}`,
      role: "owner",
      share: 10,
    }));
    const securityFindings = Array.from({ length: 20 }, (_, index) => ({
      line: index + 1,
      message: `signal ${index}`,
      path: `src/secret${index}.ts`,
      severity: "warning" as const,
    }));
    const params = makeParams({
      evidence: makeEvidence({
        configs: [{ confidence: 90, kind: "package", path: "package.json" }],
        entrypoints: [{ confidence: 95, kind: "runtime", path: "src/app.ts", reason: "main" }],
        modules: [makeModule("src/app.ts")],
      }),
      metrics: makeMetrics({
        openapiInventory: {
          estimatedOperations: 3,
          pathPatterns: [],
          sourceFiles: Array.from({ length: 20 }, (_, index) => `spec${index}.yaml`),
        },
        securityFindings,
      }),
      teamRoles,
    });

    const artifacts = buildRepositoryArtifacts(params);
    const fact = (id: string) => artifacts.facts.find((candidate) => candidate.id === id);

    expect(fact("ownership-distribution")?.evidence).toHaveLength(15);
    expect(fact("security-signals")?.evidence).toHaveLength(15);
    expect(fact("openapi-inventory")?.confidence).toBe("medium");
    expect(fact("openapi-inventory")?.evidence).toHaveLength(15);
    expect(fact("openapi-inventory")?.detail).toBe(
      "OpenAPI/Swagger-like documents found in 20 file(s); ~3 HTTP operations (heuristic count).",
    );
    expect(
      artifacts.findings.find((finding) => finding.id === "ownership-concentration")?.evidence,
    ).toHaveLength(15);
    const secret = artifacts.findings.find((finding) => finding.id === "secret-signals");
    expect(secret?.evidence).toHaveLength(15);
    expect(secret?.severity).toBe("MODERATE");
  });

  it("uses public surface paths when no route inventory exists", () => {
    const params = makeParams({
      evidence: makeEvidence({
        publicSurface: [makeSymbol("src/api/users.ts"), makeSymbol("src/api/posts.ts")],
      }),
    });

    const artifacts = buildRepositoryArtifacts(params);

    expect(
      artifacts.facts.find((fact) => fact.id === "api-surface")?.evidence.map((item) => item.path),
    ).toEqual(["src/api/posts.ts", "src/api/users.ts"]);
  });

  it("skips hotspot overlap when no static hotspot evidence exists", () => {
    const params = makeParams({
      metrics: makeMetrics({
        churnHotspots: [{ churnScore: 2, commitsInWindow: 3, path: "src/app.ts" }],
      }),
    });

    const artifacts = buildRepositoryArtifacts(params);

    expect(artifacts.findings.some((finding) => finding.id === "churn-static-overlap")).toBe(false);
    expect(artifacts.facts.find((fact) => fact.id === "git-churn-hotspots")?.detail).toContain(
      "src/app.ts (3 touches)",
    );
  });

  it("reports graph reliability and dependency cycles", () => {
    const params = makeParams({
      evidence: makeEvidence({
        dependencyCycles: [
          ["src/a.ts", "src/b.ts", "src/a.ts"],
          ["src/c.ts", "src/d.ts", "src/c.ts"],
          ["src/e.ts", "src/f.ts", "src/e.ts"],
          ["src/g.ts", "src/h.ts", "src/g.ts"],
        ],
        dependencyGraph: {
          edges: [],
          resolvedEdges: 3,
          unresolvedImportSpecifiers: 2,
          unresolvedSamples: [{ fromPath: "src/a.ts", specifier: "@/missing" }],
        },
        frameworkFacts: [
          { category: "framework", confidence: 80, name: "Koa", sources: ["src/a.ts"] },
        ],
        modules: [makeModule("src/a.ts")],
      }),
      metrics: makeMetrics({
        openapiInventory: { estimatedOperations: 0, pathPatterns: [], sourceFiles: [] },
      }),
    });

    const artifacts = buildRepositoryArtifacts(params);
    const fact = (id: string) => artifacts.facts.find((candidate) => candidate.id === id);

    expect(fact("graph-reliability")?.confidence).toBe("medium");
    expect(fact("graph-reliability")?.detail).toBe(
      "2 internal import paths could not be mapped to analyzed files; 3 dependency edges resolved. Partial graph is common with path aliases or sparse file selection.",
    );
    expect(fact("graph-reliability")?.evidence).toEqual([
      { note: "unresolved import: @/missing", path: "src/a.ts" },
    ]);
    expect(fact("dependency-cycles")?.confidence).toBe("high");
    expect(fact("dependency-cycles")?.detail).toBe(
      "4 dependency cycle groups were detected in the local dependency graph.",
    );
    expect(fact("dependency-cycles")?.evidence).toHaveLength(6);
    expect(fact("dependency-cycles")?.evidence[0]?.note).toBe("Dependency cycle node");
    expect(fact("framework-profile")?.confidence).toBe("medium");
    expect(fact("openapi-inventory")).toBeUndefined();

    expect(
      artifacts.findings.find((finding) => finding.id === "risk-dependency-cycles")?.severity,
    ).toBe("CRITICAL");
  });
});
