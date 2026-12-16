import { beforeEach, describe, expect, it, vi } from "vitest";

// Only system boundaries are mocked: the AI provider call, the remote model config, the
// context assembler (tokenizer + code optimizers) and the repository tool registry.
const {
  appLog,
  buildRepositoryToolProfile,
  buildStageContextPack,
  callWithFallback,
  edgeConfigGet,
  REPOSITORY_TOOLS,
  taskLog,
} = vi.hoisted(() => ({
  appLog: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  buildRepositoryToolProfile: vi.fn(),
  buildStageContextPack: vi.fn(),
  callWithFallback: vi.fn(),
  edgeConfigGet: vi.fn(),
  REPOSITORY_TOOLS: { readFile: {}, searchCode: {} } as Record<string, unknown>,
  taskLog: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warn: vi.fn() },
}));

vi.mock("@vercel/global-config", () => ({ get: edgeConfigGet }));
vi.mock("@/server/utils/call", () => ({ callWithFallback }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: appLog }));
vi.mock("@/server/domain/ai/ai-tools", () => ({ buildRepositoryToolProfile }));
vi.mock("@/server/utils/task-logger", () => ({ taskLogger: taskLog }));
vi.mock("../logic/context-manager", () => ({ buildStageContextPack }));

import { SAFETY_SETTINGS } from "@/server/core/ai/ai-constants";

import { aiGenerationSchema } from "../engine/core/ai-result-normalize";
import type { ArchitectDigest } from "../logic/architect-digest";
import { executeArchitectPhase } from "./architect-stage";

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

const DIGEST = {
  facts: [
    {
      category: "security",
      confidence: "high",
      evidencePaths: ["src/fact.ts"],
      id: "fact-1",
      title: "Fact",
    },
  ],
  findings: [
    {
      category: "security",
      evidencePaths: ["src/finding.ts"],
      id: "finding-1",
      score: 80,
      severity: "HIGH",
      summary: "Finding summary",
      title: "Finding",
    },
  ],
  metrics: {
    analysisCoverage: {
      heuristicFiles: 1,
      languagesByMode: { heuristic: [], treeSitter: [], typeScriptAst: [] },
      parserCoveragePercent: 100,
      totalFiles: 1,
      treeSitterFiles: 1,
      typeScriptAstFiles: 1,
    },
    apiSurface: 3,
    changeCoupling: [],
    churnHotspots: [],
    complexityScore: 20,
    duplicationPercentage: 4,
    graphReliability: {
      edges: [],
      resolvedEdges: 5,
      unresolvedImportSpecifiers: 1,
      unresolvedSamples: [],
    },
    languages: ["TypeScript", "Go"],
    onboardingScore: 60,
    publicExports: 9,
    securityScore: 74,
    techDebtScore: 30,
    totalLoc: 1000,
  },
  projectMap: {
    languageBreakdown: undefined,
    modules: [{ dependencies: [], path: "src/core.ts", responsibility: "Core", type: "module" }],
    overview: "Mapper overview text",
  },
  sections: {
    api_reference: {
      confidence: 80,
      estimatedOperations: 2,
      evidencePaths: [],
      frameworks: [],
      publicSurfacePaths: ["src/pub.ts"],
      routeSource: "extracted",
      routeSourceFiles: ["src/api.ts"],
      sampleRoutes: [],
      summary: ["Api summary"],
      title: "API",
      unknowns: [],
    },
    architecture: {
      confidence: 80,
      dependencyCycles: 0,
      dependencyHotspots: [],
      evidencePaths: [],
      graphReliability: { resolvedEdges: 5, unresolvedImportSpecifiers: 1 },
      modules: [
        {
          apiSurface: 1,
          categories: ["runtime-source"],
          exports: 2,
          path: "src/core.ts",
          upstreamCallers: [],
        },
      ],
      orphanModules: ["src/orphan.ts"],
      primaryEntrypoints: ["src/main.ts"],
      summary: ["Arch summary"],
      title: "Arch",
      unknowns: [],
    },
    onboarding: {
      apiPaths: ["src/api-route.ts"],
      confidence: 70,
      configPaths: ["config/app.json"],
      evidencePaths: [],
      firstLookPaths: ["src/first.ts"],
      newcomerSteps: ["Read"],
      riskPaths: [],
      summary: ["Onboarding summary"],
      title: "Onboarding",
      unknowns: [],
    },
    overview: {
      confidence: 70,
      configFiles: [],
      evidencePaths: [],
      primaryEntrypoints: ["src/main.ts"],
      primaryModules: ["src/core.ts"],
      repositoryKind: "service",
      stackProfile: ["TypeScript"],
      summary: ["Overview summary"],
      title: "Overview",
      unknowns: [],
    },
    risks: {
      confidence: 70,
      derivedScores: {},
      evidencePaths: [],
      findings: [],
      hotspots: [{ path: "src/hot.ts", score: 4 }],
      rawMetrics: {},
      summary: ["Risk summary"],
      title: "Risks",
      unknowns: [],
    },
  },
} as unknown as ArchitectDigest;

