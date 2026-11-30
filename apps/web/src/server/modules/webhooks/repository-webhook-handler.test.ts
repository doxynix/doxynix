import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn() },
  deleteMany: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/db", () => ({
  prisma: { repo: { deleteMany: mocks.deleteMany, updateMany: mocks.updateMany } },
}));

import type { RepositoryPayload } from "@/server/core/github/github-webhook.types";

import { handleRepositoryEvent } from "./repository-webhook-handler";

const GITHUB_ID = 4242;
const REPO_NAME = "ivan/doxynix";
const REPO_URL = "https://github.com/ivan/doxynix";
const REPO_DESCRIPTION = "Documentation that stays in sync with the code.";

type RepositoryOptions = {
  description?: string | null;
  name?: string;
};

type PayloadOptions = {
  action?: string;
  repository?: RepositoryOptions;
};

function makeRepository(overrides: RepositoryOptions = {}) {
  return {
    default_branch: "main",
    description: REPO_DESCRIPTION,
    forks_count: 12,
    full_name: REPO_NAME,
    html_url: REPO_URL,
    id: GITHUB_ID,
    language: "TypeScript",
    license: null,
    name: "doxynix",
    open_issues_count: 7,
    owner: { avatar_url: "https://avatars.githubusercontent.com/u/4242", login: "ivan" },
    private: false,
    pushed_at: null,
    size: 4321,
    stargazers_count: 210,
    topics: ["documentation"],
    visibility: "public",
    ...overrides,
  };
}

function makePayload(options: PayloadOptions = {}): RepositoryPayload {
  const { action = "renamed", repository = {} } = options;

  return { action, repository: makeRepository(repository) } as unknown as RepositoryPayload;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.deleteMany.mockResolvedValue({ count: 1 });
});

describe("handleRepositoryEvent", () => {
  it("logs every accepted repository event with its action", async () => {
    await handleRepositoryEvent(makePayload({ action: "renamed" }));

    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      action: "renamed",
      githubId: GITHUB_ID,
      msg: "repository_webhook_received",
      repoName: REPO_NAME,
    });
  });

  it("deletes every mirrored row on deleted and skips the metadata sync", async () => {
    // breaks when: the early return is dropped and a deleted repo is re-created by the sync write.
    mocks.deleteMany.mockResolvedValue({ count: 2 });

    await handleRepositoryEvent(makePayload({ action: "deleted" }));

    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { githubId: GITHUB_ID } });
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      affectedRows: 2,
      githubId: GITHUB_ID,
      msg: "repository_deleted_in_db",
    });
  });

  it("writes the refreshed metadata for a renamed repository", async () => {
    // breaks when: the sync action stops calling the metadata update with the payload values.
    await handleRepositoryEvent(
      makePayload({ action: "renamed", repository: { name: "doxynix-renamed" } }),
    );

    expect(mocks.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      data: expect.objectContaining({
        description: REPO_DESCRIPTION,
        name: "doxynix-renamed",
        url: REPO_URL,
        visibility: "PUBLIC",
      }),
      where: { githubId: GITHUB_ID },
    });
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it.each(["edited", "privatized", "publicized", "transferred", "unarchived"])(
    "syncs metadata for %s",
    async (action) => {
      // breaks when: a state transition leaves the stale repo row behind.
      await handleRepositoryEvent(makePayload({ action }));

      expect(mocks.updateMany).toHaveBeenCalledTimes(1);
      expect(mocks.appLogger.info).toHaveBeenCalledWith({
        action,
        githubId: GITHUB_ID,
        msg: "repository_state_updated",
      });
    },
  );

  it("records the archive and still syncs the metadata", async () => {
    // breaks when: archived stops being both its own log line and a sync action.
    await handleRepositoryEvent(makePayload({ action: "archived" }));

    expect(mocks.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      githubId: GITHUB_ID,
      msg: "repository_archived",
    });
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      action: "archived",
      githubId: GITHUB_ID,
      msg: "repository_state_updated",
    });
  });

  it.each(["created", "unhandled_action"])(
    "ignores %s without writing the repo row",
    async (action) => {
      // breaks when: an action outside the sync list starts mutating the row.
      await handleRepositoryEvent(makePayload({ action }));

      expect(mocks.updateMany).not.toHaveBeenCalled();
      expect(mocks.deleteMany).not.toHaveBeenCalled();
      expect(mocks.appLogger.info).toHaveBeenCalledTimes(1);
    },
  );

  it("logs a failed delete and rethrows so the delivery is marked failed", async () => {
    // breaks when: the catch swallows the error and GitHub is told the deletion succeeded.
    const failure = new Error("database unavailable");
    mocks.deleteMany.mockRejectedValue(failure);

    await expect(handleRepositoryEvent(makePayload({ action: "deleted" }))).rejects.toThrow(
      "database unavailable",
    );

    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      error: failure,
      msg: "repository_webhook_error",
    });
  });

  it("completes when the metadata sync fails, because the sync owns that failure", async () => {
    // breaks when: syncRepoMetadata starts rethrowing and a transient write fails the delivery.
    mocks.updateMany.mockRejectedValue(new Error("database refused the write"));

    await expect(
      handleRepositoryEvent(makePayload({ action: "renamed" })),
    ).resolves.toBeUndefined();

    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      error: "database refused the write",
      githubId: GITHUB_ID,
      msg: "failed_to_sync_repo_metadata",
    });
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      action: "renamed",
      githubId: GITHUB_ID,
      msg: "repository_state_updated",
    });
  });
});
