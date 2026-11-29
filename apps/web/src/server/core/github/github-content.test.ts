import { MessageCode } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "@/server/core/api-error";

import type { DbClient, PrismaClientExtended } from "../db";
import { githubBrowseService } from "./github-content";

const mocks = vi.hoisted(() => ({
  appLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  GitHubAuthRequiredError: class GitHubAuthRequiredError extends Error {},
  getRawFileContent: vi.fn(),
  getRepoBranches: vi.fn(),
  getRepoTree: vi.fn(),
  searchRepos: vi.fn(),
}));

vi.mock("../app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("./github-api", () => ({
  getFileContent: mocks.getRawFileContent,
  getRepoBranches: mocks.getRepoBranches,
  getRepoTree: mocks.getRepoTree,
  searchRepos: mocks.searchRepos,
}));
vi.mock("./github-client", () => ({
  GitHubAuthRequiredError: mocks.GitHubAuthRequiredError,
}));

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a6e";
const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a7f";
const PATH = "src/index.ts";

const prismaMock = {} as PrismaClientExtended;

function makeDb(repo: { defaultBranch: string; name: string; owner: string } | null) {
  return {
    repo: { findUnique: vi.fn().mockResolvedValue(repo) },
  } as unknown as DbClient;
}

function makeRepo() {
  return makeDb({ defaultBranch: "main", name: "demo", owner: "acme" });
}

function octokitError(status: number) {
  return Object.assign(new Error(`GitHub responded with ${status}`), { status });
}

function fileRequest(overrides: Partial<Parameters<typeof githubBrowseService.getFileContent>[0]>) {
  return {
    db: makeRepo(),
    path: PATH,
    prisma: prismaMock,
    repoId: REPO_ID,
    userId: USER_ID,
    workspaceId: WORKSPACE_ID,
    ...overrides,
  };
}

describe("githubBrowseService.getBranches", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns the branch names GitHub reports", async () => {
    mocks.getRepoBranches.mockResolvedValue(["main", "release/1.x"]);

    const branches = await githubBrowseService.getBranches(prismaMock, USER_ID, "acme", "demo");

    expect(branches).toEqual(["main", "release/1.x"]);
    expect(mocks.getRepoBranches).toHaveBeenCalledWith(prismaMock, USER_ID, "acme", "demo");
  });

  it("maps a missing GitHub connection to a connection-required error", async () => {
    mocks.getRepoBranches.mockRejectedValue(new mocks.GitHubAuthRequiredError());

    await expect(
      githubBrowseService.getBranches(prismaMock, USER_ID, "acme", "demo"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      messageCode: MessageCode.GITHUB_CONNECTION_REQUIRED,
    });
  });

  it("maps a 404 to a not-found error", async () => {
    mocks.getRepoBranches.mockRejectedValue(octokitError(404));

    await expect(
      githubBrowseService.getBranches(prismaMock, USER_ID, "acme", "demo"),
    ).rejects.toMatchObject({ code: "NOT_FOUND", messageCode: MessageCode.NOT_FOUND });
  });

  it("rethrows an unclassified GitHub failure unchanged", async () => {
    const failure = octokitError(500);
    mocks.getRepoBranches.mockRejectedValue(failure);

    await expect(githubBrowseService.getBranches(prismaMock, USER_ID, "acme", "demo")).rejects.toBe(
      failure,
    );
  });
});

describe("githubBrowseService.getFileContent", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns content and metadata for a repository in the caller's workspace", async () => {
    const meta = {
      name: "index.ts",
      sha: "a1b2c3d",
      size: 19,
      url: "https://github.com/acme/demo",
    };
    const db = makeRepo();
    mocks.getRawFileContent.mockResolvedValue({ content: "export const x = 1;", meta });

    const result = await githubBrowseService.getFileContent(fileRequest({ db }));

    expect(result).toEqual({ content: "export const x = 1;", meta });
    expect(db.repo.findUnique).toHaveBeenCalledWith({
      where: { id: REPO_ID, workspaceId: WORKSPACE_ID },
    });
    expect(mocks.getRawFileContent).toHaveBeenCalledWith(
      prismaMock,
      USER_ID,
      "acme",
      "demo",
      PATH,
      "main",
    );
  });

  it("returns an empty file as an empty string rather than null", async () => {
    mocks.getRawFileContent.mockResolvedValue({
      content: "",
      meta: { name: "empty.txt", sha: "e3b0c442", size: 0, url: null },
    });

    const result = await githubBrowseService.getFileContent(fileRequest({}));

    expect(result.content).toBe("");
    expect(result.meta.size).toBe(0);
  });

  it("lets a typed transport error through instead of masking it as a 500", async () => {
    const notAFile = new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.TARGET_NOT_A_FILE,
      publicMessage: "Target path is not a file",
    });
    mocks.getRawFileContent.mockRejectedValue(notAFile);

    await expect(githubBrowseService.getFileContent(fileRequest({}))).rejects.toBe(notAFile);
  });

  it("uses the explicit branch instead of the repository default", async () => {
    mocks.getRawFileContent.mockResolvedValue({ content: "x", meta: {} });

    await githubBrowseService.getFileContent(
      fileRequest({ branch: "feature/dxnx-294", db: makeRepo() }),
    );

    expect(mocks.getRawFileContent).toHaveBeenCalledWith(
      prismaMock,
      USER_ID,
      "acme",
      "demo",
      PATH,
      "feature/dxnx-294",
    );
  });

  it("throws NOT_FOUND when the repository belongs to another workspace", async () => {
    const db = makeDb(null);

    await expect(githubBrowseService.getFileContent(fileRequest({ db }))).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.REPO_NOT_FOUND,
    });

    expect(db.repo.findUnique).toHaveBeenCalledWith({
      where: { id: REPO_ID, workspaceId: WORKSPACE_ID },
    });
    expect(mocks.getRawFileContent).not.toHaveBeenCalled();
  });

  it("maps a missing GitHub connection to a connection-required error", async () => {
    mocks.getRawFileContent.mockRejectedValue(new mocks.GitHubAuthRequiredError());

    await expect(githubBrowseService.getFileContent(fileRequest({}))).rejects.toMatchObject({
      code: "FORBIDDEN",
      messageCode: MessageCode.GITHUB_CONNECTION_REQUIRED,
    });
  });

  it("maps a 403 to a forbidden error", async () => {
    mocks.getRawFileContent.mockRejectedValue(octokitError(403));

    await expect(githubBrowseService.getFileContent(fileRequest({}))).rejects.toMatchObject({
      code: "FORBIDDEN",
      messageCode: MessageCode.GITHUB_CONNECTION_REQUIRED,
    });
  });

  it("maps a 404 to a file-not-found error", async () => {
    mocks.getRawFileContent.mockRejectedValue(octokitError(404));

    await expect(githubBrowseService.getFileContent(fileRequest({}))).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.NOT_FOUND,
    });
  });

  it("surfaces a rate limit unchanged so the caller sees a 429", async () => {
    const rateLimited = octokitError(429);
    mocks.getRawFileContent.mockRejectedValue(rateLimited);

    await expect(githubBrowseService.getFileContent(fileRequest({}))).rejects.toBe(rateLimited);
  });

  it("wraps a transport failure as a GitHub fetch failure", async () => {
    mocks.getRawFileContent.mockRejectedValue(new Error("socket hang up"));

    await expect(githubBrowseService.getFileContent(fileRequest({}))).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      messageCode: MessageCode.GITHUB_FILE_FETCH_FAILED,
    });
  });
});

