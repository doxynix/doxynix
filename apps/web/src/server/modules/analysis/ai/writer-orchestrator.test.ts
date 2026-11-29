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
    expect(result).toEqual({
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
});
