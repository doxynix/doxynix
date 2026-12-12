import { beforeEach, describe, expect, it, vi } from "vitest";

const { taskLog, triggerByTaskAndWait } = vi.hoisted(() => ({
  taskLog: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warn: vi.fn() },
  triggerByTaskAndWait: vi.fn(),
}));

// `writer.tasks.ts` builds real `task()` handles at import time (needs a live Trigger
// connection); only the ids are read here, so stub them.
vi.mock("@trigger.dev/sdk", () => ({
  batch: { triggerByTaskAndWait },
  queue: vi.fn(() => ({})),
  task: vi.fn((config: { id: string }) => ({ ...config })),
}));

vi.mock("@/server/utils/task-logger", () => ({ taskLogger: taskLog }));

vi.mock("../logic/context-manager", () => ({
  buildStageContextPack: vi.fn(async () => ({
    context: "",
    debug: { dropped: [], selectedEvidencePaths: [], selectedTokens: 1 },
  })),
}));

import { DocType } from "@doxynix/shared";
import type { Repo } from "@prisma/client";

import { buildStageContextPack } from "../logic/context-manager";
import { orchestrateWriterTasks } from "./writer-orchestrator";

type BatchJob = {
  options?: { concurrencyKey: string };
  payload: Record<string, unknown>;
  task: { id: string };
};

const EMPTY_DOC_INPUT = {
  api: {
    entrypoints: [],
    frameworkFacts: [],
    publicSurfacePaths: [],
    routeInventory: {
      estimatedOperations: 0,
      frameworks: [],
      httpRoutes: [],
      rpcProcedures: 0,
      source: "extracted" as const,
      sourceFiles: [],
    },
  },
  architecture: {
    dependencyCycles: [],
    dependencyHotspots: [],
    graphReliability: {
      edges: [{ fromPath: "a", kind: "internal" as const, resolved: true, specifier: "./a" }],
      resolvedEdges: 1,
      unresolvedImportSpecifiers: 0,
      unresolvedSamples: [],
    },
    modules: [],
    orphanModules: [],
  },
  codebase: {
    configFiles: [],
    fileCategoryBreakdown: [],
    frameworkFacts: [],
    languages: { distribution: [], heuristic: [], treeSitter: [], typeScriptAst: [] },
    totalFiles: 0,
  },
  report: {
    audiences: [],
    focusSections: [],
    primaryEntrypoints: [],
    secondaryEntrypoints: [],
    stackProfile: [],
  },
  risks: { changeCoupling: [], hotspots: [] },
  sections: {
    api_reference: {
      audience: "mixed" as const,
      body: { endpoints: [], publicSurfacePaths: [] },
      confidence: 0,
      evidencePaths: [],
    },
    architecture: {
      audience: "mixed" as const,
      body: { dependencyHotspots: [], modules: [], primaryEntrypoints: [] },
      confidence: 0,
      evidencePaths: [],
    },
    onboarding: {
      audience: "mixed" as const,
      body: { apiPaths: [], configPaths: [], firstLookPaths: [], newcomerSteps: [], riskPaths: [] },
      confidence: 0,
      evidencePaths: [],
    },
    overview: {
      audience: "mixed" as const,
      body: { configFiles: [], primaryModules: [], repositoryKind: "unknown", stackProfile: [] },
      confidence: 0,
      evidencePaths: [],
    },
    risks: { audience: "mixed" as const, body: { risks: [] }, confidence: 0, evidencePaths: [] },
  },
};

const EVIDENCE = {
  dependencyGraph: {
    edges: [{ fromPath: "a", kind: "internal" as const, resolved: true, specifier: "./a" }],
    resolvedEdges: 1,
    unresolvedImportSpecifiers: 0,
    unresolvedSamples: [],
  },
  languageStats: [],
  routeInventory: EMPTY_DOC_INPUT.api.routeInventory,
} as unknown as Parameters<typeof orchestrateWriterTasks>[2];

const HARD_METRICS = {
  changeCoupling: [],
  churnHotspots: [],
  dependencyCycles: [],
  dependencyHotspots: [],
  documentationInput: EMPTY_DOC_INPUT,
  graphReliability: EVIDENCE.dependencyGraph,
  mostComplexFiles: [],
  orphanModules: [],
  securityFindings: [],
  teamRoles: [],
} as unknown as Parameters<typeof orchestrateWriterTasks>[3];

const REPO = { defaultBranch: "main", id: "r1", name: "r", owner: "o" } as unknown as Repo;

const AI_RESULT = {} as unknown as Parameters<typeof orchestrateWriterTasks>[1];

async function runOrchestrator() {
  triggerByTaskAndWait.mockResolvedValue({ runs: [] });
  await orchestrateWriterTasks(
    [{ content: "export const a = 1;", path: "src/a.ts" }],
    AI_RESULT,
    EVIDENCE,
    HARD_METRICS,
    "analysis-1",
    [DocType.README],
    REPO,
    "user-1",
    "English",
  );
  return triggerByTaskAndWait.mock.calls[0]?.[0] as BatchJob[];
}

