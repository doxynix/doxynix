import type { Mock } from "vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";

const { apiMock } = vi.hoisted(() => ({
  apiMock: vi.fn(),
}));

vi.mock("@/server/core/trpc/server", () => ({ api: apiMock }));

import { APPROVAL_TOOLS, getAgentTools, MUTATION_TOOLS } from "./agent.tools";
import { MAX_SEARCH_CALLS, MAX_TOOL_CALLS, TOOL_BUDGET_EXCEEDED, ToolBudget } from "./tool-budget";

const KEY_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const FIX_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";
const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const OTHER_REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";
const ANALYSIS_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5f";

function createTrpcMock() {
  return {
    analysis: {
      analyze: vi.fn(),
      applyFix: vi.fn(),
      clearStaging: vi.fn(),
      createFix: vi.fn(),
      documentFile: vi.fn(),
      getById: vi.fn(),
      getComments: vi.fn(),
      getDocumentContent: vi.fn(),
      getFileActionResult: vi.fn(),
      getLatest: vi.fn(),
      getStagedFiles: vi.fn(),
      openPullRequest: vi.fn(),
      pinAuditToDocs: vi.fn(),
      quickFileAudit: vi.fn(),
      searchWorkspace: vi.fn(),
      stageFile: vi.fn(),
      stageGeneratedFix: vi.fn(),
      unstageFile: vi.fn(),
    },
    analytics: { getDashboardStats: vi.fn() },
    githubApp: { getMyGithubRepos: vi.fn() },
    githubBrowse: { getBranches: vi.fn(), getFileContent: vi.fn(), getRepoFiles: vi.fn() },
    notification: {
      deleteRead: vi.fn(),
      getAll: vi.fn(),
      getStats: vi.fn(),
      markAllAsRead: vi.fn(),
      markAs: vi.fn(),
    },
    repo: { create: vi.fn(), delete: vi.fn(), getSlim: vi.fn() },
    user: { updateUser: vi.fn() },
  };
}

type TrpcMock = ReturnType<typeof createTrpcMock>;
type Spy = Mock<(...args: any[]) => any>;

const trpcMock = createTrpcMock();

type AgentTool = {
  description?: unknown;
  execute: (input: Record<string, unknown>, options: unknown) => unknown;
  inputSchema: z.ZodType;
};

const tools = (
  currentRepoId?: string,
  options?: { budget?: ToolBudget },
): Record<string, AgentTool> =>
  getAgentTools(currentRepoId, options) as unknown as Record<string, AgentTool>;

function issuesOf(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);

  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.mockResolvedValue(trpcMock);
});

describe("default agent tool registry", () => {
  it("does not expose key management to the default agent", () => {
    for (const name of ["createApiKey", "listApiKeys", "revokeApiKey", "updateApiKey"]) {
      expect(name in getAgentTools()).toBe(false);
    }
  });
});

describe("MUTATION_TOOLS", () => {
  it("names only tools that exist in the default registry", () => {
    const registry = new Set(Object.keys(getAgentTools()));

    expect(MUTATION_TOOLS.filter((name) => !registry.has(name))).toEqual([]);
  });

  it("withholds every non-read tool and leaves only the read tools exposed", () => {
    // breaks when: a write tool is added to getAgentTools() without being withheld from MCP.
    const exposed = Object.keys(getAgentTools())
      .filter((name) => !(MUTATION_TOOLS as readonly string[]).includes(name))
      .sort();

    expect(exposed).toEqual(
      [
        "getAnalysisComments",
        "getBranches",
        "getFileActionResult",
        "getFileContent",
        "getGeneratedFixDetails",
        "getLatestAnalysis",
        "getNotificationStats",
        "getRepoAnalytics",
        "getRepoFiles",
        "getStagedFiles",
        "listNotifications",
        "listRepositories",
        "listUnimportedGithubRepos",
        "readRepositoryDoc",
        "searchWorkspace",
      ].sort(),
    );
  });

  it("keeps read-only tools callable in MCP", () => {
    for (const name of [
      "getBranches",
      "getLatestAnalysis",
      "getRepoFiles",
      "listRepositories",
      "readRepositoryDoc",
    ]) {
      expect(MUTATION_TOOLS).not.toContain(name);
    }
  });
});

