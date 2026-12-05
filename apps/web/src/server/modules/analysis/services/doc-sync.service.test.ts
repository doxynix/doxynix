import type { Repo } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

const {
  applyFixMock,
  createFixMock,
  getInstallationClientMock,
  logMock,
  resolvePathMock,
  updateStatusMock,
} = vi.hoisted(() => ({
  applyFixMock: vi.fn(),
  createFixMock: vi.fn(),
  getInstallationClientMock: vi.fn(() => "octokit"),
  logMock: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  resolvePathMock: vi.fn(({ type }: { type: string }) => `docs/${type.toLowerCase()}.md`),
  updateStatusMock: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: logMock }));
vi.mock("@/server/core/github/github-client", () => ({
  getInstallationClient: getInstallationClientMock,
}));
vi.mock("@/server/modules/analysis/services/document-materialization", () => ({
  resolveDocumentMaterializedPath: resolvePathMock,
}));
vi.mock("../analysis.repository", () => ({
  analysisRepo: { create: createFixMock, updateStatus: updateStatusMock },
}));
vi.mock("../logic/fix-generator", () => ({
  FixService: class {
    applyFix = applyFixMock;
  },
}));

import { docSyncService } from "./doc-sync.service";

const REPO = {
  defaultBranch: "main",
  id: "repo-1",
  name: "demo",
  owner: "acme",
  workspaceId: "ws-1",
} as unknown as Repo;

const DOCS = {
  generatedApiMarkdown: "api",
  generatedArchitecture: "arch",
  generatedChangelog: "change",
  generatedContributing: "contrib",
  generatedReadme: "readme",
};

function syncDb(installation: unknown = { id: 123n }) {
  const findFirst = vi.fn().mockResolvedValue(installation);

  return { db: { githubInstallation: { findFirst } } as unknown as DbClient, findFirst };
}

beforeEach(() => {
  vi.clearAllMocks();
  createFixMock.mockResolvedValue({ id: "fix-1" });
  applyFixMock.mockResolvedValue({ prNumber: 5, prUrl: "https://pr/5" });
  updateStatusMock.mockResolvedValue(undefined);
});

describe("docSyncService.autoSyncDocsToGithub", () => {
  it("does nothing when no generated doc carries content", async () => {
    const { db, findFirst } = syncDb();

    await expect(docSyncService.autoSyncDocsToGithub(db, REPO, {}, "sha")).resolves.toBeNull();

    expect(findFirst).not.toHaveBeenCalled();
    expect(logMock.info).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "No generated documentation files to sync to GitHub." }),
    );
  });

  it("skips the PR when the workspace has no GitHub App installation", async () => {
    const { db } = syncDb(null);

    await expect(docSyncService.autoSyncDocsToGithub(db, REPO, DOCS, "sha")).resolves.toBeNull();

    expect(logMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "GitHub App installation not found. Skipping automatic documentation PR.",
      }),
    );
    expect(createFixMock).not.toHaveBeenCalled();
  });

  it("opens the docs PR with every generated file and records PR_OPENED", async () => {
    const { db, findFirst } = syncDb();

    await expect(
      docSyncService.autoSyncDocsToGithub(db, REPO, DOCS, "deadbeefcafe"),
    ).resolves.toStrictEqual({ prNumber: 5, prUrl: "https://pr/5" });

    expect(findFirst).toHaveBeenCalledWith({
      where: { accountLogin: "acme", isSuspended: false },
    });
    expect(getInstallationClientMock).toHaveBeenCalledWith(123);

    const createArgs = createFixMock.mock.calls[0]?.[1] as {
      branch: string;
      createdByUser: boolean;
      description: string;
      repoId: string;
      title: string;
    };
    expect(createArgs).toEqual({
      branch: expect.any(String),
      createdByUser: false,
      description: "Automatically generated documentation update based on commit deadbee.",
      repoId: "repo-1",
      title: "Doxynix: Sync Project Documentation",
    });

    expect(applyFixMock).toHaveBeenCalledWith("octokit", {
      branch: createArgs.branch,
      defaultBranch: "main",
      fixedFiles: [
        { filePath: "docs/readme.md", newContent: "readme" },
        { filePath: "docs/api.md", newContent: "api" },
        { filePath: "docs/architecture.md", newContent: "arch" },
        { filePath: "docs/contributing.md", newContent: "contrib" },
        { filePath: "docs/changelog.md", newContent: "change" },
      ],
      fixId: "fix-1",
      owner: "acme",
      repoId: "repo-1",
      repoName: "demo",
      title: "📝 Doxynix: Sync latest project documentation",
    });
    expect(updateStatusMock).toHaveBeenCalledWith(db, "fix-1", "PR_OPENED", {
      githubPrNumber: 5,
      githubPrUrl: "https://pr/5",
    });
    expect(logMock.info).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "Documentation sync PR successfully opened on GitHub",
        prNumber: 5,
        repoId: "repo-1",
      }),
    );
  });

  it("includes only the docs that were generated", async () => {
    const { db } = syncDb();

    await docSyncService.autoSyncDocsToGithub(db, REPO, { generatedReadme: "readme" }, "sha");

    expect(applyFixMock.mock.calls[0]?.[1].fixedFiles).toStrictEqual([
      { filePath: "docs/readme.md", newContent: "readme" },
    ]);
  });

  it("marks the created fix FAILED when the PR cannot be opened", async () => {
    const { db } = syncDb();
    applyFixMock.mockRejectedValue(new Error("github down"));

    await expect(docSyncService.autoSyncDocsToGithub(db, REPO, DOCS, "sha")).resolves.toBeNull();

    expect(updateStatusMock).toHaveBeenCalledWith(db, "fix-1", "FAILED");
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        error: "github down",
        msg: "Failed to automatically sync documentation to GitHub.",
      }),
    );
  });

  it("logs a failed FAILED-status write without masking the original error", async () => {
    const { db } = syncDb();
    applyFixMock.mockRejectedValue(new Error("github down"));
    updateStatusMock.mockRejectedValueOnce(new Error("db down"));

    await expect(docSyncService.autoSyncDocsToGithub(db, REPO, DOCS, "sha")).resolves.toBeNull();

    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.objectContaining({ message: "db down" }) }),
    );
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Failed to update failed fix status in DB" }),
    );
    expect(logMock.error).toHaveBeenCalledWith(expect.objectContaining({ error: "github down" }));
  });

  it("stringifies a non-Error failure and does not touch a fix that was never created", async () => {
    const { db, findFirst } = syncDb();
    findFirst.mockRejectedValue("boom");

    await expect(docSyncService.autoSyncDocsToGithub(db, REPO, DOCS, "sha")).resolves.toBeNull();

    expect(updateStatusMock).not.toHaveBeenCalled();
    expect(logMock.error).toHaveBeenCalledWith(expect.objectContaining({ error: "boom" }));
  });

  it("does not mark a fix failed when the repository write itself failed", async () => {
    const { db } = syncDb();
    createFixMock.mockRejectedValue(new Error("db down"));

    await docSyncService.autoSyncDocsToGithub(db, REPO, DOCS, "sha");

    expect(applyFixMock).not.toHaveBeenCalled();
    expect(updateStatusMock).not.toHaveBeenCalled();
  });
});