describe("orchestrateWriterTasks engineering dossier strip", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Pins the observable contract only — the cast/type fix itself is compile-time. Edges
  // must never reach the LLM prompt, and `sections` must be gone rather than `null`.
  it("empties the top-level and architecture graphReliability edges in the writer payload", async () => {
    const jobs = await runOrchestrator();

    expect(jobs).toHaveLength(1);
    const payload = JSON.parse(String(jobs[0]?.payload.engineeringDossierPayload)) as {
      documentationInput: { architecture: { graphReliability: { edges?: unknown[] } } };
      graphReliability: { edges?: unknown[] };
    };

    // `compactPayload` drops empty arrays entirely, so an emptied `edges` is absent from
    // the serialized payload — which is the point: the edges never reach the LLM prompt.
    expect(payload.graphReliability.edges).toBeUndefined();
    expect(payload.documentationInput.architecture.graphReliability.edges).toBeUndefined();
  });

  it("drops documentationInput.sections entirely rather than nulling it", async () => {
    const jobs = await runOrchestrator();

    const payload = JSON.parse(String(jobs[0]?.payload.engineeringDossierPayload)) as {
      documentationInput: Record<string, unknown>;
    };

    expect(Object.hasOwn(payload.documentationInput, "sections")).toBe(false);
  });

  it("never emits a risks.graphReliability, which the snapshot does not define", async () => {
    const jobs = await runOrchestrator();

    const payload = JSON.parse(String(jobs[0]?.payload.engineeringDossierPayload)) as {
      documentationInput: { risks?: Record<string, unknown> };
    };

    // `risks` is `{ changeCoupling, hotspots }` on the snapshot, so writing a
    // `graphReliability` there was unreachable dead code.
    expect(payload.documentationInput.risks?.graphReliability).toBeUndefined();
  });

  it("leaves the caller's own dossier untouched", async () => {
    await runOrchestrator();

    expect(EMPTY_DOC_INPUT.architecture.graphReliability.edges).toHaveLength(1);
    expect(EVIDENCE.dependencyGraph.edges).toHaveLength(1);
  });
});

const STAGE_TOKENS: Record<string, number> = {
  writer_api: 222,
  writer_architecture: 333,
  writer_contributing: 444,
  writer_readme: 111,
};

const ALL_DOCS = [
  DocType.README,
  DocType.API,
  DocType.ARCHITECTURE,
  DocType.CONTRIBUTING,
  DocType.CHANGELOG,
];

async function runFor(docs: DocType[], runs: unknown[] = []) {
  const analysisResult = {} as unknown as Parameters<typeof orchestrateWriterTasks>[1];
  triggerByTaskAndWait.mockResolvedValue({ runs });

  const result = await orchestrateWriterTasks(
    [{ content: "export const a = 1;", path: "src/a.ts" }],
    analysisResult,
    EVIDENCE,
    HARD_METRICS,
    "analysis-1",
    docs,
    REPO,
    "user-1",
    "English",
  );

  return {
    analysisResult,
    jobs: (triggerByTaskAndWait.mock.calls[0]?.[0] ?? []) as BatchJob[],
    result,
  };
}

function stageContext() {
  vi.mocked(buildStageContextPack).mockImplementation(async ({ stage }) => ({
    context: `ctx:${stage}`,
    debug: {
      budgetChars: undefined,
      budgetTokens: 10_000,
      dropped: [],
      overflowPrevented: false,
      selected: [],
      selectedChars: undefined,
      selectedEvidencePaths: [`evidence/${stage}.ts`],
      selectedTokens: STAGE_TOKENS[stage] ?? 0,
      stage,
    },
  }));
}

function jobFor(jobs: BatchJob[], taskId: string): BatchJob {
  const job = jobs.find((candidate) => candidate.task.id === taskId);
  if (job == null) {
    throw new Error(`expected a batch job for ${taskId}`);
  }
  return job;
}

