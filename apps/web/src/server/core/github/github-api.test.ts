import { MessageCode, Visibility } from "@doxynix/shared";
import type { Repo } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "../api-error";
import type { DbClient } from "../db";
import {
  calculateBusFactor,
  executeWithFallback,
  getBranchHeadSha,
  getFileContent,
  getMyRepos,
  getRepoBranches,
  getRepoInfo,
  getRepoTree,
  mapRepos,
  searchRepos,
} from "./github-api";
import type { OctokitInstance } from "./github-client";

const mocks = vi.hoisted(() => ({
  appLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  GitHubAuthRequiredError: class GitHubAuthRequiredError extends Error {},
  getInstallationClient: vi.fn(),
  getPublicClient: vi.fn(),
  resolveClientContext: vi.fn(),
  taskLogger: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warn: vi.fn() },
}));

vi.mock("../app-logger", () => ({ appLogger: mocks.appLogger }));

vi.mock("@/server/utils/task-logger", () => ({
  taskLogger: mocks.taskLogger,
}));

vi.mock("./github-client", () => ({
  GitHubAuthRequiredError: mocks.GitHubAuthRequiredError,
  getInstallationClient: mocks.getInstallationClient,
  getPublicClient: mocks.getPublicClient,
  resolveClientContext: mocks.resolveClientContext,
}));

const prismaMocks = {
  account: { findMany: vi.fn() },
  githubInstallation: { findMany: vi.fn() },
};

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a6e";
const prismaMock = prismaMocks as unknown as DbClient;

type RepoItemFixture = {
  description?: null | string;
  full_name: string;
  language?: null | string;
  private: boolean;
  stargazers_count: number;
  updated_at?: null | string;
};

const repoItem = (overrides: Partial<RepoItemFixture> = {}): RepoItemFixture => ({
  description: "Fixture repo",
  full_name: "acme/api",
  language: "TypeScript",
  private: false,
  stargazers_count: 3,
  updated_at: "2026-10-01T00:00:00.000Z",
  ...overrides,
});

function mapFixture(items: RepoItemFixture[]) {
  return mapRepos(items as unknown as Parameters<typeof mapRepos>[0]);
}

const octokit = (shape: Record<string, unknown>) => shape as unknown as OctokitInstance;

const authError = (status: number) =>
  Object.assign(new Error("GitHub rejected the call"), { status });

function createOctokitMock(contributors: Array<{ contributions: number; login: null | string }>) {
  return {
    paginate: vi.fn().mockResolvedValue(contributors),
    rest: { repos: { listContributors: vi.fn() } },
  } as unknown as OctokitInstance;
}

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getInstallationClient.mockReset();
  mocks.getPublicClient.mockReset();
  mocks.resolveClientContext.mockReset();
  prismaMocks.account.findMany.mockReset();
  prismaMocks.githubInstallation.findMany.mockReset();
});