const EXPECTED_PREFERRED_PATHS = [
  "src/main.ts",
  "src/core.ts",
  "src/orphan.ts",
  "src/api.ts",
  "src/pub.ts",
  "src/hot.ts",
  "src/first.ts",
  "src/api-route.ts",
  "config/app.json",
  "src/fact.ts",
  "src/finding.ts",
];

const VALID_FILES = [{ content: "export const app = 1;\n", path: "src/app.ts" }];

type ArchitectCall = {
  attemptMetadata: Record<string, unknown>;
  models: unknown[];
  outputSchema: unknown;
  prompt: string;
  providerOptions: { google: { safetySettings: unknown } };
  system: string;
  taskType: string;
  tools: unknown;
};

function firstCall(): ArchitectCall {
  const [call] = callWithFallback.mock.calls;
  if (call == null) {
    throw new Error("expected callWithFallback to have been called");
  }
  return call[0] as ArchitectCall;
}

async function runArchitect({
  instructions,
  language = "English",
  sentinelStatus = "SAFE",
}: {
  instructions?: string;
  language?: string;
  sentinelStatus?: "SAFE" | "UNSAFE";
} = {}) {
  return executeArchitectPhase(
    VALID_FILES,
    DIGEST,
    "analysis-1",
    instructions,
    sentinelStatus,
    language,
    "repo-1",
    "user-1",
    "workspace-1",
    "main",
  );
}