describe("orchestrateWriterTasks requested-doc selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("schedules only the writers whose document type was requested", async () => {
    const { jobs } = await runFor([DocType.API, DocType.ARCHITECTURE]);

    expect(jobs.map((job) => job.task.id)).toEqual(["write-api", "write-architecture"]);
    expect(jobs.map((job) => job.options?.concurrencyKey)).toEqual([
      "user-writers-user-1",
      "user-writers-user-1",
    ]);
  });

  it("carries the architecture-only inputs on the architecture job alone", async () => {
    const { jobs } = await runFor([DocType.API, DocType.ARCHITECTURE]);

    const architecture = jobFor(jobs, "write-architecture").payload;
    expect(Object.keys(architecture)).toEqual(
      expect.arrayContaining(["moduleContext", "onboardingPayload", "risksPayload"]),
    );

    const api = jobFor(jobs, "write-api").payload;
    expect(api).not.toHaveProperty("moduleContext");
    expect(api).not.toHaveProperty("risksPayload");
  });

  it("skips the whole batch and returns empty assets when nothing is requested", async () => {
    // breaks when: the empty-request guard starts calling the batch anyway
    const { result } = await runFor([]);

    expect(triggerByTaskAndWait).not.toHaveBeenCalled();
    expect(result).toStrictEqual({
      generatedApiMarkdown: undefined,
      generatedArchitecture: undefined,
      generatedChangelog: undefined,
      generatedContributing: undefined,
      generatedReadme: undefined,
      swaggerYaml: undefined,
    });
  });

  it("routes the changelog job through its own payload shape", async () => {
    const { jobs, analysisResult } = await runFor([DocType.CHANGELOG]);

    const changelog = jobFor(jobs, "write-changelog").payload;
    expect(Object.keys(changelog).sort()).toEqual([
      "analysisId",
      "analysisResult",
      "language",
      "repo",
      "userId",
    ]);
    expect(changelog.analysisResult).toBe(analysisResult);
    expect(changelog.repo).toBe(REPO);
  });
});

describe("orchestrateWriterTasks per-writer budget split", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stageContext();
  });

  it("passes each writer its own context and selected-token budget", async () => {
    // breaks when: every job starts sharing one context pack or one token count
    const { jobs } = await runFor(ALL_DOCS);

    const expectations: Array<[string, string, number]> = [
      ["write-readme", "writer_readme", 111],
      ["write-api", "writer_api", 222],
      ["write-architecture", "writer_architecture", 333],
      ["write-contributing", "writer_contributing", 444],
    ];

    for (const [taskId, stage, tokens] of expectations) {
      const payload = jobFor(jobs, taskId).payload;
      expect(payload.context).toBe(`ctx:${stage}`);
      expect(payload.selectedTokens).toBe(tokens);
      expect(payload.allowedPaths).toContain(`evidence/${stage}.ts`);
    }

    expect(jobFor(jobs, "write-changelog").payload).not.toHaveProperty("selectedTokens");
  });

  it("serializes each writer's allow-list as a JSON array including dossier paths", async () => {
    const { jobs } = await runFor([DocType.README]);

    const allowedPaths = JSON.parse(String(jobFor(jobs, "write-readme").payload.allowedPaths)) as
      | string[]
      | unknown;
    expect(Array.isArray(allowedPaths)).toBe(true);
    expect(allowedPaths).toContain("evidence/writer_readme.ts");
    expect(new Set(allowedPaths as string[]).size).toBe((allowedPaths as string[]).length);
  });
});

describe("orchestrateWriterTasks batch result mapping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps run outcomes into assets and the runtime writer statuses", async () => {
    // breaks when: a failed run is reported as present content, or a missing run as anything
    // other than "missing"
    const runs = [
      {
        ok: true,
        output: { content: "# README", name: "readme", status: "llm" },
        taskIdentifier: "write-readme",
      },
      { error: new Error("quota exhausted"), ok: false, taskIdentifier: "write-api" },
      {
        ok: true,
        output: { content: "", name: "changelog", status: "missing" },
        taskIdentifier: "write-changelog",
      },
    ];

    const { analysisResult, result } = await runFor(
      [DocType.README, DocType.API, DocType.CHANGELOG],
      runs,
    );

    expect(result.generatedReadme).toBe("# README");
    expect(result.generatedApiMarkdown).toBeUndefined();
    expect(result.generatedChangelog).toBe("");
    expect(result.generatedArchitecture).toBeUndefined();
    expect(result.generatedContributing).toBeUndefined();
    expect(analysisResult.analysisRuntime?.writers).toEqual({
      api: "failed",
      architecture: "missing",
      changelog: "missing",
      contributing: "missing",
      readme: "llm",
    });
  });
});