describe("getMyRepos workspace scope", () => {
  beforeEach(() => {
    prismaMocks.account.findMany.mockResolvedValue([]);
    mocks.getInstallationClient.mockReturnValue(
      octokit({
        paginate: vi.fn().mockResolvedValue([
          repoItem({
            description: null,
            full_name: "acme/api",
            language: "TypeScript",
            private: true,
            stargazers_count: 3,
          }),
        ]),
        rest: { apps: { listReposAccessibleToInstallation: vi.fn() } },
      }),
    );
  });

  it("shows a claimed installation to members who did not claim it", async () => {
    prismaMocks.githubInstallation.findMany.mockResolvedValue([
      { id: "123", userId: "claimer", workspaceId: WORKSPACE_ID },
    ]);

    const repos = await getMyRepos(prismaMock, USER_ID, WORKSPACE_ID);

    expect(prismaMocks.githubInstallation.findMany).toHaveBeenCalledWith({
      where: { isSuspended: false, workspaceId: WORKSPACE_ID },
    });
    expect(prismaMocks.account.findMany).toHaveBeenCalledWith({
      where: { accessToken: { not: null }, providerId: "github", userId: USER_ID },
    });
    expect(repos.map((repo) => repo.fullName)).toEqual(["acme/api"]);
  });

  it("keeps the claiming user's filter when no workspace is pinned", async () => {
    prismaMocks.githubInstallation.findMany.mockResolvedValue([]);

    await getMyRepos(prismaMock, USER_ID);

    expect(prismaMocks.githubInstallation.findMany).toHaveBeenCalledWith({
      where: { isSuspended: false, userId: USER_ID },
    });
    expect(mocks.getInstallationClient).not.toHaveBeenCalled();
  });

  it("collects every installation and keeps one entry per full name", async () => {
    prismaMocks.githubInstallation.findMany.mockResolvedValue([{ id: "11" }, { id: "22" }]);
    mocks.getInstallationClient.mockImplementation((installationId: number) =>
      octokit({
        paginate: vi
          .fn()
          .mockResolvedValue(
            installationId === 11
              ? [repoItem({ full_name: "acme/api" }), repoItem({ full_name: "acme/shared" })]
              : [
                  repoItem({ description: "later copy", full_name: "acme/shared" }),
                  repoItem({ full_name: "acme/worker" }),
                ],
          ),
        rest: { apps: { listReposAccessibleToInstallation: vi.fn() } },
      }),
    );

    const repos = await getMyRepos(prismaMock, USER_ID);

    expect(mocks.getInstallationClient.mock.calls.map(([id]) => id)).toEqual([11, 22]);
    expect(repos.map((repo) => repo.fullName)).toEqual(["acme/api", "acme/shared", "acme/worker"]);
    expect(repos.find((repo) => repo.fullName === "acme/shared")?.description).toBe("later copy");
  });

  it("requests all visibilities, 100 per page, for a stored OAuth account", async () => {
    prismaMocks.githubInstallation.findMany.mockResolvedValue([]);
    prismaMocks.account.findMany.mockResolvedValue([{ accessToken: "oauth-token", id: "acc-1" }]);
    const listForAuthenticatedUser = vi.fn();
    const paginate = vi
      .fn()
      .mockResolvedValue([repoItem({ full_name: "acme/private", private: true })]);
    mocks.getPublicClient.mockReturnValue(
      octokit({ paginate, rest: { repos: { listForAuthenticatedUser } } }),
    );

    const repos = await getMyRepos(prismaMock, USER_ID);

    expect(mocks.getPublicClient).toHaveBeenCalledWith("oauth-token");
    expect(paginate).toHaveBeenCalledWith(listForAuthenticatedUser, {
      per_page: 100,
      visibility: "all",
    });
    expect(repos[0]?.visibility).toBe(Visibility.PRIVATE);
  });

  it("skips an OAuth account that has no stored access token", async () => {
    prismaMocks.githubInstallation.findMany.mockResolvedValue([]);
    prismaMocks.account.findMany.mockResolvedValue([{ accessToken: null, id: "acc-1" }]);

    const repos = await getMyRepos(prismaMock, USER_ID);

    expect(repos).toEqual([]);
    expect(mocks.getPublicClient).not.toHaveBeenCalled();
  });

  it("keeps the reachable source when the other one fails", async () => {
    prismaMocks.githubInstallation.findMany.mockResolvedValue([{ id: "11" }]);
    mocks.getInstallationClient.mockImplementation(() => {
      throw new Error("installation fetch failed");
    });
    prismaMocks.account.findMany.mockResolvedValue([{ accessToken: "oauth-token", id: "acc-1" }]);
    mocks.getPublicClient.mockReturnValue(
      octokit({
        paginate: vi.fn().mockResolvedValue([repoItem({ full_name: "acme/private" })]),
        rest: { repos: { listForAuthenticatedUser: vi.fn() } },
      }),
    );

    const repos = await getMyRepos(prismaMock, USER_ID);

    expect(repos.map((repo) => repo.fullName)).toEqual(["acme/private"]);
    expect(mocks.appLogger.error).toHaveBeenCalled();
  });

  it("returns an empty list when every source fails", async () => {
    prismaMocks.githubInstallation.findMany.mockResolvedValue([{ id: "11" }]);
    mocks.getInstallationClient.mockImplementation(() => {
      throw new Error("installation fetch failed");
    });
    prismaMocks.account.findMany.mockResolvedValue([{ accessToken: "oauth-token", id: "acc-1" }]);
    mocks.getPublicClient.mockReturnValue(
      octokit({
        paginate: vi.fn().mockRejectedValue(new Error("oauth fetch failed")),
        rest: { repos: { listForAuthenticatedUser: vi.fn() } },
      }),
    );

    const repos = await getMyRepos(prismaMock, USER_ID);

    expect(repos).toEqual([]);
  });

  it("returns an empty list when the installation query itself fails", async () => {
    prismaMocks.githubInstallation.findMany.mockRejectedValue(new Error("database is down"));

    const repos = await getMyRepos(prismaMock, USER_ID);

    expect(repos).toEqual([]);
    expect(mocks.appLogger.error).toHaveBeenCalled();
  });
});

