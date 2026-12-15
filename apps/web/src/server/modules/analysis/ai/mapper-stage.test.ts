import { beforeEach, describe, expect, it, vi } from "vitest";

// Only system boundaries are mocked: the AI provider call, the remote model config and the
// repository tool registry (which reaches GitHub and Prisma).
const { appLog, callWithFallback, edgeConfigGet, buildRepositoryToolProfile, REPOSITORY_TOOLS } =
  vi.hoisted(() => ({
    appLog: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    buildRepositoryToolProfile: vi.fn(),
    callWithFallback: vi.fn(),
    edgeConfigGet: vi.fn(),
    REPOSITORY_TOOLS: { listFiles: {}, readFile: {} } as Record<string, unknown>,
  }));

vi.mock("@vercel/global-config", () => ({ get: edgeConfigGet }));
vi.mock("@/server/utils/call", () => ({ callWithFallback }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: appLog }));
vi.mock("@/server/domain/ai/ai-tools", () => ({ buildRepositoryToolProfile }));

import { SAFETY_SETTINGS } from "@/server/core/ai/ai-constants";

import { projectMapGenerationSchema } from "../engine/core/ai-result-normalize";
import type { RepositoryEvidence } from "../engine/core/discovery.types";
import type { DocumentationInputModel } from "../engine/core/documentation.types";
import type { RepoMetrics } from "../engine/core/metrics.types";
import { buildMapperSkeleton } from "../logic/mapper-skeleton";
import { executeMapperPhase } from "./mapper-stage";

const MODELS_CONFIG = {
  AGENT: ["gemini-3.0-pro"],
  ARCHITECT: ["gemini-3.0-flash"],
  CARTOGRAPHER: ["gemini-2.5-flash"],
  FALLBACK: ["gemini-2.0-flash"],
  POWERFUL: ["gemini-3.0-pro"],
  SENTINEL: ["gemini-2.0-flash-lite"],
  WRITER: ["gemini-3.0-flash"],
};

const DOCUMENTATION_INPUT = {
  architecture: {
    modules: [
      { categories: ["runtime-source", "source"], path: "src/core.ts" },
      { categories: [], path: "src/util.ts" },
    ],
  },
} as unknown as DocumentationInputModel;

const makeMetrics = (overrides: Partial<RepoMetrics> = {}): RepoMetrics =>
  ({
    analysisCoverage: {
      heuristicFiles: 1,
      parserCoveragePercent: 100,
      totalFiles: 2,
      treeSitterFiles: 1,
      typeScriptAstFiles: 1,
    },
    churnHotspots: [],
    dependencyHotspots: [],
    documentationInput: DOCUMENTATION_INPUT,
    languages: [{ color: "#fff", lines: 100, name: "TypeScript" }],
    techStack: ["TypeScript"],
    tsStaticHints: [],
    ...overrides,
  }) as unknown as RepoMetrics;

const makeEvidence = (overrides: Partial<RepositoryEvidence> = {}): RepositoryEvidence =>
  ({
    configs: [],
    dependencyGraph: {
      edges: [],
      resolvedEdges: 0,
      unresolvedImportSpecifiers: 0,
      unresolvedSamples: [],
    },
    entrypoints: [],
    fileCategoryBreakdown: [],
    frameworkFacts: [],
    modules: [],
    routeInventory: { estimatedOperations: 0, frameworks: [], sourceFiles: [] },
    routes: [],
    ...overrides,
  }) as unknown as RepositoryEvidence;

const VALID_FILES = [{ content: "line\n".repeat(8), path: "src/app.ts" }];

type MapperCall = {
  attemptMetadata: Record<string, unknown>;
  models: unknown[];
  outputSchema: unknown;
  prompt: string;
  providerOptions: { google: { safetySettings: unknown } };
  system: string;
  taskType: string;
  tools: unknown;
};

function firstCall(): MapperCall {
  const [call] = callWithFallback.mock.calls;
  if (call == null) {
    throw new Error("expected callWithFallback to have been called");
  }
  return call[0] as MapperCall;
}

async function runMapper(
  metrics: RepoMetrics = makeMetrics(),
  evidence: RepositoryEvidence = makeEvidence(),
) {
  return executeMapperPhase(
    VALID_FILES,
    metrics,
    evidence,
    "analysis-1",
    "user-1",
    "workspace-1",
    "repo-1",
    "main",
  );
}