describe("orchestrateWriterTasks swagger extraction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function apiRuns(content: string) {
    return [
      {
        ok: true,
        output: { content, name: "api", status: "llm" },
        taskIdentifier: "write-api",
      },
    ];
  }

  it("lifts the OpenAPI yaml block out of the API markdown", async () => {
    // breaks when: the spec stays embedded in the document or the fence markers leak into it
    const { result } = await runFor(
      [DocType.API],
      apiRuns(
        "# Public Interface & Contracts\n## Interface Map\ntext\n# OpenAPI Specification\n```yaml\nopenapi: 3.0.0\ninfo: {}\n```",
      ),
    );

    expect(result.swaggerYaml).toBe("openapi: 3.0.0\ninfo: {}");
    expect(result.generatedApiMarkdown).toBe(
      "# Public Interface & Contracts\n## Interface Map\ntext\n# OpenAPI Specification",
    );
    expect(result.generatedApiMarkdown).not.toContain("openapi: 3.0.0");
  });

  it("accepts a yml fence and leaves markdown without a spec header untouched", async () => {
    const yml = await runFor(
      [DocType.API],
      apiRuns("# OpenAPI Specification\n```yml\nopenapi: 3.1.0\n```"),
    );
    expect(yml.result.swaggerYaml).toBe("openapi: 3.1.0");

    const plain = await runFor(
      [DocType.API],
      apiRuns("# Public Interface & Contracts\n## Endpoints / Exports\nnone"),
    );
    expect(plain.result.swaggerYaml).toBeUndefined();
    expect(plain.result.generatedApiMarkdown).toBe(
      "# Public Interface & Contracts\n## Endpoints / Exports\nnone",
    );
  });

  it("extracts a spec header that does not start at column zero", async () => {
    // breaks when: the sentinel check treats a leading blank line as "no header", or the header
    // matcher only tolerates a single space around the words.
    const content = "\n#  OpenAPI   Specification\n```yaml\nopenapi: 3.0.0\n```";
    const { result } = await runFor([DocType.API], apiRuns(content));

    expect(result.swaggerYaml).toBe("openapi: 3.0.0");
  });

  it("leaves a plain code fence untouched", async () => {
    // breaks when: a non-yaml fence is mistaken for the spec block and stripped.
    const content = "# OpenAPI Specification\n```ts\nconst x = 1;\n```";
    const { result } = await runFor([DocType.API], apiRuns(content));

    expect(result.swaggerYaml).toBeUndefined();
    expect(result.generatedApiMarkdown).toBe(content);
  });
});

type Metrics = Parameters<typeof orchestrateWriterTasks>[3];
type Evidence = Parameters<typeof orchestrateWriterTasks>[2];

function metricsWith(
  documentationInput: unknown,
  overrides: Record<string, unknown> = {},
): Metrics {
  return { ...HARD_METRICS, documentationInput, ...overrides } as unknown as Metrics;
}

async function runPipeline(options: {
  docs: DocType[];
  evidence?: Evidence;
  metrics?: Metrics;
  runs?: unknown[];
}) {
  const analysisResult = {} as unknown as Parameters<typeof orchestrateWriterTasks>[1];
  triggerByTaskAndWait.mockResolvedValue({ runs: options.runs ?? [] });

  const result = await orchestrateWriterTasks(
    [{ content: "export const a = 1;", path: "src/a.ts" }],
    analysisResult,
    options.evidence ?? EVIDENCE,
    options.metrics ?? HARD_METRICS,
    "analysis-1",
    options.docs,
    REPO,
    "user-1",
    "English",
  );

  return {
    analysisResult,
    jobs: (triggerByTaskAndWait.mock.calls.at(-1)?.[0] ?? []) as BatchJob[],
    result,
  };
}

const SECTION_MARKERS = {
  api: "API_SECTION_MARKER",
  architecture: "ARCHITECTURE_SECTION_MARKER",
  onboarding: "ONBOARDING_SECTION_MARKER",
  overview: "OVERVIEW_SECTION_MARKER",
  risks: "RISKS_SECTION_MARKER",
} as const;

function markedDocumentationInput() {
  const { sections } = EMPTY_DOC_INPUT;

  return {
    ...EMPTY_DOC_INPUT,
    codebase: { ...EMPTY_DOC_INPUT.codebase, configFiles: ["cfg/root.json"] },
    sections: {
      api_reference: {
        ...sections.api_reference,
        evidencePaths: ["ev/api.ts"],
        section: "api_reference",
        summary: [],
        title: SECTION_MARKERS.api,
        unknowns: [],
      },
      architecture: {
        ...sections.architecture,
        evidencePaths: ["ev/arch.ts"],
        section: "architecture",
        summary: [],
        title: SECTION_MARKERS.architecture,
        unknowns: [],
      },
      onboarding: {
        ...sections.onboarding,
        body: { ...sections.onboarding.body, configPaths: ["cfg/onboard.json"] },
        evidencePaths: ["ev/onboard.ts"],
        section: "onboarding",
        summary: [],
        title: SECTION_MARKERS.onboarding,
        unknowns: [],
      },
      overview: {
        ...sections.overview,
        body: { ...sections.overview.body, configFiles: ["cfg/overview.json"] },
        evidencePaths: ["ev/overview.ts"],
        section: "overview",
        summary: [],
        title: SECTION_MARKERS.overview,
        unknowns: [],
      },
      risks: {
        ...sections.risks,
        evidencePaths: ["ev/risks.ts", "ev/risks-only.ts"],
        section: "risks",
        summary: [],
        title: SECTION_MARKERS.risks,
        unknowns: [],
      },
    },
  };
}

