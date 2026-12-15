import { beforeEach, describe, expect, it, vi } from "vitest";

// Only system boundaries are mocked: the AI provider call, the remote model config, the
// repository tool registry, the GitHub client, Prisma and the app logger.
const {
  appLog,
  buildRepositoryToolProfile,
  callWithFallback,
  edgeConfigGet,
  getClientContext,
  prisma,
} = vi.hoisted(() => ({
  appLog: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  buildRepositoryToolProfile: vi.fn(),
  callWithFallback: vi.fn(),
  edgeConfigGet: vi.fn(),
  getClientContext: vi.fn(),
  prisma: { analysis: { findFirst: vi.fn() } },
}));

vi.mock("@vercel/global-config", () => ({ get: edgeConfigGet }));
vi.mock("@/server/utils/call", () => ({ callWithFallback }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: appLog }));
vi.mock("@/server/domain/ai/ai-tools", () => ({ buildRepositoryToolProfile }));
vi.mock("@/server/core/db", () => ({ prisma }));
vi.mock("@/server/core/github/github-client", () => ({ getClientContext }));

import type { Repo } from "@prisma/client";

import { SAFETY_SETTINGS } from "@/server/core/ai/ai-constants";

import type { AIResult } from "../engine/core/analysis-result.schemas";
import {
  executeApiWriter,
  executeArchitectureWriter,
  executeChangelogWriter,
  executeContributingWriter,
  executeReadmeWriter,
} from "./writer-tasks";

const WRITER_MODELS = ["gemini-3.0-flash", "gemini-2.0-flash"];
const MODELS_CONFIG = {
  AGENT: ["gemini-2.0-flash"],
  ARCHITECT: ["gemini-2.0-flash"],
  CARTOGRAPHER: ["gemini-2.0-flash"],
  FALLBACK: ["gemini-2.0-flash"],
  POWERFUL: ["gemini-2.0-flash"],
  SENTINEL: ["gemini-2.0-flash"],
  WRITER: WRITER_MODELS,
};

const REPOSITORY_TOOLS = { readFile: {}, searchCode: {} };
const ALLOWED_PATHS = '["src/a.ts","src/b.ts"]';
const ENGINEERING_DOSSIER = '{"moduleDependencyContext":{"modules":[]}}';
const CONTEXT = "src/a.ts: export const a = 1;";
const PAYLOAD = '{"analysis":"PAYLOAD_SENTINEL"}';

const SIMPLE_ARGS = [
  "analysis-1",
  PAYLOAD,
  ENGINEERING_DOSSIER,
  CONTEXT,
  ALLOWED_PATHS,
  "Russian",
  "repo-1",
  "user-1",
  "workspace-1",
  "release/1.0",
] as const;

type WriterCall = {
  attemptMetadata: Record<string, unknown>;
  models: unknown[];
  outputSchema: unknown;
  prompt: string;
  providerOptions: { google: { safetySettings: unknown } };
  stream: boolean;
  system: string;
  taskType: string;
  temperature: unknown;
  tools: unknown;
};

function callAt(index: number): WriterCall {
  const call = callWithFallback.mock.calls[index];
  if (call == null) {
    throw new Error(`expected callWithFallback call #${index}`);
  }
  return call[0] as WriterCall;
}

function lastCall(): WriterCall {
  return callAt(callWithFallback.mock.calls.length - 1);
}

// Sliced rather than built into a RegExp: the tag is dynamic, and a dynamic pattern is a ReDoS
// surface the security gate rejects even in a fixture helper.
function section(prompt: string, tag: string): string {
  const open = `<${tag}>\n<![CDATA[\n`;
  const close = `\n]]>\n</${tag}>`;
  const start = prompt.indexOf(open);
  const end = start === -1 ? -1 : prompt.indexOf(close, start + open.length);

  if (start === -1 || end === -1) {
    throw new Error(`expected a <${tag}> CDATA section in the prompt`);
  }

  return prompt.slice(start + open.length, end);
}

const SIMPLE_WRITERS = [
  {
    execute: executeReadmeWriter,
    name: "readme" as const,
    phase: "writer_readme",
  },
  {
    execute: executeApiWriter,
    name: "api" as const,
    phase: "writer_api",
  },
  {
    execute: executeContributingWriter,
    name: "contributing" as const,
    phase: "writer_contributing",
  },
];

