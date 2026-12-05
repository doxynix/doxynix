import type { Repo } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class GitHubAuthRequiredError extends Error {
    constructor() {
      super("No valid GitHub authorization found.");
      this.name = "GitHubAuthRequiredError";
    }
  }

  return {
    executeWithFallback: vi.fn(),
    findFirst: vi.fn(),
    GitHubAuthRequiredError,
    resolveClientContext: vi.fn(),
    shouldUseCache: vi.fn(),
    taskLogger: {
      error: vi.fn(),
      info: vi.fn(),
      log: vi.fn(),
      success: vi.fn(),
      warn: vi.fn(),
    },
  };
});

vi.mock("@/server/core/db", () => ({ prisma: { analysis: { findFirst: mocks.findFirst } } }));
vi.mock("@/server/core/git/clone", () => ({ shouldUseCache: mocks.shouldUseCache }));
vi.mock("@/server/core/github/github-api", () => ({
  executeWithFallback: mocks.executeWithFallback,
}));
vi.mock("@/server/core/github/github-client", () => ({
  GitHubAuthRequiredError: mocks.GitHubAuthRequiredError,
  resolveClientContext: mocks.resolveClientContext,
}));
vi.mock("@/server/utils/task-logger", () => ({
  currentTaskMetadata: vi.fn(),
  taskLogger: mocks.taskLogger,
}));

import { getAnalysisContext } from "./analysis-context";

const ANALYSIS_ID = "analysis-1";
const CURRENT_SHA = "sha-current";
const LAST_SHA = "sha-last";
const OWNER = "acme";
const REPO_NAME = "doxynix";
const TOKEN = "ghs-token";
const USER_ID = "user-1";
const WORKSPACE_ID = "workspace-1";

const PRIVATE_AUTH_MESSAGE =
  "This is a private repository. Please install Doxynix App or connect GitHub.";

type TestRepo = Pick<Repo, "defaultBranch" | "name" | "owner" | "visibility">;

const privateRepo: TestRepo = {
  defaultBranch: "main",
  name: REPO_NAME,
  owner: OWNER,
  visibility: "PRIVATE",
};

const publicRepo: TestRepo = { ...privateRepo, visibility: "PUBLIC" };

function makeOctokit() {
  return {
    auth: vi.fn().mockResolvedValue({ token: TOKEN }),
    rest: {
      git: {
        getRef: vi.fn().mockResolvedValue({ data: { object: { sha: CURRENT_SHA } } }),
      },
    },
  };
}

function seedAnalysis(params: { analyses?: Array<{ commitSha: null | string }>; repo?: TestRepo }) {
  const repo = { ...(params.repo ?? privateRepo), analyses: params.analyses ?? [] };

  mocks.findFirst.mockResolvedValue({ id: ANALYSIS_ID, repo });
  return repo;
}

function runWithOctokit(client: ReturnType<typeof makeOctokit>) {
  mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "installation" });
  mocks.executeWithFallback.mockImplementation(
    (
      _prisma: unknown,
      _userId: string,
      initialClient: unknown,
      _type: string,
      operation: (value: unknown) => unknown,
    ) => operation(initialClient),
  );
}