describe("searchRepos", () => {
  const searchOctokit = (items: RepoItemFixture[]) => {
    const searchReposCall = vi.fn().mockResolvedValue({ data: { items } });

    return {
      octokit: octokit({ rest: { search: { repos: searchReposCall } } }),
      searchReposCall,
    };
  };

  it.each(["", "a"])("returns without a client for the query %j", async (query) => {
    const repos = await searchRepos(prismaMock, USER_ID, query, undefined);

    expect(repos).toEqual([]);
    expect(mocks.resolveClientContext).not.toHaveBeenCalled();
  });

  it("rejects queries longer than 256 characters before resolving a client", async () => {
    const repos = await searchRepos(prismaMock, USER_ID, "a".repeat(257), undefined);

    expect(repos).toEqual([]);
    expect(mocks.resolveClientContext).not.toHaveBeenCalled();
  });

  it("accepts a query at the 256-character limit", async () => {
    const { octokit: client } = searchOctokit([]);
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "oauth" });

    await searchRepos(prismaMock, USER_ID, "a".repeat(256), undefined);

    expect(mocks.resolveClientContext).toHaveBeenCalled();
  });

  it("asks GitHub for the requested limit, defaulting to 10", async () => {
    const { octokit: client, searchReposCall } = searchOctokit([]);
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "oauth" });

    await searchRepos(prismaMock, USER_ID, "acme", 25);
    await searchRepos(prismaMock, USER_ID, "acme", undefined);

    expect(searchReposCall).toHaveBeenNthCalledWith(1, { per_page: 25, q: "acme" });
    expect(searchReposCall).toHaveBeenNthCalledWith(2, { per_page: 10, q: "acme" });
  });

  it.each(["public", "app"])(
    "constrains a %s context to public repositories and drops private hits",
    async (type) => {
      const { octokit: client, searchReposCall } = searchOctokit([
        repoItem({ full_name: "acme/public", private: false }),
        repoItem({ full_name: "acme/private", private: true }),
      ]);
      mocks.resolveClientContext.mockResolvedValue({ octokit: client, type });

      const repos = await searchRepos(prismaMock, USER_ID, "acme", undefined);

      expect(searchReposCall).toHaveBeenCalledWith({ per_page: 10, q: "acme is:public" });
      expect(repos.map((repo) => repo.fullName)).toEqual(["acme/public"]);
    },
  );

  it("keeps private hits for an OAuth context without adding a visibility qualifier", async () => {
    const { octokit: client, searchReposCall } = searchOctokit([
      repoItem({ full_name: "acme/private", private: true }),
    ]);
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "oauth" });

    const repos = await searchRepos(prismaMock, USER_ID, "acme", undefined);

    expect(searchReposCall).toHaveBeenCalledWith({ per_page: 10, q: "acme" });
    expect(repos[0]?.visibility).toBe(Visibility.PRIVATE);
  });

  it("returns an empty list when the search call fails", async () => {
    const client = octokit({
      rest: { search: { repos: vi.fn().mockRejectedValue(authError(403)) } },
    });
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "oauth" });

    const repos = await searchRepos(prismaMock, USER_ID, "acme", undefined);

    expect(repos).toEqual([]);
    expect(mocks.appLogger.error).toHaveBeenCalled();
  });
});