describe("executeArchitectPhase", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    edgeConfigGet.mockResolvedValue(MODELS_CONFIG);
    buildRepositoryToolProfile.mockReturnValue(REPOSITORY_TOOLS);
    buildStageContextPack.mockResolvedValue({
      context: CONTEXT,
      debug: { dropped: [], selectedEvidencePaths: ["src/app.ts"], selectedTokens: 12 },
    });
    callWithFallback.mockResolvedValue({
      executive_summary: {
        architecture_style: "Hexagonal",
        purpose: "Tax engine",
        stack_details: ["TypeScript"],
      },
    });
  });

  describe("context assembly", () => {
    it("selects the architect context from digest-preferred paths", async () => {
      // breaks when: the digest stops feeding collectArchitectPreferredPaths
      await runArchitect();

      expect(buildStageContextPack).toHaveBeenCalledWith({
        files: VALID_FILES,
        preferredPaths: EXPECTED_PREFERRED_PATHS,
        stage: "architect",
      });
      expect(firstCall().prompt).toContain(CONTEXT);
    });

    it("fails the stage before any model call when context assembly fails", async () => {
      const failure = new Error("context budget exploded");
      buildStageContextPack.mockRejectedValue(failure);

      await expect(runArchitect()).rejects.toBe(failure);
      expect(callWithFallback).not.toHaveBeenCalled();
    });
  });

  describe("model call", () => {
    it("requests the powerful, architect and fallback tiers in order", async () => {
      await runArchitect();

      const call = firstCall();
      expect(call.models).toEqual([
        { id: "gemini-3.0-pro", provider: "google" },
        { id: "gemini-3.0-flash", provider: "google" },
        { id: "gemini-2.0-flash", provider: "google" },
      ]);
      expect(call.outputSchema).toBe(aiGenerationSchema);
      expect(call.taskType).toBe("reasoning");
      expect(call.providerOptions.google.safetySettings).toBe(SAFETY_SETTINGS);
      expect(call.tools).toBe(REPOSITORY_TOOLS);
      expect(buildRepositoryToolProfile).toHaveBeenCalledWith(
        "architect",
        "user-1",
        "workspace-1",
        "repo-1",
        "main",
      );
      expect(call.attemptMetadata).toMatchObject({
        analysisId: "analysis-1",
        phase: "architect",
      });
    });

    it("passes the digest, context, instructions and sentinel verdict into the prompt", async () => {
      await runArchitect({ instructions: "focus on payments", sentinelStatus: "UNSAFE" });

      const { prompt } = firstCall();
      expect(prompt).toContain('"overview":"Mapper overview text"');
      expect(prompt).toContain("src/core.ts");
      expect(prompt).toContain(CONTEXT);
      expect(prompt).toContain("focus on payments");
      expect(prompt).toContain('<user_instructions status="UNSAFE">');
    });

    it("uses the default focus instruction when none is supplied", async () => {
      await runArchitect();

      const { prompt } = firstCall();
      expect(prompt).toContain("Focus on critical business logic and security.");
      expect(prompt).toContain('<user_instructions status="SAFE">');
    });

    it("localizes the system prompt", async () => {
      await runArchitect({ language: "Russian" });

      const { system } = firstCall();
      expect(system).toContain("Output ALL text in **Russian**.");
      expect(system).toContain("Static Code Auditor");
    });
  });

  describe("successful reasoning", () => {
    it("returns the normalized report and stamps the llm runtime", async () => {
      callWithFallback.mockResolvedValue({
        analysisRuntime: {
          architect: { source: "llm", status: "partial" },
          mapper: { source: "llm", status: "partial" },
        },
        executive_summary: {
          architecture_style: "Hexagonal",
          purpose: "Tax engine",
          stack_details: ["TypeScript"],
        },
        findings: [
          {
            category: "security",
            confidence: 90,
            evidence: [{ path: "src/core.ts" }],
            id: "f1",
            score: 88,
            severity: "CRITICAL",
            suggestedNextChange: "Rotate secret",
            summary: "Secret in source",
            title: "Secret in source",
            whyItMatters: "Credential leak",
          },
        ],
        sections: {
          api_structure: "api",
          data_flow: "flow",
          security_audit: { risks: ["r1"], score: 12 },
        },
      });

      const result = await runArchitect();

      expect(result.executive_summary.architecture_style).toBe("Hexagonal");
      expect(result.findings?.[0]?.severity).toBe("CRITICAL");
      expect(result.sections.security_audit.score).toBe(10);
      expect(result.analysisRuntime).toEqual({
        architect: { source: "llm", status: "success" },
        mapper: { source: "llm", status: "success" },
      });
    });
  });

  describe("failure handling", () => {
    it("builds a deterministic report and a partial runtime on a schema mismatch", async () => {
      callWithFallback.mockRejectedValue(
        Object.assign(new Error("no object generated"), { name: "AI_NoObjectGeneratedError" }),
      );

      const result = await runArchitect();

      expect(result.analysisRuntime).toEqual({
        architect: { reason: "schema_mismatch_fallback", source: "llm", status: "partial" },
        mapper: { source: "llm", status: "success" },
      });
      expect(result.executive_summary).toEqual({
        architecture_style: "Mapper overview text",
        key_innovations: [],
        purpose: "Arch summary",
        stack_details: ["TypeScript", "Go"],
      });
      expect(result.onboarding_guide).toEqual({
        prerequisites: ["Clone repository", "Install dependencies"],
        setup_steps: ["Onboarding summary"],
      });
      expect(result.findings).toEqual([
        {
          category: "security",
          confidence: 70,
          evidence: [{ path: "src/finding.ts" }],
          id: "finding-1",
          remediation_plan: [],
          score: 80,
          severity: "HIGH",
          suggestedNextChange: "Review flagged area",
          summary: "Finding summary",
          title: "Finding",
          whyItMatters: "Finding summary",
        },
      ]);
      expect(result.repository_facts).toEqual([
        {
          category: "security",
          confidence: "high",
          detail: "Fact",
          evidence: [{ path: "src/fact.ts" }],
          id: "fact-1",
          impact_area: "",
          title: "Fact",
        },
      ]);
      expect(result.sections.api_structure).toBe("Api summary");
      expect(result.sections.data_flow).toBe("Arch summary");
      expect(result.sections.security_audit).toEqual({
        attack_surface_analysis: "",
        risks: ["Risk summary"],
        score: 7,
      });
    });

    it("rethrows non-schema model failures", async () => {
      const failure = new Error("provider overloaded");
      callWithFallback.mockRejectedValue(failure);

      await expect(runArchitect()).rejects.toBe(failure);
    });
  });
});