describe("getAnalysisContext", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.shouldUseCache.mockReturnValue(false);
    mocks.taskLogger.error.mockImplementation(() => undefined);
    mocks.taskLogger.info.mockImplementation(() => undefined);
    mocks.taskLogger.success.mockImplementation(() => undefined);
  });

  it("throws 'Analysis not found' and never reaches GitHub when the scoped row is missing", async () => {
    mocks.findFirst.mockResolvedValue(null);

    await expect(getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID)).rejects.toThrow(
      "Analysis not found",
    );

    expect(mocks.resolveClientContext).not.toHaveBeenCalled();
    expect(mocks.executeWithFallback).not.toHaveBeenCalled();
  });

  it("scopes the analysis lookup to the workspace and pins the latest DONE commit", async () => {
    seedAnalysis({ analyses: [{ commitSha: LAST_SHA }] });
    runWithOctokit(makeOctokit());

    await getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID);

    expect(mocks.findFirst).toHaveBeenCalledWith({
      include: {
        repo: {
          include: {
            analyses: {
              orderBy: { createdAt: "desc" },
              select: { commitSha: true },
              take: 1,
              where: { status: "DONE" },
            },
          },
        },
      },
      where: { id: ANALYSIS_ID, repo: { workspaceId: WORKSPACE_ID } },
    });
  });

  it("maps GitHubAuthRequiredError to the private-repository guidance and keeps the cause", async () => {
    seedAnalysis({});
    const authError = new mocks.GitHubAuthRequiredError();
    mocks.resolveClientContext.mockRejectedValue(authError);

    await expect(getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID)).rejects.toThrow(
      PRIVATE_AUTH_MESSAGE,
    );
    await expect(getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID)).rejects.toMatchObject({
      cause: authError,
    });
    expect(mocks.executeWithFallback).not.toHaveBeenCalled();
  });

  it("rethrows non-auth client resolution failures untouched", async () => {
    seedAnalysis({});
    const failure = new Error("database is down");
    mocks.resolveClientContext.mockRejectedValue(failure);

    await expect(getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID)).rejects.toBe(failure);
  });

  it.each(["app", "public"] as const)(
    "rejects a PRIVATE repo resolved through a %s client",
    async (clientType) => {
      seedAnalysis({});
      const client = makeOctokit();
      mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: clientType });

      await expect(getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID)).rejects.toThrow(
        PRIVATE_AUTH_MESSAGE,
      );
      expect(client.rest.git.getRef).not.toHaveBeenCalled();
    },
  );

  it("allows an OAuth client to read a PRIVATE repo", async () => {
    seedAnalysis({});
    const client = makeOctokit();
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "oauth" });
    mocks.executeWithFallback.mockImplementation(
      (
        _prisma: unknown,
        _userId: string,
        initialClient: unknown,
        _type: string,
        operation: (value: unknown) => unknown,
      ) => operation(initialClient),
    );

    const result = await getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID);

    expect(result.currentSha).toBe(CURRENT_SHA);
    expect(result.token).toBe(TOKEN);
  });

  it("asks GitHub for the default branch head and resolves credentials through the fallback chain", async () => {
    seedAnalysis({});
    const client = makeOctokit();
    client.auth.mockReset();
    client.auth.mockResolvedValueOnce({ token: "installation-token" });
    runWithOctokit(client);

    const result = await getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID);

    expect(mocks.resolveClientContext).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      expect.objectContaining({
        allowPublicFallback: true,
        allowSystemFallback: true,
        owner: OWNER,
      }),
    );
    expect(mocks.executeWithFallback).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      client,
      "installation",
      expect.any(Function),
    );
    expect(client.rest.git.getRef).toHaveBeenCalledWith({
      owner: OWNER,
      ref: "heads/main",
      repo: REPO_NAME,
    });
    expect(client.auth).toHaveBeenCalledWith({ type: "installation" });
    expect(result.token).toBe("installation-token");
  });

  it("falls back to the plain auth() call when installation auth fails", async () => {
    seedAnalysis({});
    const client = makeOctokit();
    client.auth.mockReset();
    client.auth.mockRejectedValueOnce(new Error("not installed")).mockResolvedValueOnce({
      token: "oauth-token",
    });
    runWithOctokit(client);

    const result = await getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID);

    expect(client.auth).toHaveBeenCalledTimes(2);
    expect(client.auth).toHaveBeenLastCalledWith();
    expect(result.token).toBe("oauth-token");
  });

  it("fails when a PRIVATE repo cannot produce any token", async () => {
    seedAnalysis({});
    const client = makeOctokit();
    client.auth.mockReset();
    client.auth.mockRejectedValue(new Error("no credentials"));
    runWithOctokit(client);

    await expect(getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID)).rejects.toThrow(
      "Unable to resolve GitHub token for private repository.",
    );
  });

  it("does not require a token for a PUBLIC repo", async () => {
    seedAnalysis({ repo: publicRepo });
    const client = makeOctokit();
    client.auth.mockReset();
    client.auth.mockRejectedValue(new Error("no credentials"));
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "public" });
    mocks.executeWithFallback.mockImplementation(
      (
        _prisma: unknown,
        _userId: string,
        initialClient: unknown,
        _type: string,
        operation: (value: unknown) => unknown,
      ) => operation(initialClient),
    );

    const result = await getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID);

    expect(result.token).toBeNull();
    expect(result.repo).not.toBeNull();
  });

  it("returns a null repo when the SHA matches the last successful analysis", async () => {
    seedAnalysis({ analyses: [{ commitSha: CURRENT_SHA }] });
    const client = makeOctokit();
    mocks.shouldUseCache.mockReturnValue(true);
    runWithOctokit(client);

    const result = await getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID, true);

    expect(mocks.shouldUseCache).toHaveBeenCalledWith({
      currentSha: CURRENT_SHA,
      forceRefresh: true,
      lastSuccessfulSha: CURRENT_SHA,
    });
    expect(result).toEqual({ currentSha: CURRENT_SHA, repo: null, token: TOKEN });
  });

  it("returns the fetched repo and SHA when the cache must be bypassed", async () => {
    const repo = seedAnalysis({ analyses: [{ commitSha: LAST_SHA }] });
    const client = makeOctokit();
    mocks.shouldUseCache.mockReturnValue(false);
    runWithOctokit(client);

    const result = await getAnalysisContext(ANALYSIS_ID, USER_ID, WORKSPACE_ID);

    expect(mocks.shouldUseCache).toHaveBeenCalledWith({
      currentSha: CURRENT_SHA,
      forceRefresh: undefined,
      lastSuccessfulSha: LAST_SHA,
    });
    expect(result).toEqual({ currentSha: CURRENT_SHA, repo, token: TOKEN });
  });
});