describe("simple writers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    edgeConfigGet.mockResolvedValue(MODELS_CONFIG);
    buildRepositoryToolProfile.mockReturnValue(REPOSITORY_TOOLS);
    callWithFallback.mockResolvedValue("# Generated");
  });

  it.each(SIMPLE_WRITERS)(
    "sends the $name payload, dossier, context and allow-list into the prompt",
    async ({ execute }) => {
      // breaks when: a section is dropped from the user prompt builder
      await execute(...SIMPLE_ARGS);

      const { prompt } = callAt(0);
      expect(prompt).toContain("PAYLOAD_SENTINEL");
      expect(section(prompt, "engineering_dossier")).toBe(ENGINEERING_DOSSIER);
      expect(prompt).toContain(CONTEXT);
      expect(section(prompt, "allowed_repository_paths")).toBe(ALLOWED_PATHS);
    },
  );

  it.each(SIMPLE_WRITERS)(
    "routes $name through the creative writer model with repository tools",
    async ({ execute, phase }) => {
      await execute(...SIMPLE_ARGS);

      const call = callAt(0);
      expect(call.models).toEqual([
        { id: "gemini-3.0-flash", provider: "google" },
        { id: "gemini-2.0-flash", provider: "google" },
      ]);
      expect(call.outputSchema).toBeNull();
      expect(call.stream).toBe(false);
      expect(call.taskType).toBe("creative");
      expect(call.temperature).toBeUndefined();
      expect(call.providerOptions.google.safetySettings).toBe(SAFETY_SETTINGS);
      expect(call.tools).toBe(REPOSITORY_TOOLS);
      expect(buildRepositoryToolProfile).toHaveBeenCalledWith(
        phase,
        "user-1",
        "workspace-1",
        "repo-1",
        "release/1.0",
      );
      expect(call.attemptMetadata).toEqual({
        analysisId: "analysis-1",
        phase,
        promptChars: PAYLOAD.length + ENGINEERING_DOSSIER.length + CONTEXT.length,
      });
    },
  );

  it.each(SIMPLE_WRITERS)("localizes the $name system prompt", async ({ execute }) => {
    await execute(...SIMPLE_ARGS);

    const { system } = callAt(0);
    expect(system).toContain("Output ALL text in **Russian**.");
  });
});

describe("executeContributingWriter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    edgeConfigGet.mockResolvedValue(MODELS_CONFIG);
    buildRepositoryToolProfile.mockReturnValue(REPOSITORY_TOOLS);
    callWithFallback.mockResolvedValue("# Contributing");
  });

  it("parses the payload as JSON before embedding it", async () => {
    await executeContributingWriter(...SIMPLE_ARGS);

    // breaks when: the payload stops being parsed (the raw JSON string would be escaped)
    expect(callAt(0).prompt).toContain('Analysis: {\n  "analysis": "PAYLOAD_SENTINEL"\n}');
  });

  it("rejects an invalid JSON payload before reaching the model", async () => {
    await expect(
      executeContributingWriter(
        SIMPLE_ARGS[0],
        "not json",
        SIMPLE_ARGS[2],
        SIMPLE_ARGS[3],
        SIMPLE_ARGS[4],
        SIMPLE_ARGS[5],
        SIMPLE_ARGS[6],
        SIMPLE_ARGS[7],
        SIMPLE_ARGS[8],
        SIMPLE_ARGS[9],
      ),
    ).rejects.toThrow(/JSON/);
    expect(callWithFallback).not.toHaveBeenCalled();
  });
});