describe("APPROVAL_TOOLS", () => {
  it("covers every high-risk tool with approval", () => {
    // breaks when: a high-risk name is dropped from APPROVAL_TOOLS, so the chat stops confirming it.
    expect(new Set(APPROVAL_TOOLS)).toEqual(
      new Set([
        "applyFix",
        "createFix",
        "deleteRepository",
        "documentFile",
        "openPullRequest",
        "quickFileAudit",
        "registerRepository",
        "stageFile",
        "stageGeneratedFix",
        "triggerRepositoryAnalysis",
      ]),
    );
  });

  it("does not require a modal for low-risk writes", () => {
    for (const name of [
      "clearStaging",
      "unstageFile",
      "markNotificationAsRead",
      "markAllNotificationsAsRead",
      "updateUserProfile",
    ]) {
      expect(APPROVAL_TOOLS).not.toContain(name);
      expect(MUTATION_TOOLS).toContain(name);
    }
  });

  it("never names a tool outside the mutation set", () => {
    // breaks when: approval is requested for a tool that does not mutate anything.
    for (const name of APPROVAL_TOOLS) {
      expect(MUTATION_TOOLS).toContain(name);
    }
  });
});

type ScopedToolCase = {
  args: Record<string, unknown>;
  name: string;
  spy: (trpc: TrpcMock) => Spy;
  wants: (repoId: string) => Record<string, unknown>;
};

const scope = <TCase extends ScopedToolCase>(testCase: TCase) => testCase;