describe("getRepoInfo", () => {
  it("returns repository data for a private repo through an OAuth client", async () => {
    const data = { full_name: "acme/private", private: true };
    const get = vi.fn().mockResolvedValue({ data });
    mocks.resolveClientContext.mockResolvedValue({
      octokit: octokit({ rest: { repos: { get } } }),
      type: "oauth",
    });

    const result = await getRepoInfo(prismaMock, USER_ID, "acme", "private");

    expect(result).toBe(data);
    expect(get).toHaveBeenCalledWith({ owner: "acme", repo: "private" });
  });

  it("rejects a private repo reached through the public fallback", async () => {
    const get = vi.fn().mockResolvedValue({ data: { private: true } });
    mocks.resolveClientContext.mockResolvedValue({
      octokit: octokit({ rest: { repos: { get } } }),
      type: "public",
    });

    await expect(getRepoInfo(prismaMock, USER_ID, "acme", "private")).rejects.toBeInstanceOf(
      mocks.GitHubAuthRequiredError,
    );
  });

  it("converts a 403 on the system-app path into an auth requirement", async () => {
    const get = vi.fn().mockRejectedValue(authError(403));
    mocks.resolveClientContext.mockResolvedValue({
      octokit: octokit({ rest: { repos: { get } } }),
      type: "app",
    });

    await expect(getRepoInfo(prismaMock, USER_ID, "acme", "private")).rejects.toBeInstanceOf(
      mocks.GitHubAuthRequiredError,
    );
  });

  it("rethrows a not-found error untouched for an authenticated client", async () => {
    const error = authError(404);
    const get = vi.fn().mockRejectedValue(error);
    prismaMocks.account.findMany.mockResolvedValue([]);
    mocks.resolveClientContext.mockResolvedValue({
      octokit: octokit({ rest: { repos: { get } } }),
      type: "oauth",
    });

    await expect(getRepoInfo(prismaMock, USER_ID, "acme", "missing")).rejects.toBe(error);
  });

  it("does not retry a server error", async () => {
    const error = authError(500);
    const get = vi.fn().mockRejectedValue(error);
    mocks.resolveClientContext.mockResolvedValue({
      octokit: octokit({ rest: { repos: { get } } }),
      type: "oauth",
    });

    await expect(getRepoInfo(prismaMock, USER_ID, "acme", "api")).rejects.toBe(error);
    expect(prismaMocks.account.findMany).not.toHaveBeenCalled();
  });
});

describe("getRepoBranches", () => {
  it("checks public access first, then pages through the branches", async () => {
    const get = vi.fn().mockResolvedValue({ data: { private: false } });
    const listBranches = vi.fn();
    const paginate = vi.fn().mockResolvedValue([{ name: "main" }, { name: "release" }]);
    mocks.resolveClientContext.mockResolvedValue({
      octokit: octokit({ paginate, rest: { repos: { get, listBranches } } }),
      type: "public",
    });

    const branches = await getRepoBranches(prismaMock, USER_ID, "acme", "api");

    expect(branches).toEqual(["main", "release"]);
    expect(get).toHaveBeenCalledWith({ owner: "acme", repo: "api" });
    expect(paginate).toHaveBeenCalledWith(listBranches, {
      owner: "acme",
      per_page: 100,
      repo: "api",
    });
  });

  it("skips the access probe for an OAuth client", async () => {
    const get = vi.fn();
    const paginate = vi.fn().mockResolvedValue([{ name: "main" }]);
    mocks.resolveClientContext.mockResolvedValue({
      octokit: octokit({ paginate, rest: { repos: { get, listBranches: vi.fn() } } }),
      type: "oauth",
    });

    await getRepoBranches(prismaMock, USER_ID, "acme", "api");

    expect(get).not.toHaveBeenCalled();
  });
});