function dependencyDocumentationInput() {
  const { architecture } = EMPTY_DOC_INPUT.sections;

  return {
    ...EMPTY_DOC_INPUT,
    sections: {
      ...EMPTY_DOC_INPUT.sections,
      architecture: {
        ...architecture,
        body: {
          ...architecture.body,
          dependencyHotspots: [{ exports: 1, inbound: 0, outbound: 1, path: "src/hot.ts" }],
          modules: [
            {
              apiSurface: 2,
              categories: [],
              exports: 1,
              parseTier: "heuristic" as const,
              path: "src/a.ts",
              upstreamCallers: [],
            },
            {
              apiSurface: 1,
              categories: [],
              exports: 1,
              parseTier: "tree-sitter" as const,
              path: "src/b.ts",
              upstreamCallers: ["src/a.ts"],
            },
          ],
          primaryEntrypoints: ["src/main.ts"],
        },
      },
    },
  };
}

const DEPENDENCY_GRAPH = {
  edges: [
    {
      fromPath: "src/a.ts",
      kind: "internal" as const,
      resolved: true,
      specifier: "../b",
      toPath: "src/b.ts",
    },
    { fromPath: "src/b.ts", kind: "internal" as const, resolved: false, specifier: "./missing" },
    { fromPath: "src/c.ts", kind: "external" as const, resolved: true, specifier: "react" },
    { fromPath: "src/d.ts", kind: "internal" as const, resolved: true, specifier: "./e" },
  ],
  resolvedEdges: 1,
  unresolvedImportSpecifiers: 2,
  unresolvedSamples: [{ fromPath: "src/b.ts", specifier: "./missing" }],
};

const apiWriterRuns = (content: string) => [
  { ok: true, output: { content, name: "api", status: "llm" }, taskIdentifier: "write-api" },
];