describe("executeArchitectureWriter", () => {
  const RISKS_PAYLOAD = "RISKS_SENTINEL";
  const ONBOARDING_PAYLOAD = "ONBOARDING_SENTINEL";
  const MODULE_CONTEXT = "MODULE_CONTEXT_SENTINEL";

  beforeEach(() => {
    vi.clearAllMocks();
    edgeConfigGet.mockResolvedValue(MODELS_CONFIG);
    buildRepositoryToolProfile.mockReturnValue(REPOSITORY_TOOLS);
    callWithFallback.mockResolvedValue("# Architecture");
  });

  it("maps each extra input to its own prompt section", async () => {
    // breaks when: risks/onboarding/module-context are swapped in the argument list
    await executeArchitectureWriter(
      "analysis-1",
      PAYLOAD,
      RISKS_PAYLOAD,
      ONBOARDING_PAYLOAD,
      MODULE_CONTEXT,
      ENGINEERING_DOSSIER,
      CONTEXT,
      ALLOWED_PATHS,
      "Russian",
      "repo-1",
      "user-1",
      "workspace-1",
      "release/1.0",
    );

    const { prompt } = callAt(0);
    expect(section(prompt, "architecture_section")).toBe(PAYLOAD);
    expect(section(prompt, "risks_section")).toBe(RISKS_PAYLOAD);
    expect(section(prompt, "onboarding_section")).toBe(ONBOARDING_PAYLOAD);
    expect(section(prompt, "module_dependency_context")).toBe(MODULE_CONTEXT);
    expect(section(prompt, "engineering_dossier")).toBe(ENGINEERING_DOSSIER);
    expect(section(prompt, "architecture_context")).toBe(CONTEXT);
    expect(section(prompt, "allowed_repository_paths")).toBe(ALLOWED_PATHS);
  });

  it("reports every embedded section in promptChars", async () => {
    await executeArchitectureWriter(
      "analysis-1",
      PAYLOAD,
      RISKS_PAYLOAD,
      ONBOARDING_PAYLOAD,
      MODULE_CONTEXT,
      ENGINEERING_DOSSIER,
      CONTEXT,
      ALLOWED_PATHS,
      "Russian",
      "repo-1",
      "user-1",
      "workspace-1",
      "release/1.0",
    );

    expect(callAt(0).attemptMetadata).toEqual({
      analysisId: "analysis-1",
      phase: "writer_architecture",
      promptChars:
        PAYLOAD.length +
        RISKS_PAYLOAD.length +
        ONBOARDING_PAYLOAD.length +
        MODULE_CONTEXT.length +
        ENGINEERING_DOSSIER.length +
        CONTEXT.length,
    });
    expect(buildRepositoryToolProfile).toHaveBeenCalledWith(
      "writer_architecture",
      "user-1",
      "workspace-1",
      "repo-1",
      "release/1.0",
    );
  });

  it("labels the architecture result with its writer name", async () => {
    // breaks when: the writer name passed to runWriterPrompt drifts from "architecture"
    await expect(
      executeArchitectureWriter(
        "analysis-1",
        PAYLOAD,
        RISKS_PAYLOAD,
        ONBOARDING_PAYLOAD,
        MODULE_CONTEXT,
        ENGINEERING_DOSSIER,
        CONTEXT,
        ALLOWED_PATHS,
        "Russian",
        "repo-1",
        "user-1",
        "workspace-1",
        "release/1.0",
      ),
    ).resolves.toEqual({ content: "# Architecture", name: "architecture", status: "llm" });
  });
});

describe("writer result normalization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    edgeConfigGet.mockResolvedValue(MODELS_CONFIG);
    buildRepositoryToolProfile.mockReturnValue(REPOSITORY_TOOLS);
  });

  it("unwraps an AI SDK text object into the content", async () => {
    callWithFallback.mockResolvedValue({ text: "# README" });

    await expect(executeReadmeWriter(...SIMPLE_ARGS)).resolves.toEqual({
      content: "# README",
      name: "readme",
      status: "llm",
    });
  });

  it("marks empty model output as missing rather than llm", async () => {
    // breaks when: status starts keying off the resolved value instead of content length
    callWithFallback.mockResolvedValue("");

    await expect(executeApiWriter(...SIMPLE_ARGS)).resolves.toEqual({
      content: "",
      name: "api",
      status: "missing",
    });
  });

  it("degrades a model failure into a failed result and logs the writer", async () => {
    callWithFallback.mockRejectedValue(new Error("provider overloaded"));

    await expect(executeReadmeWriter(...SIMPLE_ARGS)).resolves.toEqual({
      error: "provider overloaded",
      name: "readme",
      status: "failed",
    });
    expect(appLog.warn).toHaveBeenCalledOnce();
  });

  it("stringifies a non-Error model rejection", async () => {
    callWithFallback.mockRejectedValue({ reason: "blocked" });

    await expect(executeApiWriter(...SIMPLE_ARGS)).resolves.toEqual({
      error: "[object Object]",
      name: "api",
      status: "failed",
    });
  });
});