describe("getBranchHeadSha", () => {
  const branchResponse = { data: { commit: { sha: "9f2c1d" } } };

  it("returns the head commit of the requested branch", async () => {
    const getBranch = vi.fn().mockResolvedValue(branchResponse);
    mocks.resolveClientContext.mockResolvedValue({
      octokit: octokit({ rest: { repos: { getBranch } } }),
      type: "oauth",
    });

    const sha = await getBranchHeadSha(prismaMock, USER_ID, "acme", "api", "main");

    expect(sha).toBe("9f2c1d");
    expect(getBranch).toHaveBeenCalledWith({ branch: "main", owner: "acme", repo: "api" });
  });

  it("returns null instead of throwing when the call fails", async () => {
    const getBranch = vi.fn().mockRejectedValue(authError(404));
    mocks.resolveClientContext.mockResolvedValue({
      octokit: octokit({ rest: { repos: { getBranch } } }),
      type: "public",
    });

    const sha = await getBranchHeadSha(prismaMock, USER_ID, "acme", "api", "main");

    expect(sha).toBeNull();
  });
});

describe("getRepoTree", () => {
  const treeItems = [
    { path: "src/app.ts", sha: "a1", type: "blob" },
    { path: "src", sha: "b2", type: "tree" },
    { path: undefined, sha: "c3", type: "blob" },
    { path: "node_modules/pkg/index.js", sha: "d4", type: "blob" },
  ];

  const treeOctokit = (get: ReturnType<typeof vi.fn>, getTree: ReturnType<typeof vi.fn>) =>
    octokit({ rest: { git: { getTree }, repos: { get } } });

  it("uses the default branch and keeps only non-ignored blobs", async () => {
    const get = vi.fn().mockResolvedValue({ data: { default_branch: "trunk" } });
    const getTree = vi.fn().mockResolvedValue({ data: { tree: treeItems } });
    mocks.resolveClientContext.mockResolvedValue({
      octokit: treeOctokit(get, getTree),
      type: "oauth",
    });

    const tree = await getRepoTree(prismaMock, USER_ID, "acme", "api");

    expect(getTree).toHaveBeenCalledWith({
      owner: "acme",
      recursive: "1",
      repo: "api",
      tree_sha: "trunk",
    });
    expect(tree).toEqual([{ path: "src/app.ts", sha: "a1", type: "blob" }]);
  });

  it("prefers an explicit branch over the default branch", async () => {
    const get = vi.fn().mockResolvedValue({ data: { default_branch: "trunk" } });
    const getTree = vi.fn().mockResolvedValue({ data: { tree: [] } });
    mocks.resolveClientContext.mockResolvedValue({
      octokit: treeOctokit(get, getTree),
      type: "oauth",
    });

    await getRepoTree(prismaMock, USER_ID, "acme", "api", "release");

    expect(getTree).toHaveBeenCalledWith(expect.objectContaining({ tree_sha: "release" }));
  });

  it("returns an empty tree only for GitHub's empty-repository 409", async () => {
    const get = vi.fn().mockRejectedValue(authError(409));
    prismaMocks.account.findMany.mockResolvedValue([]);
    mocks.resolveClientContext.mockResolvedValue({
      octokit: treeOctokit(get, vi.fn()),
      type: "oauth",
    });

    await expect(getRepoTree(prismaMock, USER_ID, "acme", "api")).resolves.toEqual([]);
  });

  it("surfaces a missing repo or branch instead of pretending the tree is empty", async () => {
    const failure = authError(404);
    prismaMocks.account.findMany.mockResolvedValue([]);
    mocks.resolveClientContext.mockResolvedValue({
      octokit: treeOctokit(vi.fn().mockRejectedValue(failure), vi.fn()),
      type: "oauth",
    });

    await expect(getRepoTree(prismaMock, USER_ID, "acme", "api")).rejects.toBe(failure);
  });

  it("rethrows failures that are not GitHub errors", async () => {
    const get = vi.fn().mockRejectedValue(new Error("socket hang up"));
    mocks.resolveClientContext.mockResolvedValue({
      octokit: treeOctokit(get, vi.fn()),
      type: "oauth",
    });

    await expect(getRepoTree(prismaMock, USER_ID, "acme", "api")).rejects.toThrow("socket hang up");
  });
});