describe("executeMapperPhase", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    edgeConfigGet.mockResolvedValue(MODELS_CONFIG);
    buildRepositoryToolProfile.mockReturnValue(REPOSITORY_TOOLS);
    callWithFallback.mockResolvedValue({ modules: [], overview: "Mapper overview" });
  });

  describe("model call", () => {
    it("maps with the cartographer model, generation schema and repository tools", async () => {
      await runMapper();

      const call = firstCall();
      expect(call.models).toEqual([{ id: "gemini-2.5-flash", provider: "google" }]);
      expect(call.outputSchema).toBe(projectMapGenerationSchema);
      expect(call.taskType).toBe("reasoning");
      expect(call.attemptMetadata).toEqual({ analysisId: "analysis-1", phase: "mapper" });
      expect(call.providerOptions.google.safetySettings).toBe(SAFETY_SETTINGS);
      expect(call.tools).toBe(REPOSITORY_TOOLS);

      expect(buildRepositoryToolProfile).toHaveBeenCalledWith(
        "mapper",
        "user-1",
        "workspace-1",
        "repo-1",
        "main",
      );
    });

    it("feeds the structured repository skeleton into the mapper prompt", async () => {
      await runMapper();

      const { prompt, system } = firstCall();
      expect(prompt).toContain("<structured_skeleton>");
      expect(prompt).toContain('"p":"src/app.ts"');
      expect(prompt).toContain('"analysisCoverage"');
      expect(system).toContain("Architectural Blueprint");
    });

    it("caps the structured skeleton at 1.5M characters", async () => {
      // breaks when: MAX_MAPPER_CHARS stops being applied to the skeleton
      const entrypoints = Array.from({ length: 15_000 }, (_, index) => ({
        confidence: 95,
        kind: "runtime" as const,
        path: `src/modules/feature-${String(index).padStart(5, "0")}/entry.ts`,
        reason: "detected via runtime entrypoint heuristic",
      }));
      const evidence = makeEvidence({ entrypoints });
      const metrics = makeMetrics();
      const fullSkeleton = buildMapperSkeleton(VALID_FILES, metrics, evidence);
      expect(fullSkeleton.length).toBeGreaterThan(1_500_000);

      await runMapper(metrics, evidence);

      const { prompt } = firstCall();
      const start = prompt.indexOf("<![CDATA[\n");
      const end = prompt.lastIndexOf("\n]]>\n</structured_skeleton>");
      expect(prompt.slice(start + 10, end)).toBe(fullSkeleton.slice(0, 1_500_000));
    });
  });

  describe("normalization", () => {
    it("drops unusable modules and applies the documented defaults", async () => {
      callWithFallback.mockResolvedValue({
        modules: [{ path: "src/a.ts" }, {}, null, "junk"],
      });

      await expect(runMapper()).resolves.toEqual({
        modules: [
          {
            dependencies: [],
            external_integrations: [],
            path: "src/a.ts",
            publicExports: [],
            responsibility: "Module responsibilities pending",
            type: "module",
          },
        ],
        overview: "Repository topology map",
      });
    });

    it("keeps a generated overview and module detail", async () => {
      callWithFallback.mockResolvedValue({
        modules: [
          {
            dependencies: ["src/b.ts"],
            path: "src/a.ts",
            responsibility: "API boundary",
            type: "service",
          },
        ],
        overview: "Hexagonal architecture",
      });

      const projectMap = await runMapper();

      expect(projectMap.overview).toBe("Hexagonal architecture");
      expect(projectMap.modules[0]).toMatchObject({
        dependencies: ["src/b.ts"],
        path: "src/a.ts",
        responsibility: "API boundary",
        type: "service",
      });
    });
  });

  describe("failure handling", () => {
    it("falls back to the static-analysis topology on a schema mismatch", async () => {
      callWithFallback.mockRejectedValue(new Error("response did not match schema"));

      await expect(runMapper()).resolves.toEqual({
        modules: [
          {
            dependencies: [],
            external_integrations: [],
            path: "src/core.ts",
            publicExports: [],
            responsibility: "runtime-source, source",
            type: "runtime-source",
          },
          {
            dependencies: [],
            external_integrations: [],
            path: "src/util.ts",
            publicExports: [],
            responsibility: "Core module",
            type: "module",
          },
        ],
        overview: "Topology inferred from static analysis after mapper schema mismatch.",
      });
    });

    it("falls back to an empty topology when no documentation input exists", async () => {
      callWithFallback.mockRejectedValue(
        Object.assign(new Error("no object"), { name: "AI_NoObjectGeneratedError" }),
      );

      const projectMap = await runMapper(makeMetrics({ documentationInput: undefined }));

      expect(projectMap.modules).toEqual([]);
      expect(projectMap.overview).toBe(
        "Topology inferred from static analysis after mapper schema mismatch.",
      );
    });

    it("rethrows non-schema model failures", async () => {
      const failure = new Error("cartographer quota exhausted");
      callWithFallback.mockRejectedValue(failure);

      await expect(runMapper()).rejects.toBe(failure);
    });
  });
});