describe("githubBrowseService.getRepoFiles", () => {
  const tree = [
    {
      path: "src/server/app.ts",
      sha: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0",
      type: "blob" as const,
    },
    {
      path: "README.md",
      sha: "0123456789abcdef0123456789abcdef01234567",
      type: "blob" as const,
    },
    {
      path: "src/server",
      sha: "fedcba9876543210fedcba9876543210fedcba98",
      type: "tree" as const,
    },
    {
      path: "scripts/build.ts",
      sha: "1111111122222222333333334444444455555555",
      type: "blob" as const,
    },
  ];

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("lists files with a blob flag, a short sha and the importance score", async () => {
    mocks.getRepoTree.mockResolvedValue(tree);

    const rows = await githubBrowseService.getRepoFiles(
      prismaMock,
      USER_ID,
      "acme",
      "demo",
      "main",
    );

    expect(rows).toEqual([
      ["src/server/app.ts", 1, "a1b2c3d", 1],
      ["README.md", 1, "0123456", 0],
      ["src/server", 0, "fedcba9", 1],
      ["scripts/build.ts", 1, "1111111", 0],
    ]);
    expect(mocks.getRepoTree).toHaveBeenCalledWith(prismaMock, USER_ID, "acme", "demo", "main");
  });

  it("leaves the branch undefined when the caller does not pin one", async () => {
    mocks.getRepoTree.mockResolvedValue([]);

    const rows = await githubBrowseService.getRepoFiles(prismaMock, USER_ID, "acme", "demo");

    expect(rows).toEqual([]);
    expect(mocks.getRepoTree).toHaveBeenCalledWith(prismaMock, USER_ID, "acme", "demo", undefined);
  });

  it("maps a missing GitHub connection to a connection-required error", async () => {
    mocks.getRepoTree.mockRejectedValue(new mocks.GitHubAuthRequiredError());

    await expect(
      githubBrowseService.getRepoFiles(prismaMock, USER_ID, "acme", "demo"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      messageCode: MessageCode.GITHUB_CONNECTION_REQUIRED,
    });
  });

  it("throws a fetch failure when GitHub returns no tree", async () => {
    mocks.getRepoTree.mockResolvedValue(null);

    await expect(
      githubBrowseService.getRepoFiles(prismaMock, USER_ID, "acme", "demo"),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      messageCode: MessageCode.GITHUB_FILES_FETCH_FAILED,
    });
  });
});

describe("githubBrowseService.searchGithub", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("asks for ten matches and returns them", async () => {
    const repos = [{ fullName: "acme/demo" }];
    mocks.searchRepos.mockResolvedValue(repos);

    const result = await githubBrowseService.searchGithub(prismaMock, USER_ID, "demo");

    expect(result).toEqual(repos);
    expect(mocks.searchRepos).toHaveBeenCalledWith(prismaMock, USER_ID, "demo", 10);
  });

  it("maps a missing GitHub connection to a search-specific error", async () => {
    mocks.searchRepos.mockRejectedValue(new mocks.GitHubAuthRequiredError());

    await expect(
      githubBrowseService.searchGithub(prismaMock, USER_ID, "demo"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      messageCode: MessageCode.GITHUB_CONNECTION_SEARCH_REQUIRED,
    });
  });

  it("rethrows a search failure that is not about the connection", async () => {
    const failure = octokitError(500);
    mocks.searchRepos.mockRejectedValue(failure);

    await expect(githubBrowseService.searchGithub(prismaMock, USER_ID, "demo")).rejects.toBe(
      failure,
    );
  });
});