describe("orchestrateWriterTasks section routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stageContext();
  });

  it("gives each writer only the sections it documents", async () => {
    // breaks when: two writers start sharing a payload, e.g. API sections reach the README.
    const { jobs } = await runPipeline({
      docs: ALL_DOCS,
      metrics: metricsWith(markedDocumentationInput()),
    });
    const bodyOf = (taskId: string) => String(jobFor(jobs, taskId).payload.payload);

    const readme = bodyOf("write-readme");
    expect(readme).toContain(SECTION_MARKERS.overview);
    expect(readme).toContain(SECTION_MARKERS.onboarding);
    expect(readme).toContain(SECTION_MARKERS.architecture);
    expect(readme).not.toContain(SECTION_MARKERS.api);
    expect(readme).not.toContain(SECTION_MARKERS.risks);

    const api = bodyOf("write-api");
    expect(api).toContain(SECTION_MARKERS.api);
    expect(api).not.toContain(SECTION_MARKERS.architecture);
    expect(api).not.toContain(SECTION_MARKERS.overview);

    const contributing = bodyOf("write-contributing");
    expect(contributing).toContain(SECTION_MARKERS.onboarding);
    expect(contributing).toContain(SECTION_MARKERS.overview);
    expect(contributing).not.toContain(SECTION_MARKERS.api);
    expect(contributing).not.toContain(SECTION_MARKERS.architecture);

    const architecture = bodyOf("write-architecture");
    expect(architecture).toContain(SECTION_MARKERS.architecture);
    expect(architecture).not.toContain(SECTION_MARKERS.api);

    const architectureJob = jobFor(jobs, "write-architecture").payload;
    expect(String(architectureJob.risksPayload)).toContain(SECTION_MARKERS.risks);
    expect(String(architectureJob.onboardingPayload)).toContain(SECTION_MARKERS.onboarding);
  });

  it("builds the module dependency context from resolved internal edges only", async () => {
    // breaks when: an unresolved or external edge is counted as an internal dependency.
    const { jobs } = await runPipeline({
      docs: [DocType.ARCHITECTURE],
      evidence: { ...EVIDENCE, dependencyGraph: DEPENDENCY_GRAPH },
      metrics: metricsWith(dependencyDocumentationInput(), {
        graphReliability: DEPENDENCY_GRAPH,
      }),
    });

    const architectureJob = jobFor(jobs, "write-architecture").payload;
    const moduleContext = JSON.parse(String(architectureJob.moduleContext)) as {
      graphPartial: boolean;
      modules: Array<{
        graphPartial: boolean;
        inbound: string[];
        outbound: string[];
        path: string;
      }>;
      resolvedInternalEdges: number;
      unresolvedInternalImports: number;
    };

    expect(moduleContext.graphPartial).toBe(true);
    expect(moduleContext.resolvedInternalEdges).toBe(1);
    expect(moduleContext.unresolvedInternalImports).toBe(2);
    expect(moduleContext.modules).toEqual([
      { graphPartial: true, path: "src/main.ts" },
      { graphPartial: true, outbound: ["src/b.ts"], path: "src/a.ts" },
      { graphPartial: true, inbound: ["src/a.ts"], path: "src/b.ts" },
      { graphPartial: true, path: "src/hot.ts" },
    ]);

    const allowedPaths = JSON.parse(String(architectureJob.allowedPaths)) as string[];
    for (const path of ["src/main.ts", "src/a.ts", "src/b.ts", "src/hot.ts"]) {
      expect(allowedPaths).toContain(path);
    }
  });

  it("prefers the metrics graph reliability over the evidence snapshot", async () => {
    // breaks when: a recomputed metric is overridden by the raw evidence numbers.
    const fromMetrics = await runPipeline({
      docs: [DocType.README],
      metrics: metricsWith(EMPTY_DOC_INPUT, {
        graphReliability: {
          resolvedEdges: 9,
          unresolvedImportSpecifiers: 4,
          unresolvedSamples: [{ fromPath: "m.ts", specifier: "m" }],
        },
      }),
    });
    const metricsPayload = JSON.parse(
      String(jobFor(fromMetrics.jobs, "write-readme").payload.engineeringDossierPayload),
    ) as { graphReliability: Record<string, unknown> };

    expect(metricsPayload.graphReliability).toEqual({
      resolvedEdges: 9,
      unresolvedImportSpecifiers: 4,
      unresolvedSamples: [{ fromPath: "m.ts", specifier: "m" }],
    });

    const fromEvidence = await runPipeline({
      docs: [DocType.README],
      metrics: metricsWith(EMPTY_DOC_INPUT, { graphReliability: undefined }),
    });
    const fallbackPayload = JSON.parse(
      String(jobFor(fromEvidence.jobs, "write-readme").payload.engineeringDossierPayload),
    ) as { graphReliability: Record<string, unknown> };

    expect(fallbackPayload.graphReliability).toEqual({
      resolvedEdges: 1,
      unresolvedImportSpecifiers: 0,
    });
  });

  it("keeps populated dossier arrays, drops empty placeholders, and allow-lists their paths", async () => {
    // breaks when: compactPayload stops dropping empty entries, or a dossier path source
    // stops reaching the writer's allow-list.
    const { jobs } = await runPipeline({
      docs: [DocType.README],
      metrics: metricsWith(EMPTY_DOC_INPUT, {
        changeCoupling: [{ commits: 3, fromPath: "src/x.ts", toPath: "src/y.ts" }, {}],
        churnHotspots: [{ churnScore: 2, commitsInWindow: 5, path: "src/h.ts" }],
        dependencyCycles: [["src/a.ts", "src/b.ts"], []],
        dependencyHotspots: [{ exports: 1, inbound: 1, outbound: 0, path: "src/d.ts" }],
        mostComplexFiles: ["src/c.ts"],
        orphanModules: ["src/o.ts"],
        securityFindings: [{ message: "hardcoded secret", path: "src/s.ts", severity: "error" }],
      }),
    });

    const readmeJob = jobFor(jobs, "write-readme").payload;
    const dossier = JSON.parse(String(readmeJob.engineeringDossierPayload)) as Record<
      string,
      unknown
    >;

    expect(dossier.changeCoupling).toEqual([
      { commits: 3, fromPath: "src/x.ts", toPath: "src/y.ts" },
    ]);
    expect(dossier.churnHotspots).toEqual([
      { churnScore: 2, commitsInWindow: 5, path: "src/h.ts" },
    ]);
    expect(dossier.dependencyCycles).toEqual([["src/a.ts", "src/b.ts"]]);
    expect(dossier.dependencyHotspots).toEqual([
      { exports: 1, inbound: 1, outbound: 0, path: "src/d.ts" },
    ]);
    expect(dossier.mostComplexFiles).toEqual(["src/c.ts"]);
    expect(dossier.orphanModules).toEqual(["src/o.ts"]);
    expect(dossier.securityFindings).toEqual([
      { message: "hardcoded secret", path: "src/s.ts", severity: "error" },
    ]);

    const allowedPaths = JSON.parse(String(readmeJob.allowedPaths)) as string[];
    for (const path of [
      "src/x.ts",
      "src/y.ts",
      "src/h.ts",
      "src/a.ts",
      "src/b.ts",
      "src/d.ts",
      "src/c.ts",
      "src/o.ts",
      "src/s.ts",
    ]) {
      expect(allowedPaths).toContain(path);
    }

    const withoutOptionalArrays = await runPipeline({
      docs: [DocType.README],
      metrics: metricsWith(EMPTY_DOC_INPUT, {
        changeCoupling: undefined,
        churnHotspots: undefined,
      }),
    });
    const fallbackDossier = JSON.parse(
      String(jobFor(withoutOptionalArrays.jobs, "write-readme").payload.engineeringDossierPayload),
    ) as Record<string, unknown>;

    expect(Object.hasOwn(fallbackDossier, "changeCoupling")).toBe(false);
    expect(Object.hasOwn(fallbackDossier, "churnHotspots")).toBe(false);
  });

  it("schedules writers in a fixed order whatever order the request lists them", async () => {
    // breaks when: the batch order starts following the caller's array, which changes which
    // writer wins the shared concurrency queue.
    const { jobs } = await runPipeline({
      docs: [
        DocType.CHANGELOG,
        DocType.CONTRIBUTING,
        DocType.ARCHITECTURE,
        DocType.API,
        DocType.README,
      ],
    });

    expect(jobs.map((job) => job.task.id)).toEqual([
      "write-readme",
      "write-api",
      "write-architecture",
      "write-contributing",
      "write-changelog",
    ]);
    expect(jobs.every((job) => job.options?.concurrencyKey === "user-writers-user-1")).toBe(true);
  });

  it("caps each writer's allow-list to keep the prompt bounded", async () => {
    // breaks when: the cap is dropped and the whole dossier path set reaches the prompt.
    const metrics = metricsWith(EMPTY_DOC_INPUT, {
      mostComplexFiles: Array.from({ length: 400 }, (_, index) => `src/gen/f${index}.ts`),
      securityFindings: [{ message: "m", path: "src/gen/f0.ts", severity: "warning" }],
    });

    const { jobs } = await runPipeline({ docs: [DocType.README], metrics });
    const allowedPaths = JSON.parse(
      String(jobFor(jobs, "write-readme").payload.allowedPaths),
    ) as string[];

    expect(allowedPaths.length).toBeLessThanOrEqual(180);
    expect(allowedPaths).toContain("src/gen/f0.ts");
    expect(allowedPaths).not.toContain("src/gen/f399.ts");
    expect(allowedPaths.filter((path) => path === "src/gen/f0.ts")).toHaveLength(1);
  });

  it("feeds each writer context the evidence of the sections it documents", async () => {
    // breaks when: a writer's preferred-path list loses a source, so its context is built from
    // the wrong evidence.
    await runPipeline({ docs: ALL_DOCS, metrics: metricsWith(markedDocumentationInput()) });

    const calls = vi.mocked(buildStageContextPack).mock.calls;
    const preferredFor = (stage: string): string[] => {
      const call = calls.find(([args]) => (args as { stage: string }).stage === stage);
      if (call == null) {
        throw new Error(`no context pack was built for ${stage}`);
      }
      return (call[0] as { preferredPaths: string[] }).preferredPaths;
    };

    expect(preferredFor("writer_architecture")).toEqual(
      expect.arrayContaining(["ev/arch.ts", "ev/risks.ts", "ev/onboard.ts"]),
    );
    expect(preferredFor("writer_architecture")).not.toContain("ev/api.ts");
    expect(preferredFor("writer_contributing")).toEqual(
      expect.arrayContaining(["cfg/root.json", "cfg/onboard.json", "cfg/overview.json"]),
    );
    expect(preferredFor("writer_readme")).toEqual(
      expect.arrayContaining(["ev/overview.ts", "ev/arch.ts"]),
    );
    expect(preferredFor("writer_readme")).not.toContain("ev/risks.ts");
  });

  it("allow-lists evidence paths that reach a writer only through the dossier", async () => {
    // breaks when: the dossier stops carrying the evidence of sections it does not assign directly.
    const { jobs } = await runPipeline({
      docs: [DocType.README],
      metrics: metricsWith(markedDocumentationInput()),
    });
    const allowedPaths = JSON.parse(
      String(jobFor(jobs, "write-readme").payload.allowedPaths),
    ) as string[];

    expect(allowedPaths).toContain("ev/risks-only.ts");
    expect(allowedPaths).toContain("ev/api.ts");
  });

  it("carries the owner and branch auth on every dossier-backed job", async () => {
    // breaks when: a writer job loses the repo/user identity it needs to commit on the right branch.
    const { jobs } = await runPipeline({ docs: ALL_DOCS });

    for (const taskId of [
      "write-readme",
      "write-api",
      "write-architecture",
      "write-contributing",
    ]) {
      expect(jobFor(jobs, taskId).payload).toMatchObject({
        branch: "main",
        repoId: "r1",
        userId: "user-1",
      });
    }
  });

  it("drops null and undefined leaves before serializing the dossier", async () => {
    // breaks when: compactPayload keeps an empty leaf, so the prompt grows with null holes.
    const { jobs } = await runPipeline({
      docs: [DocType.README],
      metrics: metricsWith(EMPTY_DOC_INPUT, {
        mostComplexFiles: [null, "src/keep.ts"],
        orphanModules: [undefined, "src/keep2.ts"],
        securityFindings: [{ extra: null, message: "m", path: "src/s.ts", severity: "error" }],
      }),
    });
    const dossier = JSON.parse(
      String(jobFor(jobs, "write-readme").payload.engineeringDossierPayload),
    ) as Record<string, unknown> & { securityFindings: Array<Record<string, unknown>> };

    expect(dossier.mostComplexFiles).toEqual(["src/keep.ts"]);
    expect(dossier.orphanModules).toEqual(["src/keep2.ts"]);
    expect(Object.hasOwn(dossier.securityFindings[0] as object, "extra")).toBe(false);
  });

  it("excludes external and unresolved edges even when they carry a target", async () => {
    // breaks when: an edge that is not a resolved internal import counts as a module dependency.
    const graph = {
      edges: [
        {
          fromPath: "src/main.ts",
          kind: "external" as const,
          resolved: true,
          specifier: "react",
          toPath: "src/ext.ts",
        },
        {
          fromPath: "src/hot.ts",
          kind: "internal" as const,
          resolved: false,
          specifier: "./x",
          toPath: "src/unresolved.ts",
        },
        {
          fromPath: "src/a.ts",
          kind: "internal" as const,
          resolved: true,
          specifier: "./b",
          toPath: "src/b.ts",
        },
      ],
      resolvedEdges: 1,
      unresolvedImportSpecifiers: 0,
      unresolvedSamples: [],
    };

    const { jobs } = await runPipeline({
      docs: [DocType.ARCHITECTURE],
      evidence: { ...EVIDENCE, dependencyGraph: graph },
      metrics: metricsWith(dependencyDocumentationInput(), { graphReliability: graph }),
    });
    const moduleContext = JSON.parse(
      String(jobFor(jobs, "write-architecture").payload.moduleContext),
    ) as {
      graphPartial: boolean;
      modules: Array<{ inbound: string[]; outbound: string[]; path: string }>;
    };

    expect(moduleContext.graphPartial).toBe(false);
    expect(moduleContext.modules).toEqual([
      { graphPartial: false, path: "src/main.ts" },
      { graphPartial: false, outbound: ["src/b.ts"], path: "src/a.ts" },
      { graphPartial: false, inbound: ["src/a.ts"], path: "src/b.ts" },
      { graphPartial: false, path: "src/hot.ts" },
    ]);
  });
});

