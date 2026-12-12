import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appLogger: { info: vi.fn() },
  findManyRepos: vi.fn(),
  findUniqueEntitlement: vi.fn(),
  findUniqueUsage: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/db", () => ({
  prisma: {
    repo: { findMany: mocks.findManyRepos },
    workspaceEntitlement: { findUnique: mocks.findUniqueEntitlement },
    workspaceUsage: { findUnique: mocks.findUniqueUsage },
  },
}));

import type { PushPayload } from "@/server/core/github/github-webhook.types";

import { handlePushEvent } from "./push-webhook-handler";

const GITHUB_ID = 4242;
const REPO_NAME = "ivan/doxynix";
const DEFAULT_BRANCH = "main";
const WORKSPACE_ID = "018f0000-0000-7000-8000-0000000000ee";
const OTHER_WORKSPACE_ID = "018f0000-0000-7000-8000-0000000000ef";
const RECEIVED_MSG = "push_webhook_received_default_branch";
const DISABLED_MSG = "push_autoresync_disabled";

type EntitlementRow = {
  accessState: string;
  aiTokensPerMonth: null | number;
  analysesPerMonth: null | number;
  autoResync: boolean;
  graceEndsAt: Date | null;
  planCode: string;
  prReviews: boolean;
  privateReposAllowed: boolean;
  reposLimit: null | number;
  revision: bigint;
  seatLimit: number;
  workspaceId: string;
};

function entitlement(overrides: Partial<EntitlementRow> = {}): EntitlementRow {
  return {
    accessState: "ACTIVE",
    aiTokensPerMonth: null,
    analysesPerMonth: null,
    autoResync: false,
    graceEndsAt: null,
    planCode: "HOBBY",
    privateReposAllowed: false,
    prReviews: false,
    reposLimit: 3,
    revision: 1n,
    seatLimit: 1,
    workspaceId: WORKSPACE_ID,
    ...overrides,
  };
}

type PayloadOptions = {
  commits?: Array<{ id: string }>;
  ref?: string;
};

function makePayload(options: PayloadOptions = {}): PushPayload {
  const { commits = [{ id: "commit-1" }], ref = `refs/heads/${DEFAULT_BRANCH}` } = options;

  return {
    commits,
    ref,
    repository: {
      default_branch: DEFAULT_BRANCH,
      full_name: REPO_NAME,
      id: GITHUB_ID,
    },
  } as unknown as PushPayload;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findManyRepos.mockResolvedValue([{ workspaceId: WORKSPACE_ID }]);
  mocks.findUniqueEntitlement.mockResolvedValue(entitlement());
  mocks.findUniqueUsage.mockResolvedValue(null);
});

describe("handlePushEvent", () => {
  it("ignores a push to a non-default branch without reading any repo", async () => {
    // breaks when: the default-branch guard disappears and every branch starts a resync.
    await expect(handlePushEvent(makePayload({ ref: "refs/heads/feature/login" }))).resolves.toBe(
      undefined,
    );

    expect(mocks.findManyRepos).not.toHaveBeenCalled();
    expect(mocks.appLogger.info).not.toHaveBeenCalled();
  });

  it("ignores a default-branch push that carries no commits", async () => {
    // breaks when: the empty-commit guard disappears and a branch deletion looks like a change.
    await expect(handlePushEvent(makePayload({ commits: [] }))).resolves.toBe(undefined);

    expect(mocks.findManyRepos).not.toHaveBeenCalled();
    expect(mocks.appLogger.info).not.toHaveBeenCalled();
  });

  it("finds every workspace connected to the pushed repository", async () => {
    // breaks when: the lookup starts picking a single workspace instead of fanning out by githubId.
    await handlePushEvent(makePayload({ commits: [{ id: "c1" }, { id: "c2" }] }));

    expect(mocks.findManyRepos).toHaveBeenCalledWith({
      select: { workspaceId: true },
      where: { githubId: GITHUB_ID },
    });
  });

  it("logs the accepted default-branch push with its commit count", async () => {
    await handlePushEvent(makePayload({ commits: [{ id: "c1" }, { id: "c2" }, { id: "c3" }] }));

    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      branch: DEFAULT_BRANCH,
      commitCount: 3,
      msg: RECEIVED_MSG,
      repoName: REPO_NAME,
    });
  });

  it("reads the entitlement of the workspace behind the repository", async () => {
    await handlePushEvent(makePayload());

    expect(mocks.findUniqueEntitlement).toHaveBeenCalledWith({
      where: { workspaceId: WORKSPACE_ID },
    });
  });

  it("reports a workspace whose plan does not allow auto resync", async () => {
    // breaks when: the autoResync gate stops being evaluated per workspace.
    mocks.findUniqueEntitlement.mockResolvedValue(
      entitlement({ autoResync: false, planCode: "HOBBY" }),
    );

    await handlePushEvent(makePayload());

    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      msg: DISABLED_MSG,
      planCode: "HOBBY",
      repoName: REPO_NAME,
      workspaceId: WORKSPACE_ID,
    });
  });

  it("stays quiet about auto resync when the plan allows it", async () => {
    // breaks when: the disabled log fires regardless of the feature flag.
    mocks.findUniqueEntitlement.mockResolvedValue(
      entitlement({ autoResync: true, planCode: "PRO" }),
    );

    await handlePushEvent(makePayload());

    expect(mocks.appLogger.info).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: DISABLED_MSG }),
    );
    expect(mocks.appLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({ msg: RECEIVED_MSG }),
    );
  });

  it("treats a workspace without an entitlement as not allowed", async () => {
    // breaks when: a missing entitlement starts reading as permission.
    mocks.findUniqueEntitlement.mockResolvedValue(null);

    await handlePushEvent(makePayload());

    expect(mocks.appLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({ msg: DISABLED_MSG, workspaceId: WORKSPACE_ID }),
    );
  });

  it("decides auto resync separately for each workspace sharing the repository", async () => {
    // breaks when: the handler returns after the first workspace (the C11 regression).
    mocks.findManyRepos.mockResolvedValue([
      { workspaceId: WORKSPACE_ID },
      { workspaceId: OTHER_WORKSPACE_ID },
    ]);
    mocks.findUniqueEntitlement.mockImplementation(
      ({ where }: { where: { workspaceId: string } }) =>
        Promise.resolve(
          where.workspaceId === WORKSPACE_ID
            ? entitlement({ autoResync: true, workspaceId: WORKSPACE_ID })
            : entitlement({ autoResync: false, workspaceId: OTHER_WORKSPACE_ID }),
        ),
    );

    await handlePushEvent(makePayload());

    expect(mocks.findUniqueEntitlement).toHaveBeenCalledTimes(2);
    const disabled = mocks.appLogger.info.mock.calls.filter(
      ([payload]) => payload.msg === DISABLED_MSG,
    );
    expect(disabled).toHaveLength(1);
    expect(disabled[0]?.[0]).toMatchObject({ workspaceId: OTHER_WORKSPACE_ID });
  });

  it("reads no entitlement when no workspace mirrors the repository", async () => {
    mocks.findManyRepos.mockResolvedValue([]);

    await handlePushEvent(makePayload());

    expect(mocks.findUniqueEntitlement).not.toHaveBeenCalled();
  });
});
