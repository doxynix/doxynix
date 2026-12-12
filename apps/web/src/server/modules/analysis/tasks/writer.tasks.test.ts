import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  executeApi: vi.fn(),
  executeArchitecture: vi.fn(),
  executeChangelog: vi.fn(),
  executeContributing: vi.fn(),
  executeReadme: vi.fn(),
  runWriter: vi.fn(),
}));

vi.mock("@trigger.dev/sdk", () => ({
  task: (config: unknown) => config,
}));

vi.mock("@/server/utils/task-config", () => ({
  TASK_CONFIGS: { writers: {} },
}));

vi.mock("../ai/writer-runner", () => ({
  runWriterWithLimiter: mocks.runWriter,
}));

vi.mock("../ai/writer-tasks", () => ({
  executeApiWriter: mocks.executeApi,
  executeArchitectureWriter: mocks.executeArchitecture,
  executeChangelogWriter: mocks.executeChangelog,
  executeContributingWriter: mocks.executeContributing,
  executeReadmeWriter: mocks.executeReadme,
}));

import {
  apiTask,
  architectureTask,
  changelogTask,
  contributingTask,
  readmeTask,
} from "./writer.tasks";

const ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";
const USER_ID = "user-1";
const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

const INPUT = {
  allowedPaths: "src/**",
  analysisId: ANALYSIS_ID,
  branch: "release/2.0",
  context: "context",
  engineeringDossierPayload: "dossier",
  language: "en",
  payload: "payload",
  repoId: REPO_ID,
  selectedTokens: 12_000,
  userId: USER_ID,
  workspaceId: WORKSPACE_ID,
};

const WRITER_RESULT = { content: "written", name: "readme" as const, status: "llm" as const };

type Runnable = { run: (input: unknown) => Promise<unknown> };

const asRunnable = (task: unknown) => task as Runnable;

async function executeAfterLimiter(): Promise<unknown> {
  const call = mocks.runWriter.mock.calls.at(-1);
  const taskFn = call?.[2] as (() => Promise<unknown>) | undefined;
  if (!taskFn) {
    throw new Error("writer was not scheduled through the limiter");
  }
  return taskFn();
}

describe("writer tasks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.runWriter.mockResolvedValue(WRITER_RESULT);
    for (const execute of [
      mocks.executeApi,
      mocks.executeArchitecture,
      mocks.executeChangelog,
      mocks.executeContributing,
      mocks.executeReadme,
    ]) {
      execute.mockResolvedValue(WRITER_RESULT);
    }
  });

  it("registers every writer under its trigger id", () => {
    // breaks when: an id is renamed and already-triggered runs can no longer be routed.
    expect([
      readmeTask.id,
      apiTask.id,
      architectureTask.id,
      contributingTask.id,
      changelogTask.id,
    ]).toEqual([
      "write-readme",
      "write-api",
      "write-architecture",
      "write-contributing",
      "write-changelog",
    ]);
  });

  it.each([
    ["readme", readmeTask, mocks.executeReadme],
    ["api", apiTask, mocks.executeApi],
    ["contributing", contributingTask, mocks.executeContributing],
  ])("forwards the %s input to its executor in positional order", async (name, task, execute) => {
    const result = await asRunnable(task).run(INPUT);

    expect(mocks.runWriter).toHaveBeenCalledWith(name, INPUT, expect.any(Function));
    expect(result).toBe(WRITER_RESULT);

    await executeAfterLimiter();
    expect(execute).toHaveBeenCalledWith(
      ANALYSIS_ID,
      INPUT.payload,
      INPUT.engineeringDossierPayload,
      INPUT.context,
      INPUT.allowedPaths,
      INPUT.language,
      REPO_ID,
      USER_ID,
      WORKSPACE_ID,
      INPUT.branch,
    );
  });

  it("gives the architecture writer its extra context in the documented order", async () => {
    const architectureInput = {
      ...INPUT,
      moduleContext: "module-graph",
      onboardingPayload: "onboarding",
      risksPayload: "risks",
    };

    await asRunnable(architectureTask).run(architectureInput);

    expect(mocks.runWriter).toHaveBeenCalledWith(
      "architecture",
      architectureInput,
      expect.any(Function),
    );

    await executeAfterLimiter();
    expect(mocks.executeArchitecture).toHaveBeenCalledWith(
      ANALYSIS_ID,
      INPUT.payload,
      "risks",
      "onboarding",
      "module-graph",
      INPUT.engineeringDossierPayload,
      INPUT.context,
      INPUT.allowedPaths,
      INPUT.language,
      REPO_ID,
      USER_ID,
      WORKSPACE_ID,
      INPUT.branch,
    );
  });

  it("derives the changelog writer input from the repo row", async () => {
    // breaks when: the changelog reads a stale branch/workspace or loses its token reservation.
    const repo = { defaultBranch: "release/2.0", id: REPO_ID, workspaceId: WORKSPACE_ID };
    const analysisResult = { complexityScore: 3, findings: [] };

    await asRunnable(changelogTask).run({
      analysisId: ANALYSIS_ID,
      analysisResult,
      language: "en",
      repo,
      userId: USER_ID,
    });

    expect(mocks.runWriter).toHaveBeenCalledWith(
      "changelog",
      {
        allowedPaths: "",
        analysisId: ANALYSIS_ID,
        branch: "release/2.0",
        context: "",
        engineeringDossierPayload: "",
        language: "en",
        payload: "",
        repoId: REPO_ID,
        selectedTokens: 25_000,
        userId: USER_ID,
        workspaceId: WORKSPACE_ID,
      },
      expect.any(Function),
    );

    await executeAfterLimiter();
    expect(mocks.executeChangelog).toHaveBeenCalledWith(
      ANALYSIS_ID,
      analysisResult,
      USER_ID,
      repo,
      "en",
    );
  });

  it("passes the limiter result through unchanged", async () => {
    mocks.runWriter.mockResolvedValue({ error: "LLM down", name: "api", status: "failed" });

    await expect(asRunnable(apiTask).run(INPUT)).resolves.toEqual({
      error: "LLM down",
      name: "api",
      status: "failed",
    });
  });
});
