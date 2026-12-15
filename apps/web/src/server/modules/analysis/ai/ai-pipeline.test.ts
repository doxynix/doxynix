import { beforeEach, describe, expect, it, vi } from "vitest";

// Only system boundaries are mocked: the AI provider call, the remote model config, the
// repository tool registry, the Redis-backed limiter, the context assembler (tokenizer) and
// realtime/task logging. The four stages and the digest builders run for real.
const {
  appLog,
  buildRepositoryToolProfile,
  buildStageContextPack,
  callWithFallback,
  edgeConfigGet,
  MockRatelimit,
  mockLimit,
  orchestrateWriterTasks,
  REPOSITORY_TOOLS,
  taskLog,
} = vi.hoisted(() => {
  const mockLimit = vi.fn();

  class MockRatelimit {
    limit = mockLimit;

    static slidingWindow = vi.fn(() => ({ type: "sliding-window" }));
  }

  return {
    appLog: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    buildRepositoryToolProfile: vi.fn(),
    buildStageContextPack: vi.fn(),
    callWithFallback: vi.fn(),
    edgeConfigGet: vi.fn(),
    MockRatelimit,
    mockLimit,
    orchestrateWriterTasks: vi.fn(),
    REPOSITORY_TOOLS: { listFiles: {}, readFile: {}, searchCode: {} },
    taskLog: {
      error: vi.fn(),
      info: vi.fn(),
      log: vi.fn(),
      setProgress: vi.fn(),
      setStatusMessage: vi.fn(),
      success: vi.fn(),
      warn: vi.fn(),
    },
  };
});

vi.mock("@upstash/ratelimit", () => ({ Ratelimit: MockRatelimit }));
vi.mock("@/server/core/redis", () => ({ redisClient: {} }));
vi.mock("@vercel/global-config", () => ({ get: edgeConfigGet }));
vi.mock("@/server/utils/call", () => ({ callWithFallback }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: appLog }));
vi.mock("@/server/domain/ai/ai-tools", () => ({ buildRepositoryToolProfile }));
vi.mock("@/server/utils/task-logger", () => ({ taskLogger: taskLog }));
vi.mock("../logic/context-manager", () => ({ buildStageContextPack }));
vi.mock("./writer-orchestrator", () => ({ orchestrateWriterTasks }));

import { DocType } from "@doxynix/shared";
import type { Repo } from "@prisma/client";

import { SAFETY_SETTINGS } from "@/server/core/ai/ai-constants";

import { aiGenerationSchema, projectMapGenerationSchema } from "../engine/core/ai-result-normalize";
import type { AIResult } from "../engine/core/analysis-result.schemas";
import { sentinelSchema } from "../engine/core/analysis-result.schemas";
import type {
  RepositoryEvidence,
  RepositoryFact,
  RepositoryFinding,
} from "../engine/core/discovery.types";
import type { DocumentationInputModel } from "../engine/core/documentation.types";
import { VALID_REPO_METRICS } from "../engine/core/metrics.fixtures";
import type { RepoMetrics } from "../engine/core/metrics.types";
import { generateDeepDocs, runAiPipeline } from "./ai-pipeline";

const MODELS_CONFIG = {
  AGENT: ["gemini-3.0-pro"],
  ARCHITECT: ["gemini-3.0-flash"],
  CARTOGRAPHER: ["gemini-2.5-flash"],
  FALLBACK: ["gemini-2.0-flash"],
  POWERFUL: ["gemini-3.0-pro"],
  SENTINEL: ["gemini-2.0-flash-lite"],
  WRITER: ["gemini-3.0-flash"],
};

const CONTEXT = `<file path="src/app.ts">\n<![CDATA[\nexport const app = 1;\n]]>\n</file>`;
const VALID_FILES = [{ content: "export const app = 1;\n", path: "src/app.ts" }];