describe("getFileContent", () => {
  const fileOctokit = (getContent: ReturnType<typeof vi.fn>) =>
    octokit({ rest: { repos: { getContent } } });

  it("decodes base64 content and maps the file metadata", async () => {
    const getContent = vi.fn().mockResolvedValue({
      data: {
        content: Buffer.from("hello world").toString("base64"),
        html_url: "https://github.com/acme/api/blob/main/readme.md",
        name: "readme.md",
        sha: "e5f6",
        size: 11,
        type: "file",
      },
    });
    mocks.resolveClientContext.mockResolvedValue({
      octokit: fileOctokit(getContent),
      type: "oauth",
    });

    const file = await getFileContent(prismaMock, USER_ID, "acme", "api", "readme.md", "main");

    expect(file).toEqual({
      content: "hello world",
      meta: {
        name: "readme.md",
        sha: "e5f6",
        size: 11,
        url: "https://github.com/acme/api/blob/main/readme.md",
      },
    });
    expect(getContent).toHaveBeenCalledWith({
      owner: "acme",
      path: "readme.md",
      ref: "main",
      repo: "api",
    });
  });

  it("rejects a directory listing with a bad-request error", async () => {
    const getContent = vi.fn().mockResolvedValue({ data: [{ name: "src", type: "dir" }] });
    mocks.resolveClientContext.mockResolvedValue({
      octokit: fileOctokit(getContent),
      type: "oauth",
    });

    await expect(getFileContent(prismaMock, USER_ID, "acme", "api", "src")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      messageCode: MessageCode.TARGET_NOT_A_FILE,
    });
  });

  it("rejects a submodule entry that is not a plain file", async () => {
    const getContent = vi.fn().mockResolvedValue({
      data: { content: "", name: "vendor", sha: "a7", size: 0, type: "submodule" },
    });
    mocks.resolveClientContext.mockResolvedValue({
      octokit: fileOctokit(getContent),
      type: "oauth",
    });

    const error = await getFileContent(prismaMock, USER_ID, "acme", "api", "vendor").catch(
      (error_: unknown) => error_,
    );

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      code: "BAD_REQUEST",
      messageCode: MessageCode.TARGET_NOT_A_FILE,
    });
  });
});

describe("mapRepos", () => {
  it("maps raw GitHub data, resolves language colors and sets Visibility enum", () => {
    const result = mapFixture([
      repoItem({
        description: "Desc",
        full_name: "acme/repo",
        language: "TypeScript",
        private: true,
        stargazers_count: 10,
        updated_at: "2026-01-01T00:00:00Z",
      }),
    ]);

    expect(result[0]).toEqual({
      description: "Desc",
      fullName: "acme/repo",
      language: "TypeScript",
      languageColor: "#3178c6",
      stars: 10,
      updatedAt: "2026-01-01T00:00:00Z",
      visibility: Visibility.PRIVATE,
    });
  });

  it("defaults missing fields and stamps the current time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-04T05:06:07.000Z"));

    const result = mapFixture([
      repoItem({
        description: undefined,
        language: null,
        private: false,
        updated_at: undefined,
      }),
    ]);

    expect(result[0]).toEqual({
      description: null,
      fullName: "acme/api",
      language: null,
      languageColor: "#cccccc",
      stars: 3,
      updatedAt: "2026-03-04T05:06:07.000Z",
      visibility: Visibility.PUBLIC,
    });
  });

  it("falls back to the default color for an unrecognized language", () => {
    const result = mapFixture([repoItem({ language: "unknown-language" })]);

    expect(result[0]?.languageColor).toBe("#cccccc");
    expect(result[0]?.language).toBe("unknown-language");
  });
});