const REPO_SCOPED_TOOLS = [
  scope({
    args: {
      branch: "fix/boundary",
      fixedFiles: [{ filePath: "src/a.ts", newContent: "export const a = 1;\n" }],
      fixId: FIX_ID,
      title: "Bound the payload",
    },
    name: "applyFix",
    spy: (trpc) => trpc.analysis.applyFix,
    wants: (repoId) => ({
      branch: "fix/boundary",
      fixedFiles: [{ filePath: "src/a.ts", newContent: "export const a = 1;\n" }],
      fixId: FIX_ID,
      repoId,
      title: "Bound the payload",
    }),
  }),
  scope({
    args: {},
    name: "clearStaging",
    spy: (trpc) => trpc.analysis.clearStaging,
    wants: (repoId) => ({ repoId }),
  }),
  scope({
    args: {
      fileContents: { "src/a.ts": "const a = 1;" },
      findings: [{ file: "src/a.ts", line: 3, type: "BUG" }],
    },
    name: "createFix",
    spy: (trpc) => trpc.analysis.createFix,
    wants: (repoId) => ({
      fileContents: { "src/a.ts": "const a = 1;" },
      findings: [{ file: "src/a.ts", line: 3, type: "BUG" }],
      prAnalysisId: undefined,
      repoId,
    }),
  }),
  scope({
    args: { branch: "main", content: "export const a = 1;", language: "English", path: "src/a.ts" },
    name: "documentFile",
    spy: (trpc) => trpc.analysis.documentFile,
    wants: (repoId) => ({
      branch: "main",
      content: "export const a = 1;",
      language: "English",
      path: "src/a.ts",
      repoId,
    }),
  }),
  scope({
    args: { branch: "main", path: "src/a.ts" },
    name: "getFileContent",
    spy: (trpc) => trpc.githubBrowse.getFileContent,
    wants: (repoId) => ({ branch: "main", path: "src/a.ts", repoId }),
  }),
  scope({
    args: {},
    name: "getLatestAnalysis",
    spy: (trpc) => trpc.analysis.getLatest,
    wants: (repoId) => ({ repoId }),
  }),
  scope({
    args: {},
    name: "getRepoAnalytics",
    spy: (trpc) => trpc.analytics.getDashboardStats,
    wants: (repoId) => ({ repoId }),
  }),
  scope({
    args: {},
    name: "getStagedFiles",
    spy: (trpc) => trpc.analysis.getStagedFiles,
    wants: (repoId) => ({ repoId }),
  }),
  scope({
    args: { branch: "fix/boundary", title: "Bound the payload" },
    name: "openPullRequest",
    spy: (trpc) => trpc.analysis.openPullRequest,
    wants: (repoId) => ({ branch: "fix/boundary", repoId, title: "Bound the payload" }),
  }),
  scope({
    args: { path: "src/a.ts" },
    name: "pinAuditToDocuments",
    spy: (trpc) => trpc.analysis.pinAuditToDocs,
    wants: (repoId) => ({ path: "src/a.ts", repoId }),
  }),
  scope({
    args: { branch: "main", content: "export const a = 1;", language: "English", path: "src/a.ts" },
    name: "quickFileAudit",
    spy: (trpc) => trpc.analysis.quickFileAudit,
    wants: (repoId) => ({
      branch: "main",
      content: "export const a = 1;",
      language: "English",
      path: "src/a.ts",
      repoId,
    }),
  }),
  scope({
    args: { docType: "README" },
    name: "readRepositoryDoc",
    spy: (trpc) => trpc.analysis.getDocumentContent,
    wants: (repoId) => ({ repoId, type: "README" }),
  }),
  scope({
    args: { search: "bound the payload" },
    name: "searchWorkspace",
    spy: (trpc) => trpc.analysis.searchWorkspace,
    wants: (repoId) => ({ aid: undefined, repoId, search: "bound the payload" }),
  }),
  scope({
    args: { content: "const a = 2;", filePath: "src/a.ts" },
    name: "stageFile",
    spy: (trpc) => trpc.analysis.stageFile,
    wants: (repoId) => ({ content: "const a = 2;", filePath: "src/a.ts", repoId }),
  }),
  scope({
    args: { fixId: FIX_ID },
    name: "stageGeneratedFix",
    spy: (trpc) => trpc.analysis.stageGeneratedFix,
    wants: (repoId) => ({ fixId: FIX_ID, repoId }),
  }),
  scope({
    args: { branch: "main", language: "English" },
    name: "triggerRepositoryAnalysis",
    spy: (trpc) => trpc.analysis.analyze,
    wants: (repoId) => ({
      branch: "main",
      docTypes: ["README", "API", "ARCHITECTURE", "CONTRIBUTING", "CHANGELOG"],
      files: ["**/*"],
      language: "English",
      repoId,
    }),
  }),
  scope({
    args: { filePath: "src/a.ts" },
    name: "unstageFile",
    spy: (trpc) => trpc.analysis.unstageFile,
    wants: (repoId) => ({ filePath: "src/a.ts", repoId }),
  }),
] as const;

describe("repo-scoped tools", () => {
  it.each(REPO_SCOPED_TOOLS)(
    "$name refuses to run without a repository and injects the active one",
    async (testCase) => {
      // breaks when: a tool forwards undefined as repoId and the tRPC layer resolves the wrong repo.
      const spy = testCase.spy(trpcMock);

      await expect(tools()[testCase.name]!.execute(testCase.args, {})).rejects.toThrow(
        /repository context/i,
      );
      expect(spy).not.toHaveBeenCalled();

      await tools(REPO_ID)[testCase.name]!.execute(testCase.args, {});
      expect(spy).toHaveBeenCalledWith(testCase.wants(REPO_ID));
    },
  );

  it.each(REPO_SCOPED_TOOLS)(
    "$name prefers an explicit repository over the active one",
    async (testCase) => {
      const spy = testCase.spy(trpcMock);

      await tools(REPO_ID)[testCase.name]!.execute({ ...testCase.args, repoId: OTHER_REPO_ID }, {});

      expect(spy).toHaveBeenCalledWith(testCase.wants(OTHER_REPO_ID));
    },
  );

  it("names the dashboard-specific failure when analytics has no repository", async () => {
    await expect(tools().getRepoAnalytics!.execute({}, {})).rejects.toThrow(
      "No active repository context.",
    );
    expect(trpcMock.analytics.getDashboardStats).not.toHaveBeenCalled();
  });

  it("keeps the explicit analysis scope and file list of a partial scan", async () => {
    await tools(REPO_ID).triggerRepositoryAnalysis!.execute(
      {
        branch: "feat/docs",
        docTypes: ["README"],
        files: ["src/server/**/*"],
        language: "Russian",
      },
      {},
    );

    expect(trpcMock.analysis.analyze).toHaveBeenCalledWith({
      branch: "feat/docs",
      docTypes: ["README"],
      files: ["src/server/**/*"],
      language: "Russian",
      repoId: REPO_ID,
    });
  });
});