const MAPPER_RAW = {
  modules: [
    {
      dependencies: ["src/core.ts"],
      path: "src/app.ts",
      responsibility: "Entry module",
      type: "service",
    },
  ],
  overview: "Mapper says",
};

const ARCHITECT_RAW = {
  executive_summary: {
    architecture_style: "Hexagonal",
    purpose: "Tax engine",
    stack_details: ["TypeScript"],
  },
};

const makeEvidence = (): RepositoryEvidence => ({
  calls: [
    {
      calleeName: "boot",
      callerName: "handleRequest",
      line: 3,
      path: "src/router.ts",
      resolved: true,
      targetPath: "src/app.ts",
    },
  ],
  configs: [],
  dependencyCycles: [],
  dependencyGraph: {
    edges: [],
    resolvedEdges: 1,
    unresolvedImportSpecifiers: 0,
    unresolvedSamples: [],
  },
  entrypoints: [{ confidence: 95, kind: "runtime", path: "src/app.ts", reason: "main" }],
  fileCategoryBreakdown: [{ category: "runtime-source", count: 1 }],
  frameworkFacts: [],
  hotspotSignals: [],
  modules: [
    {
      apiSurface: 4,
      categories: ["runtime-source"],
      entrypointHints: [],
      exports: 1,
      frameworkHints: [],
      imports: [],
      parseTier: "typescript-ast",
      path: "src/app.ts",
      routeCount: 0,
      symbols: [
        {
          confidence: 80,
          exported: true,
          kind: "function",
          name: "boot",
          path: "src/app.ts",
        },
      ],
    },
  ],
  orphanModules: [],
  publicSurface: [],
  routeInventory: {
    estimatedOperations: 0,
    frameworks: [],
    httpRoutes: [],
    rpcProcedures: 0,
    source: "extracted",
    sourceFiles: [],
  },
  routes: [],
  symbols: [],
});

const SUPPLIED_DOCUMENTATION_INPUT = {
  sections: {
    api_reference: {
      body: {
        frameworkFacts: [
          { category: "framework", confidence: 0.9, name: "React", sources: ["src/app.ts"] },
        ],
        publicSurfacePaths: ["src/pub.ts"],
        routeInventory: {
          estimatedOperations: 2,
          httpRoutes: [{ method: "GET", path: "/health", sourcePath: "src/app.ts" }],
          sourceFiles: ["src/app.ts"],
        },
        sourceOfTruth: "extracted",
      },
      confidence: 80,
      evidencePaths: ["src/app.ts"],
      summary: ["supplied-api-summary"],
      title: "Supplied API",
      unknowns: [],
    },
    architecture: {
      body: {
        dependencyCycles: [],
        dependencyHotspots: [],
        graphReliability: { resolvedEdges: 1, unresolvedImportSpecifiers: 0 },
        modules: [
          { apiSurface: 1, categories: ["runtime-source"], exports: 1, path: "src/app.ts" },
        ],
        orphanModules: [],
        primaryEntrypoints: ["src/app.ts"],
      },
      confidence: 80,
      evidencePaths: ["src/app.ts"],
      summary: ["supplied-arch-summary"],
      title: "Supplied Arch",
      unknowns: [],
    },
    onboarding: {
      body: {
        apiPaths: [],
        configPaths: [],
        firstLookPaths: ["src/app.ts"],
        newcomerSteps: ["Read src/app.ts"],
        riskPaths: [],
      },
      confidence: 70,
      evidencePaths: [],
      summary: ["supplied-onboarding-summary"],
      title: "Supplied Onboarding",
      unknowns: [],
    },
    overview: {
      body: {
        configFiles: [],
        primaryEntrypoints: ["src/app.ts"],
        primaryModules: ["src/app.ts"],
        repositoryKind: "service",
        stackProfile: ["TypeScript"],
      },
      confidence: 70,
      evidencePaths: [],
      summary: ["supplied-overview-summary"],
      title: "Supplied overview",
      unknowns: [],
    },
    risks: {
      body: { derivedScores: {}, findings: [], hotspots: [], rawMetrics: {} },
      confidence: 70,
      evidencePaths: [],
      summary: ["supplied-risk-summary"],
      title: "Supplied Risks",
      unknowns: [],
    },
  },
} as unknown as DocumentationInputModel;