describe("executeWithFallback", () => {
  it("returns the operation result without touching stored tokens on success", async () => {
    const operation = vi.fn().mockResolvedValue("first-try");

    const result = await executeWithFallback(
      prismaMock,
      USER_ID,
      octokit({}),
      "installation",
      operation,
    );

    expect(result).toBe("first-try");
    expect(prismaMocks.account.findMany).not.toHaveBeenCalled();
  });

  it("recovers from 401/403 by iterating over secondary OAuth tokens", async () => {
    const fallbackClient = octokit({});
    mocks.getPublicClient.mockReturnValue(fallbackClient);
    prismaMocks.account.findMany.mockResolvedValue([{ accessToken: "backup-token" }]);

    const operation = vi
      .fn()
      .mockRejectedValueOnce(authError(401))
      .mockResolvedValueOnce("recovered-data");

    const result = await executeWithFallback(
      prismaMock,
      USER_ID,
      octokit({}),
      "installation",
      operation,
    );

    expect(result).toBe("recovered-data");
    expect(mocks.getPublicClient).toHaveBeenCalledWith("backup-token");
    expect(prismaMocks.account.findMany).toHaveBeenCalledWith({
      where: { accessToken: { not: null }, providerId: "github", userId: USER_ID },
    });
  });

  it("skips tokens that are empty and stops at the first success", async () => {
    const deadClient = octokit({ dead: true });
    const goodClient = octokit({ good: true });
    mocks.getPublicClient.mockImplementation((token: string) =>
      token === "good-token" ? goodClient : deadClient,
    );
    prismaMocks.account.findMany.mockResolvedValue([
      { accessToken: null },
      { accessToken: "dead-token" },
      { accessToken: "good-token" },
    ]);

    const operation = vi.fn(async (client: OctokitInstance) => {
      if (client === goodClient) {
        return "from-good-token";
      }

      throw authError(403);
    });

    const result = await executeWithFallback(prismaMock, USER_ID, octokit({}), "oauth", operation);

    expect(result).toBe("from-good-token");
    expect(mocks.getPublicClient.mock.calls.map(([token]) => token)).toEqual([
      "dead-token",
      "good-token",
    ]);
  });

  it("rethrows the original error when every stored token fails", async () => {
    mocks.getPublicClient.mockReturnValue(octokit({}));
    prismaMocks.account.findMany.mockResolvedValue([
      { accessToken: "dead-token" },
      { accessToken: "stale-token" },
    ]);
    const error = authError(401);
    const operation = vi.fn().mockRejectedValue(error);

    await expect(
      executeWithFallback(prismaMock, USER_ID, octokit({}), "installation", operation),
    ).rejects.toBe(error);
    expect(mocks.getPublicClient).toHaveBeenCalledTimes(2);
  });

  it.each(["public", "app"] as const)(
    "does not try stored tokens for a %s context",
    async (type) => {
      const operation = vi.fn().mockRejectedValue(authError(403));

      await expect(
        executeWithFallback(prismaMock, USER_ID, octokit({}), type, operation),
      ).rejects.toMatchObject({ status: 403 });
      expect(prismaMocks.account.findMany).not.toHaveBeenCalled();
    },
  );

  it("does not retry a status that is not in the retryable set", async () => {
    const error = authError(500);
    const operation = vi.fn().mockRejectedValue(error);

    await expect(
      executeWithFallback(prismaMock, USER_ID, octokit({}), "installation", operation),
    ).rejects.toBe(error);
    expect(prismaMocks.account.findMany).not.toHaveBeenCalled();
  });
});