type PlainToolCall = readonly unknown[] | Record<string, unknown>;

type PlainToolCase = {
  args: Record<string, unknown>;
  name: string;
  spy: (trpc: TrpcMock) => Spy;
  wants: PlainToolCall;
};

const GLOBAL_TOOLS = [
  {
    args: {},
    name: "clearReadNotifications",
    spy: (trpc: TrpcMock) => trpc.notification.deleteRead,
    wants: {},
  },
  {
    args: { repoId: REPO_ID },
    name: "deleteRepository",
    spy: (trpc: TrpcMock) => trpc.repo.delete,
    wants: { id: REPO_ID },
  },
  {
    args: { analysisId: ANALYSIS_ID },
    name: "getAnalysisComments",
    spy: (trpc: TrpcMock) => trpc.analysis.getComments,
    wants: { analysisId: ANALYSIS_ID },
  },
  {
    args: { name: "doxynix", owner: "ivan" },
    name: "getBranches",
    spy: (trpc: TrpcMock) => trpc.githubBrowse.getBranches,
    wants: { name: "doxynix", owner: "ivan" },
  },
  {
    args: { action: "quick-file-audit", path: "src/a.ts" },
    name: "getFileActionResult",
    spy: (trpc: TrpcMock) => trpc.analysis.getFileActionResult,
    wants: { action: "quick-file-audit", path: "src/a.ts" },
  },
  {
    args: { fixId: FIX_ID },
    name: "getGeneratedFixDetails",
    spy: (trpc: TrpcMock) => trpc.analysis.getById,
    wants: { fixId: FIX_ID },
  },
  {
    args: {},
    name: "getNotificationStats",
    spy: (trpc: TrpcMock) => trpc.notification.getStats,
    wants: [],
  },
  {
    args: { branch: "main", name: "doxynix", owner: "ivan" },
    name: "getRepoFiles",
    spy: (trpc: TrpcMock) => trpc.githubBrowse.getRepoFiles,
    wants: { branch: "main", name: "doxynix", owner: "ivan" },
  },
  {
    args: { isRead: false },
    name: "listNotifications",
    spy: (trpc: TrpcMock) => trpc.notification.getAll,
    wants: { isRead: false, limit: 10 },
  },
  {
    args: { search: "doxynix" },
    name: "listRepositories",
    spy: (trpc: TrpcMock) => trpc.repo.getSlim,
    wants: { search: "doxynix" },
  },
  {
    args: {},
    name: "listUnimportedGithubRepos",
    spy: (trpc: TrpcMock) => trpc.githubApp.getMyGithubRepos,
    wants: [],
  },
  {
    args: {},
    name: "markAllNotificationsAsRead",
    spy: (trpc: TrpcMock) => trpc.notification.markAllAsRead,
    wants: {},
  },
  {
    args: { id: KEY_ID, isRead: true },
    name: "markNotificationAsRead",
    spy: (trpc: TrpcMock) => trpc.notification.markAs,
    wants: { id: KEY_ID, isRead: true },
  },
  {
    args: { url: "https://github.com/ivan/doxynix" },
    name: "registerRepository",
    spy: (trpc: TrpcMock) => trpc.repo.create,
    wants: { url: "https://github.com/ivan/doxynix" },
  },
  {
    args: { name: "Ivan" },
    name: "updateUserProfile",
    spy: (trpc: TrpcMock) => trpc.user.updateUser,
    wants: { name: "Ivan" },
  },
] as const satisfies readonly PlainToolCase[];