const REPOSITORY_FACTS: RepositoryFact[] = [
  {
    category: "security",
    confidence: "high",
    detail: "Auth uses signed cookies",
    evidence: [{ path: "src/fact.ts" }],
    id: "fact-1",
    title: "Auth cookies",
  },
];

const REPOSITORY_FINDINGS: RepositoryFinding[] = [
  {
    category: "security",
    confidence: 80,
    evidence: [{ path: "src/finding.ts" }],
    id: "finding-1",
    score: 70,
    severity: "HIGH",
    suggestedNextChange: "Rotate the key",
    summary: "Hardcoded key",
    title: "Hardcoded key",
    whyItMatters: "Credential leak",
  },
];

const REPO = { defaultBranch: "main", id: "repo-1", name: "app", owner: "acme" } as Repo;

type AiCall = {
  attemptMetadata: { analysisId?: string; phase?: string };
  models: string[];
  outputSchema: unknown;
  prompt: string;
  providerOptions: { google: { safetySettings: unknown } };
  system: string;
  taskType: string;
  tools: unknown;
};

let callsByPhase: Record<string, AiCall[]>;

function phaseCalls(phase: "architect" | "mapper" | "sentinel"): AiCall[] {
  return callsByPhase[phase] ?? [];
}

function onlyPhaseCall(phase: "architect" | "mapper" | "sentinel"): AiCall {
  const [call] = phaseCalls(phase);
  if (call == null) {
    throw new Error(`expected a ${phase} model call`);
  }
  return call;
}

function makeMetrics(documentationInput?: DocumentationInputModel): RepoMetrics {
  return { ...VALID_REPO_METRICS, documentationInput };
}

async function runPipeline({
  evidence = makeEvidence(),
  instructions,
  metrics,
}: {
  evidence?: RepositoryEvidence;
  instructions?: string;
  metrics: RepoMetrics;
}) {
  return runAiPipeline(
    VALID_FILES,
    REPOSITORY_FACTS,
    REPOSITORY_FINDINGS,
    evidence,
    metrics,
    instructions,
    "analysis-1",
    "Russian",
    "user-1",
    "workspace-1",
    "repo-1",
    "main",
  );
}

function failPhase(phase: "architect" | "mapper" | "sentinel", error: Error) {
  const fallback = callWithFallback.getMockImplementation();
  if (fallback == null) {
    throw new Error("expected a default callWithFallback implementation");
  }

  callWithFallback.mockImplementation(async (call: AiCall) =>
    call.attemptMetadata.phase === phase ? Promise.reject(error) : fallback(call),
  );
}