describe("calculateBusFactor", () => {
  const makeRepo = (visibility: "PRIVATE" | "PUBLIC" = "PUBLIC"): Repo =>
    ({ id: "repo-uuid", name: "repo", owner: "acme", visibility }) as Repo;

  beforeEach(() => {
    prismaMocks.account.findMany.mockResolvedValue([]);
  });

  it("calculates bus factor = 1 when single contributor owns >= 50% commits", async () => {
    const client = createOctokitMock([
      { contributions: 60, login: "lead" },
      { contributions: 40, login: "dev" },
    ]);
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "oauth" });

    const result = await calculateBusFactor(makeRepo(), USER_ID, prismaMock);

    expect(result.busFactor).toBe(1);
    expect(result.rawContributors[0]?.login).toBe("lead");
  });

  it("calculates bus factor = 2 when two contributors are required to reach 50%", async () => {
    const client = createOctokitMock([
      { contributions: 30, login: "alice" },
      { contributions: 25, login: "bob" },
      { contributions: 25, login: "carol" },
      { contributions: 20, login: "dave" },
    ]);
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "oauth" });

    const result = await calculateBusFactor(makeRepo(), USER_ID, prismaMock);

    expect(result.busFactor).toBe(2);
  });

  it("returns busFactor = 0 safely for repositories with no commits", async () => {
    const client = createOctokitMock([{ contributions: 0, login: "bot" }]);
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "oauth" });

    const result = await calculateBusFactor(makeRepo(), USER_ID, prismaMock);

    expect(result.busFactor).toBe(0);
  });

  it("sorts contributors and labels a missing login", async () => {
    const client = createOctokitMock([
      { contributions: 5, login: null },
      { contributions: 10, login: "lead" },
    ]);
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "oauth" });

    const result = await calculateBusFactor(makeRepo(), USER_ID, prismaMock);

    expect(result.rawContributors.map((contributor) => contributor.login)).toEqual([
      "lead",
      "unknown",
    ]);
  });

  it("looks up the client for the repository owner with both fallbacks enabled", async () => {
    const client = createOctokitMock([{ contributions: 1, login: "lead" }]);
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "oauth" });

    await calculateBusFactor(makeRepo(), USER_ID, prismaMock);

    expect(mocks.resolveClientContext).toHaveBeenCalledWith(prismaMock, USER_ID, {
      allowPublicFallback: true,
      allowSystemFallback: true,
      owner: "acme",
    });
  });

  it("blocks unauthenticated access to private repositories", async () => {
    const client = createOctokitMock([]);
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "public" });

    await expect(
      calculateBusFactor(makeRepo("PRIVATE"), USER_ID, prismaMock),
    ).rejects.toBeInstanceOf(mocks.GitHubAuthRequiredError);
  });

  it("reports a private repo as auth-required when the fallback says not found", async () => {
    const client = {
      paginate: vi.fn().mockRejectedValue(authError(404)),
      rest: { repos: { listContributors: vi.fn() } },
    } as unknown as OctokitInstance;
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "oauth" });

    await expect(
      calculateBusFactor(makeRepo("PRIVATE"), USER_ID, prismaMock),
    ).rejects.toBeInstanceOf(mocks.GitHubAuthRequiredError);
  });

  it("defaults to zero for a public repo when the API is rate limited", async () => {
    const client = {
      paginate: vi.fn().mockRejectedValue(authError(403)),
      rest: { repos: { listContributors: vi.fn() } },
    } as unknown as OctokitInstance;
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "public" });

    const result = await calculateBusFactor(makeRepo(), USER_ID, prismaMock);

    expect(result).toEqual({ busFactor: 0, rawContributors: [] });
  });

  it("rethrows an unexpected failure for a public repo", async () => {
    const error = authError(500);
    const client = {
      paginate: vi.fn().mockRejectedValue(error),
      rest: { repos: { listContributors: vi.fn() } },
    } as unknown as OctokitInstance;
    mocks.resolveClientContext.mockResolvedValue({ octokit: client, type: "public" });

    await expect(calculateBusFactor(makeRepo(), USER_ID, prismaMock)).rejects.toBe(error);
  });

  it("stops paging contributors once 500 have been collected", async () => {
    const done = vi.fn();
    const page = Array.from({ length: 250 }, (_, index) => ({
      contributions: 1,
      login: `dev-${index}`,
    }));
    const paginate = vi.fn(
      async (
        _route: unknown,
        _params: unknown,
        callback: (response: { data: typeof page }, stop: () => void) => typeof page,
      ) => {
        const collected: typeof page = [];
        for (const current of [page, page, page]) {
          collected.push(...callback({ data: current }, done));
          if (done.mock.calls.length > 0) {
            break;
          }
        }
        return collected;
      },
    );
    mocks.resolveClientContext.mockResolvedValue({
      octokit: octokit({ paginate, rest: { repos: { listContributors: vi.fn() } } }),
      type: "oauth",
    });

    const result = await calculateBusFactor(makeRepo(), USER_ID, prismaMock);

    expect(done).toHaveBeenCalledTimes(1);
    expect(result.rawContributors).toHaveLength(500);
    expect(result.busFactor).toBe(250);
  });
});