describe("tools without a repository scope", () => {
  it.each(GLOBAL_TOOLS)(
    "$name forwards its arguments to the matching procedure",
    async (testCase) => {
      await tools(REPO_ID)[testCase.name]!.execute(testCase.args, {});

      const expected = Array.isArray(testCase.wants) ? testCase.wants : [testCase.wants];

      expect(testCase.spy(trpcMock)).toHaveBeenCalledWith(...expected);
    },
  );

  it("forwards an explicit notification page limit instead of the default", async () => {
    await tools().listNotifications!.execute({ limit: 3 }, {});

    expect(trpcMock.notification.getAll).toHaveBeenCalledWith({ isRead: undefined, limit: 3 });
  });

  it("returns the procedure result untouched", async () => {
    const dashboard = { files: 12, health: 91 };
    trpcMock.analytics.getDashboardStats.mockResolvedValue(dashboard);

    await expect(tools(REPO_ID).getRepoAnalytics!.execute({}, {})).resolves.toBe(dashboard);
  });
});

describe("input schemas", () => {
  it("rejects a fix id that is not a UUID", () => {
    const schema = tools().applyFix!.inputSchema;

    expect(
      issuesOf(schema, {
        branch: "fix/boundary",
        fixedFiles: [{ filePath: "src/a.ts", newContent: "x" }],
        fixId: "not-a-uuid",
        title: "Bound the payload",
      }),
    ).toContain("fixId");
  });

  it("requires each fixed file to carry a path and its full content", () => {
    const schema = tools().applyFix!.inputSchema;

    expect(
      issuesOf(schema, {
        branch: "fix/boundary",
        fixedFiles: [{ filePath: "src/a.ts" }],
        fixId: FIX_ID,
        title: "Bound the payload",
      }),
    ).toContain("fixedFiles.0.newContent");
  });

  it("rejects a repository id that is not a UUID", () => {
    expect(issuesOf(tools().deleteRepository!.inputSchema, { repoId: "42" })).toContain("repoId");
    expect(
      issuesOf(tools().stageFile!.inputSchema, { content: "x", filePath: "a", repoId: "42" }),
    ).toContain("repoId");
  });

  it("refuses a fix with no findings to work on", () => {
    const issues = issuesOf(tools().createFix!.inputSchema, {
      fileContents: { "src/a.ts": "x" },
      findings: [],
    });

    expect(issues).toContain("findings");
  });

  it("refuses a fix whose finding has no line number", () => {
    const issues = issuesOf(tools().createFix!.inputSchema, {
      fileContents: { "src/a.ts": "x" },
      findings: [{ file: "src/a.ts", type: "BUG" }],
    });

    expect(issues).toContain("findings.0.line");
  });

  it("rejects a repository URL that is not absolute", () => {
    expect(issuesOf(tools().registerRepository!.inputSchema, { url: "ivan/doxynix" })).toContain(
      "url",
    );
  });

  it("trims a profile name and rejects one that is blank", () => {
    const schema = tools().updateUserProfile!.inputSchema;

    expect(schema.parse({ name: "  Ivan  " })).toStrictEqual({ name: "Ivan" });
    expect(issuesOf(schema, { name: "   " })).toContain("name");
    expect(issuesOf(schema, { name: "x".repeat(51) })).toContain("name");
  });

  it("defaults the report language to English for file actions", () => {
    const audit = tools().quickFileAudit!.inputSchema.parse({
      branch: "main",
      content: "x",
      path: "src/a.ts",
    }) as { language: string };
    const document = tools().documentFile!.inputSchema.parse({
      branch: "main",
      content: "x",
      path: "src/a.ts",
    }) as { language: string };

    expect(audit.language).toBe("English");
    expect(document.language).toBe("English");
  });

  it("rejects an unknown document type on an analysis run", () => {
    expect(
      issuesOf(tools().triggerRepositoryAnalysis!.inputSchema, { docTypes: ["SOURCES"] }),
    ).toContain("docTypes.0");
  });

  it("requires a boolean read flag on a notification update", () => {
    expect(
      issuesOf(tools().markNotificationAsRead!.inputSchema, { id: KEY_ID, isRead: "yes" }),
    ).toContain("isRead");
  });

  it("rejects an empty branch name on a pull request", () => {
    expect(issuesOf(tools().openPullRequest!.inputSchema, { branch: "", title: "x" })).toContain(
      "branch",
    );
  });
});