describe("runAiPipeline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    callsByPhase = {};
    edgeConfigGet.mockResolvedValue(MODELS_CONFIG);
    mockLimit.mockResolvedValue({ reset: Date.now() + 1000, success: true });
    buildRepositoryToolProfile.mockReturnValue(REPOSITORY_TOOLS);
    buildStageContextPack.mockResolvedValue({
      context: CONTEXT,
      debug: { dropped: [], selectedEvidencePaths: ["src/app.ts"], selectedTokens: 12 },
    });
    callWithFallback.mockImplementation(async (call: AiCall) => {
      const phase = call.attemptMetadata.phase ?? "unknown";
      const bucket = callsByPhase[phase] ?? [];
      bucket.push(call);
      callsByPhase[phase] = bucket;

      if (phase === "sentinel") {
        return { status: "SAFE" };
      }
      if (phase === "mapper") {
        return MAPPER_RAW;
      }
      if (phase === "architect") {
        return ARCHITECT_RAW;
      }
      throw new Error(`unexpected phase: ${phase}`);
    });
  });

  describe("orchestration order", () => {
    it("runs sentinel, mapper and architect in order, metered by their token weights", async () => {
      // breaks when: the stage order or the per-stage limiter weight changes
      const result = await runPipeline({
        instructions: "focus on billing",
        metrics: makeMetrics(SUPPLIED_DOCUMENTATION_INPUT),
      });

      expect(
        callWithFallback.mock.calls.map(([call]) => (call as AiCall).attemptMetadata.phase),
      ).toEqual(["sentinel", "mapper", "architect"]);
      expect(mockLimit.mock.calls.map(([, request]) => request.rate)).toEqual([
        5000, 80_000, 150_000,
      ]);
      expect(result.executive_summary.architecture_style).toBe("Hexagonal");
      expect(result.analysisRuntime).toEqual({
        architect: { source: "llm", status: "success" },
        mapper: { source: "llm", status: "success" },
      });
    });

    it("routes each phase through its own model and output schema", async () => {
      await runPipeline({
        instructions: "focus on billing",
        metrics: makeMetrics(SUPPLIED_DOCUMENTATION_INPUT),
      });

      expect(onlyPhaseCall("sentinel").models).toEqual([
        { id: "gemini-2.0-flash-lite", provider: "google" },
      ]);
      expect(onlyPhaseCall("sentinel").outputSchema).toBe(sentinelSchema);
      expect(onlyPhaseCall("mapper").models).toEqual([
        { id: "gemini-2.5-flash", provider: "google" },
      ]);
      expect(onlyPhaseCall("mapper").outputSchema).toBe(projectMapGenerationSchema);
      expect(onlyPhaseCall("architect").models).toEqual([
        { id: "gemini-3.0-pro", provider: "google" },
        { id: "gemini-3.0-flash", provider: "google" },
        { id: "gemini-2.0-flash", provider: "google" },
      ]);
      expect(onlyPhaseCall("architect").outputSchema).toBe(aiGenerationSchema);

      for (const phase of ["sentinel", "mapper", "architect"] as const) {
        const call = onlyPhaseCall(phase);
        expect(call.attemptMetadata.analysisId).toBe("analysis-1");
        expect(call.providerOptions.google.safetySettings).toBe(SAFETY_SETTINGS);
      }
    });
  });

  describe("payload hand-off", () => {
    it("carries instructions into sentinel and architect but not the mapper", async () => {
      await runPipeline({
        instructions: "focus on billing",
        metrics: makeMetrics(SUPPLIED_DOCUMENTATION_INPUT),
      });

      expect(onlyPhaseCall("sentinel").prompt).toContain('"focus on billing"');
      expect(onlyPhaseCall("architect").prompt).toContain("focus on billing");
      expect(onlyPhaseCall("mapper").prompt).not.toContain("focus on billing");
    });

    it("feeds the mapper's project map and repository facts into the architect prompt", async () => {
      await runPipeline({ metrics: makeMetrics(SUPPLIED_DOCUMENTATION_INPUT) });

      const { prompt } = onlyPhaseCall("architect");
      expect(prompt).toContain('"overview":"Mapper says"');
      expect(prompt).toContain('"path":"src/app.ts"');
      expect(prompt).toContain('"totalLoc":1');
      expect(prompt).toContain('"Auth cookies"');
      expect(prompt).toContain('"Hardcoded key"');
      expect(prompt).toContain(CONTEXT);
      expect(prompt).toContain('<user_instructions status="SAFE">');
    });

    it("terminates when the sentinel reports unsafe instructions", async () => {
      const fallback = callWithFallback.getMockImplementation();
      if (fallback == null) {
        throw new Error("expected a default callWithFallback implementation");
      }
      callWithFallback.mockImplementation(async (call: AiCall) =>
        call.attemptMetadata.phase === "sentinel"
          ? { reason: "injection", status: "UNSAFE" }
          : fallback(call),
      );

      await expect(
        runPipeline({ instructions: "focus on billing", metrics: makeMetrics() }),
      ).rejects.toThrow("Pipeline terminated due to a security violation in user instructions.");
      expect(phaseCalls("mapper")).toEqual([]);
      expect(phaseCalls("architect")).toEqual([]);
      expect(mockLimit).toHaveBeenCalledTimes(1);
    });

    it("passes the repo coordinates, branch and language through every stage", async () => {
      // breaks when: architect-stage is called with (repoId, userId) swapped
      await runPipeline({ metrics: makeMetrics(SUPPLIED_DOCUMENTATION_INPUT) });

      expect(buildRepositoryToolProfile.mock.calls).toEqual([
        ["mapper", "user-1", "workspace-1", "repo-1", "main"],
        ["architect", "user-1", "workspace-1", "repo-1", "main"],
      ]);
      expect(onlyPhaseCall("architect").system).toContain("Output ALL text in **Russian**.");
    });
  });

  describe("failure propagation", () => {
    it("propagates a mapper failure without calling the architect", async () => {
      const failure = new Error("mapper exploded");
      failPhase("mapper", failure);

      await expect(runPipeline({ metrics: makeMetrics() })).rejects.toBe(failure);
      expect(phaseCalls("architect")).toEqual([]);
    });

    it("propagates an architect failure", async () => {
      const failure = new Error("architect exploded");
      failPhase("architect", failure);

      await expect(runPipeline({ metrics: makeMetrics() })).rejects.toBe(failure);
    });

    it("continues to the architect when the mapper degrades on a schema mismatch", async () => {
      const mismatch = Object.assign(new Error("no object generated"), {
        name: "AI_NoObjectGeneratedError",
      });
      failPhase("mapper", mismatch);

      const result = await runPipeline({ metrics: makeMetrics() });

      expect(phaseCalls("architect")).toHaveLength(1);
      expect(onlyPhaseCall("architect").prompt).toContain(
        "Topology inferred from static analysis after mapper schema mismatch.",
      );
      expect(result.executive_summary.architecture_style).toBe("Hexagonal");
    });
  });

  describe("documentation input lifecycle", () => {
    it("builds the documentation input when the metrics do not carry one", async () => {
      const metrics = makeMetrics();

      await runPipeline({ metrics });

      expect(metrics.documentationInput).toBeDefined();
      expect(onlyPhaseCall("architect").prompt).toContain("src/app.ts");
    });

    it("reuses a supplied documentation input instead of rebuilding it", async () => {
      const metrics = makeMetrics(SUPPLIED_DOCUMENTATION_INPUT);

      await runPipeline({ metrics });

      expect(metrics.documentationInput).toBe(SUPPLIED_DOCUMENTATION_INPUT);
      expect(onlyPhaseCall("architect").prompt).toContain("supplied-risk-summary");
    });
  });
});

describe("generateDeepDocs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("delegates to the writer orchestrator and returns its result", async () => {
    const generated = { generatedReadme: "# README" };
    orchestrateWriterTasks.mockResolvedValue(generated);
    const evidence = makeEvidence();
    const metrics = makeMetrics(SUPPLIED_DOCUMENTATION_INPUT);
    const requestedDocs = [DocType.README, DocType.API];
    const analysisResult = ARCHITECT_RAW as unknown as AIResult;

    const result = await generateDeepDocs(
      VALID_FILES,
      analysisResult,
      evidence,
      metrics,
      "analysis-1",
      requestedDocs,
      REPO,
      "user-1",
      "Russian",
    );

    expect(result).toBe(generated);
    expect(orchestrateWriterTasks).toHaveBeenCalledWith(
      VALID_FILES,
      analysisResult,
      evidence,
      metrics,
      "analysis-1",
      requestedDocs,
      REPO,
      "user-1",
      "Russian",
    );
  });
});