const REPO = {
  defaultBranch: "main",
  id: "repo-1",
  name: "app",
  owner: "acme",
  workspaceId: "workspace-1",
} as Repo;

const AI_RESULT = {
  complexityScore: 42,
  findings: Array.from({ length: 12 }, (_, index) => ({
    file: index === 0 ? 7 : `src/f${index}.ts`,
    title: `Finding ${index}`,
    type: index === 1 ? null : "bug",
  })),
  securityScore: 81,
} as unknown as AIResult;

const PREVIOUS_ANALYSIS = {
  commitSha: "prev-sha",
  createdAt: new Date("2026-01-02T03:04:05.000Z"),
};

function makeOctokit() {
  return {
    rest: {
      pulls: { list: vi.fn() },
      repos: { compareCommits: vi.fn(), listCommits: vi.fn() },
      search: { issuesAndPullRequests: vi.fn() },
    },
  };
}

describe("executeChangelogWriter", () => {
  let octokit: ReturnType<typeof makeOctokit>;

  beforeEach(() => {
    vi.clearAllMocks();
    edgeConfigGet.mockResolvedValue(MODELS_CONFIG);
    callWithFallback.mockResolvedValue("# Changelog");
    octokit = makeOctokit();
    getClientContext.mockResolvedValue({ octokit });
    prisma.analysis.findFirst.mockResolvedValue(PREVIOUS_ANALYSIS);
    octokit.rest.repos.compareCommits.mockResolvedValue({
      data: {
        commits: Array.from({ length: 25 }, (_, index) => ({
          commit: {
            author: index === 0 ? null : { name: `Dev ${index}` },
            message: index === 1 ? "fix: bug\n\nlong body" : `feat: change ${index}`,
          },
        })),
        files: Array.from({ length: 16 }, (_, index) => ({
          changes: index,
          filename: `src/f${index}.ts`,
        })),
      },
    });
    octokit.rest.search.issuesAndPullRequests.mockResolvedValue({
      data: {
        items: [
          {
            labels: [{ name: "feat" }, "bug", { name: "" }],
            number: 7,
            title: "Add thing",
            user: { login: "bob" },
          },
        ],
      },
    });
  });

  it("reconciles commits, merged PRs and the analysis delta since the previous run", async () => {
    // breaks when: the compare range, the PR query or the delta shape drifts
    await executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "Russian");

    expect(getClientContext).toHaveBeenCalledWith(prisma, "user-1", "acme");
    expect(prisma.analysis.findFirst).toHaveBeenCalledWith({
      orderBy: { createdAt: "desc" },
      where: { id: { not: "analysis-1" }, repoId: "repo-1", status: "DONE" },
    });
    expect(octokit.rest.repos.compareCommits).toHaveBeenCalledWith({
      base: "prev-sha",
      head: "main",
      owner: "acme",
      repo: "app",
    });
    expect(octokit.rest.search.issuesAndPullRequests).toHaveBeenCalledWith({
      per_page: 15,
      q: "repo:acme/app is:pr is:merged merged:>=2026-01-02T03:04:05.000Z",
    });

    const { prompt } = lastCall();
    const commits = section(prompt, "git_commits");
    expect(commits).toContain("- Dev 24: feat: change 24");
    expect(commits).toContain("- Dev 5: feat: change 5");
    expect(commits).not.toContain("feat: change 4");
    expect(commits).not.toContain("feat: change 0");
    expect(commits).not.toContain("long body");
    expect(commits.split("\n")).toHaveLength(20);

    expect(section(prompt, "pull_requests")).toBe("- PR-7 [feat, bug] by bob: Add thing");

    const delta = JSON.parse(section(prompt, "static_analysis_delta")) as {
      complexity_score: number | null;
      diff_summary: { files_changed: number; top_modified_files: string[] };
      new_findings: Array<{ file: string; title: string; type: string }>;
      security_score: number | null;
    };
    expect(delta.complexity_score).toBe(42);
    expect(delta.security_score).toBe(81);
    expect(delta.new_findings).toHaveLength(10);
    expect(delta.new_findings[0]).toEqual({ file: "", title: "Finding 0", type: "bug" });
    expect(delta.new_findings[1]).toEqual({ file: "src/f1.ts", title: "Finding 1", type: "" });
    expect(delta.diff_summary.files_changed).toBe(16);
    expect(delta.diff_summary.top_modified_files).toHaveLength(15);
    expect(delta.diff_summary.top_modified_files[0]).toBe("src/f15.ts");
  });

  it("does not attach repository tools and omits promptChars for the changelog", async () => {
    await executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "Russian");

    const call = lastCall();
    expect(call.tools).toBeUndefined();
    expect(buildRepositoryToolProfile).not.toHaveBeenCalled();
    expect(Object.hasOwn(call.attemptMetadata, "promptChars")).toBe(false);
    expect(call.attemptMetadata).toEqual({ analysisId: "analysis-1", phase: "writer_changelog" });
    expect(call.system).toContain("Output ALL text in **Russian**.");
  });

  it("falls back to closed PRs and recent commits when the repo has no previous run", async () => {
    prisma.analysis.findFirst.mockResolvedValue(null);
    octokit.rest.pulls.list.mockResolvedValue({
      data: [
        {
          labels: [{ name: "feat" }],
          merged_at: "2026-01-03T00:00:00Z",
          number: 12,
          title: "Merged work",
          user: { login: "alice" },
        },
        {
          labels: [],
          merged_at: null,
          number: 13,
          title: "Still open",
          user: { login: "carol" },
        },
      ],
    });
    octokit.rest.repos.listCommits.mockResolvedValue({
      data: [{ commit: { author: { name: "Dave" }, message: "chore: bump" } }],
    });

    await executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "English");

    expect(octokit.rest.pulls.list).toHaveBeenCalledWith({
      direction: "desc",
      owner: "acme",
      per_page: 10,
      repo: "app",
      sort: "updated",
      state: "closed",
    });
    expect(octokit.rest.repos.listCommits).toHaveBeenCalledWith({
      owner: "acme",
      per_page: 15,
      repo: "app",
    });
    expect(octokit.rest.repos.compareCommits).not.toHaveBeenCalled();
    expect(octokit.rest.search.issuesAndPullRequests).not.toHaveBeenCalled();

    const { prompt } = lastCall();
    expect(section(prompt, "pull_requests")).toBe("- PR-12 [feat] by alice: Merged work");
    expect(section(prompt, "git_commits")).toBe("- Dave: chore: bump");
  });

  it("uses the closed-PR fallback when the previous run has no commit sha", async () => {
    prisma.analysis.findFirst.mockResolvedValue({ ...PREVIOUS_ANALYSIS, commitSha: null });
    octokit.rest.pulls.list.mockResolvedValue({ data: [] });
    octokit.rest.repos.listCommits.mockResolvedValue({ data: [] });

    await executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "English");

    expect(octokit.rest.repos.listCommits).toHaveBeenCalledOnce();
    expect(octokit.rest.repos.compareCommits).not.toHaveBeenCalled();

    const { prompt } = lastCall();
    expect(section(prompt, "pull_requests")).toBe("No merged pull requests available.");
    expect(section(prompt, "git_commits")).toBe("No commits available.");
  });

  it("still writes the changelog when the GitHub context fetch fails", async () => {
    // breaks when: the git-context catch starts failing the writer
    getClientContext.mockRejectedValue(new Error("installation revoked"));

    const result = await executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "English");

    expect(result).toEqual({ content: "# Changelog", name: "changelog", status: "llm" });
    const { prompt } = lastCall();
    expect(section(prompt, "git_commits")).toBe("No commits available.");
    expect(section(prompt, "pull_requests")).toBe("No merged pull requests available.");
  });

  it("nulls the scores and findings when the analysis result carries none", async () => {
    const emptyResult = {} as AIResult;
    prisma.analysis.findFirst.mockResolvedValue(null);
    octokit.rest.pulls.list.mockResolvedValue({ data: [] });
    octokit.rest.repos.listCommits.mockResolvedValue({ data: [] });

    await executeChangelogWriter("analysis-1", emptyResult, "user-1", REPO, "English");

    expect(JSON.parse(section(lastCall().prompt, "static_analysis_delta"))).toEqual({
      complexity_score: null,
      new_findings: [],
      security_score: null,
    });
  });

  it("reports a changelog model failure as a failed writer", async () => {
    callWithFallback.mockRejectedValue(new Error("quota exhausted"));

    await expect(
      executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "English"),
    ).resolves.toEqual({ error: "quota exhausted", name: "changelog", status: "failed" });
  });

  it("formats commit authors and the first commit line, trimming both", async () => {
    // breaks when: the message keeps its inline body, the first line is not trimmed, or the author is not trimmed
    octokit.rest.repos.compareCommits.mockResolvedValue({
      data: {
        commits: [
          { commit: { author: null, message: "ghost: no author" } },
          {
            commit: { author: { name: "  Padded Dev  " }, message: "  feat: padded\n\nbody text" },
          },
        ],
        files: [],
      },
    });
    octokit.rest.search.issuesAndPullRequests.mockResolvedValue({ data: { items: [] } });

    await executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "English");

    expect(section(lastCall().prompt, "git_commits")).toBe(
      "- unknown: ghost: no author\n- Padded Dev: feat: padded",
    );
  });

  it("formats merged PR labels and trims the author", async () => {
    // breaks when: empty labels still render a bracket, the author keeps padding, or rows lose their newline
    octokit.rest.search.issuesAndPullRequests.mockResolvedValue({
      data: {
        items: [
          { labels: [], number: 1, title: "No labels", user: { login: "carol" } },
          {
            labels: ["bug", { name: null }],
            number: 2,
            title: "Labeled work",
            user: { login: "  bob  " },
          },
        ],
      },
    });

    await executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "English");

    expect(section(lastCall().prompt, "pull_requests")).toBe(
      "- PR-1 by carol: No labels\n- PR-2 [bug] by bob: Labeled work",
    );
  });

  it("falls back to unknown when a searched PR has no author", async () => {
    // breaks when: a missing PR author throws instead of rendering as unknown
    octokit.rest.search.issuesAndPullRequests.mockResolvedValue({
      data: {
        items: [{ labels: [], number: 9, title: "Ghost PR", user: null }],
      },
    });

    await executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "English");

    expect(section(lastCall().prompt, "pull_requests")).toBe("- PR-9 by unknown: Ghost PR");
  });

  it("drops empty and string labels in the closed-PR fallback", async () => {
    // breaks when: the fallback label mapping stops filtering or stops accepting string labels
    prisma.analysis.findFirst.mockResolvedValue(null);
    octokit.rest.pulls.list.mockResolvedValue({
      data: [
        {
          labels: ["bug", { name: "" }],
          merged_at: "2026-01-03T00:00:00Z",
          number: 20,
          title: "Kept",
          user: { login: "alice" },
        },
        {
          labels: [],
          merged_at: null,
          number: 21,
          title: "Open",
          user: { login: "carol" },
        },
      ],
    });
    octokit.rest.repos.listCommits.mockResolvedValue({ data: [] });

    await executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "English");

    expect(section(lastCall().prompt, "pull_requests")).toBe("- PR-20 [bug] by alice: Kept");
  });

  it("renders a closed PR with no author and commits with no author as unknown", async () => {
    // breaks when: a missing fallback PR author or commit author throws instead of rendering as unknown
    prisma.analysis.findFirst.mockResolvedValue(null);
    octokit.rest.pulls.list.mockResolvedValue({
      data: [
        {
          labels: [{ name: "feat" }],
          merged_at: "2026-01-03T00:00:00Z",
          number: 22,
          title: "No author",
          user: null,
        },
      ],
    });
    octokit.rest.repos.listCommits.mockResolvedValue({
      data: [{ commit: { author: null, message: "chore: ghost\n\nbody" } }],
    });

    await executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "English");

    const { prompt } = lastCall();
    expect(section(prompt, "pull_requests")).toBe("- PR-22 [feat] by unknown: No author");
    expect(section(prompt, "git_commits")).toBe("- unknown: chore: ghost");
  });

  it("reports an empty diff summary when the comparison has no file list", async () => {
    // breaks when: a missing files array throws instead of counting zero changes
    octokit.rest.repos.compareCommits.mockResolvedValue({
      data: { commits: [], files: undefined },
    });
    octokit.rest.search.issuesAndPullRequests.mockResolvedValue({ data: { items: [] } });

    await executeChangelogWriter("analysis-1", AI_RESULT, "user-1", REPO, "English");

    const delta = JSON.parse(section(lastCall().prompt, "static_analysis_delta")) as {
      diff_summary: { files_changed: number; top_modified_files: string[] };
    };
    expect(delta.diff_summary).toEqual({ files_changed: 0, top_modified_files: [] });
  });
});