describe("failure handling", () => {
  it("propagates an unauthenticated client instead of faking a result", async () => {
    apiMock.mockRejectedValue(new Error("UNAUTHORIZED"));

    await expect(tools(REPO_ID).getStagedFiles!.execute({}, {})).rejects.toThrow("UNAUTHORIZED");
    expect(trpcMock.analysis.getStagedFiles).not.toHaveBeenCalled();
  });

  it("lets a procedure rejection reach the agent loop unchanged", async () => {
    trpcMock.analysis.unstageFile.mockRejectedValue(new Error("NOT_FOUND"));

    await expect(tools(REPO_ID).unstageFile!.execute({ filePath: "src/a.ts" }, {})).rejects.toThrow(
      "NOT_FOUND",
    );
  });
});

describe("tool budget enforcement", () => {
  // breaks when: the wrapper counts calls after awaiting, so a fan-out in one message all passes.
  it("denies the sixth call before the inner procedure runs", async () => {
    const registry = tools(REPO_ID, { budget: new ToolBudget() });

    for (let call = 0; call < MAX_TOOL_CALLS; call += 1) {
      await registry.getStagedFiles!.execute({}, {});
    }

    const denied = await registry.getStagedFiles!.execute({}, {});

    expect(denied).toBe(TOOL_BUDGET_EXCEEDED);
    expect(trpcMock.analysis.getStagedFiles).toHaveBeenCalledTimes(MAX_TOOL_CALLS);
  });

  it("runs only three of twenty-five parallel searches", async () => {
    const registry = tools(REPO_ID, { budget: new ToolBudget() });

    const results = await Promise.all(
      Array.from({ length: 25 }, () =>
        registry.searchWorkspace!.execute({ search: "fan-out" }, {}),
      ),
    );

    expect(trpcMock.analysis.searchWorkspace).toHaveBeenCalledTimes(MAX_SEARCH_CALLS);
    expect(results.filter((result) => result === TOOL_BUDGET_EXCEEDED)).toHaveLength(
      25 - MAX_SEARCH_CALLS,
    );
  });

  it("returns the budget message instead of throwing, so the stream survives", async () => {
    const registry = tools(REPO_ID, { budget: new ToolBudget() });

    for (let call = 0; call < MAX_TOOL_CALLS; call += 1) {
      await registry.getStagedFiles!.execute({}, {});
    }

    trpcMock.analysis.getStagedFiles.mockRejectedValueOnce(new Error("inner exploded"));

    expect(registry.getStagedFiles!.execute({}, {})).toBe(TOOL_BUDGET_EXCEEDED);
    expect(trpcMock.analysis.getStagedFiles).toHaveBeenCalledTimes(MAX_TOOL_CALLS);
    // The queued rejection must not leak into the next test, since clearAllMocks keeps once
    // implementations.
    trpcMock.analysis.getStagedFiles.mockReset();
  });

  it("preserves the description and input schema of every wrapped tool", () => {
    const plain = tools(REPO_ID);
    const guarded = tools(REPO_ID, { budget: new ToolBudget() });

    for (const name of Object.keys(plain)) {
      expect(guarded[name]!.description).toBe(plain[name]!.description);
      expect(z.toJSONSchema(guarded[name]!.inputSchema)).toEqual(
        z.toJSONSchema(plain[name]!.inputSchema),
      );
    }
  });

  it("leaves MCP callers without a budget uncapped", async () => {
    // breaks when: a default budget is attached inside getAgentTools, capping MCP too.
    const registry = tools(REPO_ID);

    for (let call = 0; call < MAX_TOOL_CALLS + 1; call += 1) {
      await registry.getStagedFiles!.execute({}, {});
    }

    expect(trpcMock.analysis.getStagedFiles).toHaveBeenCalledTimes(MAX_TOOL_CALLS + 1);
  });
});