describe("orchestrateWriterTasks writer outcomes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stageContext();
  });

  it("reports a failed writer by status without leaking its reason", async () => {
    // breaks when: the rejection reason starts flowing into the returned assets, or a failed
    // writer is reported as anything but "failed".
    const { analysisResult, result } = await runPipeline({
      docs: [DocType.API],
      runs: [
        { error: "quota exhausted for tenant-secret-42", ok: false, taskIdentifier: "write-api" },
      ],
    });

    expect(result.generatedApiMarkdown).toBeUndefined();
    expect(result.swaggerYaml).toBeUndefined();
    expect(analysisResult.analysisRuntime?.writers?.api).toBe("failed");
    expect(Object.keys(result).sort()).toEqual([
      "generatedApiMarkdown",
      "generatedArchitecture",
      "generatedChangelog",
      "generatedContributing",
      "generatedReadme",
      "swaggerYaml",
    ]);
    expect(JSON.stringify(result)).not.toContain("tenant-secret-42");
  });

  it("reports a writer that produced no content as missing", async () => {
    // breaks when: a successful run with no output is reported as generated content.
    const { analysisResult, result } = await runPipeline({
      docs: [DocType.README],
      runs: [{ ok: true, output: undefined, taskIdentifier: "write-readme" }],
    });

    expect(result.generatedReadme).toBeUndefined();
    expect(analysisResult.analysisRuntime?.writers?.readme).toBe("missing");
  });

  it("reports every requested writer as missing when no run comes back", async () => {
    // breaks when: an absent writer is reported with a stale status, or the swagger extractor
    // touches a document it never received.
    const { analysisResult, result } = await runPipeline({ docs: ALL_DOCS, runs: [] });

    expect(result).toStrictEqual({
      generatedApiMarkdown: undefined,
      generatedArchitecture: undefined,
      generatedChangelog: undefined,
      generatedContributing: undefined,
      generatedReadme: undefined,
      swaggerYaml: undefined,
    });
    expect(analysisResult.analysisRuntime?.writers).toStrictEqual({
      api: "missing",
      architecture: "missing",
      changelog: "missing",
      contributing: "missing",
      readme: "missing",
    });
  });

  it("leaves the API document untouched without a closed yaml fence", async () => {
    // breaks when: the extractor strips markdown on a false positive or trusts an unclosed fence.
    const headerWithoutFence =
      "# Public Interface & Contracts\n# OpenAPI Specification\nno fence follows";
    const noFence = await runPipeline({
      docs: [DocType.API],
      runs: apiWriterRuns(headerWithoutFence),
    });

    expect(noFence.result.swaggerYaml).toBeUndefined();
    expect(noFence.result.generatedApiMarkdown).toBe(headerWithoutFence);

    const unclosedFence = "# OpenAPI Specification\n```yaml\nopenapi: 3.0.0";
    const unclosed = await runPipeline({
      docs: [DocType.API],
      runs: apiWriterRuns(unclosedFence),
    });

    expect(unclosed.result.swaggerYaml).toBeUndefined();
    expect(unclosed.result.generatedApiMarkdown).toBe(unclosedFence);
  });
});
