import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getNormalizedHash, getRawHash } from "@/server/utils/hash";

const paginate = vi.hoisted(() => vi.fn());
const getValidToken = vi.hoisted(() => vi.fn());
const getPublicClient = vi.hoisted(() => vi.fn());
const getMyReposApi = vi.hoisted(() => vi.fn());
const getInstallationInfo = vi.hoisted(() => vi.fn());
const publish = vi.hoisted(() => vi.fn());
const logMock = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn() }));

vi.mock("@/shared/config/env.server", async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  GITHUB_APP_ID: "12345",
}));
vi.mock("@/server/core/github/github-access-token", () => ({
  githubTokenService: { getValidToken },
}));
vi.mock("@/server/core/github/github-api", () => ({ getMyRepos: getMyReposApi }));
vi.mock("@/server/core/github/github-client", () => ({
  getInstallationInfo,
  getPublicClient,
}));
vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: () => ({ publish }) },
}));
vi.mock("@/server/core/app-logger", () => ({ appLogger: logMock }));

const { githubAppService } = await import("./github-app.service");

const USER_ID = "aaaaaaaa-1111-7000-8000-000000000001";
const WORKSPACE_ID = "bbbbbbbb-2222-7000-8000-000000000002";
const OTHER_WORKSPACE_ID = "cccccccc-3333-7000-8000-000000000003";
const STATE = "raw-state";
const IDENTIFIER = `github_install_${WORKSPACE_ID}_${USER_ID}`;
const INSTALL_URL = "https://github.com/apps/doxynix/installations/new";
const LIST_FN = "listInstallationsForAuthenticatedUser";

const INSTALLATION = {
  account: { avatar_url: "https://a", id: 99, login: "acme", node_id: "n" },
  app_id: 12_345,
  html_url: "https://github.com/apps/x",
  id: 4242,
  repository_selection: "selected",
};

const INSTALLATION_INFO = {
  account: { avatar_url: "https://a", login: "acme" },
  app_id: 12_345,
  html_url: "https://github.com/apps/x",
  repository_selection: "selected",
  target_id: 99,
  target_type: "Organization",
};

function setupClients() {
  getPublicClient.mockReturnValue({
    paginate,
    rest: { apps: { listInstallationsForAuthenticatedUser: LIST_FN } },
  });
}

function saveSetup(existing: null | { workspaceId: string } = null) {
  const verification = {
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    findFirst: vi.fn().mockResolvedValue({ identifier: IDENTIFIER }),
  };
  const member = { findUnique: vi.fn().mockResolvedValue({ role: "OWNER" }) };
  const installation = {
    create: vi.fn().mockResolvedValue({}),
    findUnique: vi.fn().mockResolvedValue(existing),
    update: vi.fn().mockResolvedValue({}),
  };
  const tx = { githubInstallation: installation, verification };
  const prisma = {
    $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    githubInstallation: installation,
    verification,
    workspaceMember: member,
  };

  return { installation, member, prisma, verification };
}

function syncSetup(existing: { id: bigint; workspaceId: string }[] = []) {
  const create = vi.fn().mockResolvedValue({});
  const findMany = vi.fn().mockResolvedValue(existing);
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const db = { githubInstallation: { create, findMany, updateMany } };

  return { create, db, findMany, updateMany };
}

beforeEach(() => {
  vi.clearAllMocks();
  setupClients();
  getValidToken.mockResolvedValue("tok");
  paginate.mockResolvedValue([INSTALLATION]);
  getMyReposApi.mockResolvedValue([]);
  getInstallationInfo.mockResolvedValue(INSTALLATION_INFO);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("githubAppService.getInstallUrl", () => {
  it("stores a hashed normalized identifier and returns the state in the install URL", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
    const create = vi.fn().mockResolvedValue({});
    const prisma = {
      $transaction: vi.fn().mockResolvedValue([]),
      verification: { create, deleteMany },
    };

    const url = await githubAppService.getInstallUrl(prisma as never, USER_ID, WORKSPACE_ID);

    const state = create.mock.calls[0]?.[0].data.value as string;
    expect(state).toMatch(/^[\w-]{43}$/);
    expect(url).toBe(`${INSTALL_URL}?state=${state}`);
    expect(create.mock.calls[0]?.[0].data).toStrictEqual({
      expiresAt: new Date("2026-03-01T12:10:00Z"),
      identifier: IDENTIFIER,
      value: state,
    });
    expect(deleteMany).toHaveBeenCalledWith({
      where: { identifierHash: getNormalizedHash(IDENTIFIER) },
    });
  });

  it("clears the previous link for the same workspace before creating the new one", async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const create = vi.fn().mockResolvedValue({});
    const transaction = vi.fn().mockResolvedValue([]);
    const prisma = { $transaction: transaction, verification: { create, deleteMany } };

    await githubAppService.getInstallUrl(prisma as never, USER_ID, WORKSPACE_ID);

    expect(transaction).toHaveBeenCalledWith([
      deleteMany.mock.results[0]?.value,
      create.mock.results[0]?.value,
    ]);
  });
});

describe("githubAppService.getMyRepos", () => {
  function repoDb(rows: unknown[] = []) {
    const findMany = vi.fn().mockResolvedValue(rows);
    return { db: { githubInstallation: { findMany, updateMany: vi.fn() } }, findMany };
  }

  it("reports a missing connection when neither a token nor an installation exists", async () => {
    getValidToken.mockResolvedValue(null);
    const { db, findMany } = repoDb();

    const result = await githubAppService.getMyRepos(
      db as never,
      { githubInstallation: { findMany: vi.fn() } } as never,
      USER_ID,
      WORKSPACE_ID,
    );

    expect(result).toStrictEqual({
      installationId: null,
      isConnected: false,
      items: [],
      manageUrl: null,
      oauthStatus: "missing",
    });
    expect(findMany).toHaveBeenCalledWith({
      orderBy: { createdAt: "asc" },
      where: { isSuspended: false, workspaceId: WORKSPACE_ID },
    });
  });

  it("lists the installations and marks the oauth token as invalid when it is gone", async () => {
    getValidToken.mockResolvedValue(null);
    const { db } = repoDb([
      {
        ...INSTALLATION,
        accountAvatar: "https://a",
        accountLogin: "acme",
        htmlUrl: INSTALLATION.html_url,
      },
    ]);

    const result = await githubAppService.getMyRepos(
      db as never,
      { githubInstallation: { findMany: vi.fn() } } as never,
      USER_ID,
      WORKSPACE_ID,
    );

    expect(result).toStrictEqual({
      installations: [
        { avatar: "https://a", id: 4242, login: "acme", manageUrl: INSTALLATION.html_url },
      ],
      isConnected: true,
      items: [],
      oauthStatus: "invalid",
    });
    expect(getMyReposApi).not.toHaveBeenCalled();
  });

  it("returns the repositories when the token and installations are valid", async () => {
    const repos = [{ id: "repo-1" }];
    getMyReposApi.mockResolvedValue(repos);
    const { db } = repoDb([{ ...INSTALLATION, accountAvatar: null, accountLogin: "acme" }]);

    const result = await githubAppService.getMyRepos(
      db as never,
      { githubInstallation: { findMany: vi.fn(), updateMany: vi.fn() } } as never,
      USER_ID,
      WORKSPACE_ID,
    );

    expect(result).toMatchObject({ isConnected: true, items: repos, oauthStatus: "valid" });
    expect(getMyReposApi).toHaveBeenCalledWith(expect.anything(), USER_ID, WORKSPACE_ID);
  });

  it("connects the workspace with zero installations when the oauth token is valid", async () => {
    const { db } = repoDb();

    const result = await githubAppService.getMyRepos(
      db as never,
      { githubInstallation: { findMany: vi.fn(), updateMany: vi.fn() } } as never,
      USER_ID,
      WORKSPACE_ID,
    );

    expect(result).toStrictEqual({
      installations: [],
      isConnected: true,
      items: [],
      oauthStatus: "valid",
    });
  });

  it("still answers with the installations when the repository fetch fails", async () => {
    getMyReposApi.mockRejectedValue(new Error("github down"));
    const { db } = repoDb([{ ...INSTALLATION, accountAvatar: null, accountLogin: "acme" }]);

    const result = await githubAppService.getMyRepos(
      db as never,
      { githubInstallation: { findMany: vi.fn(), updateMany: vi.fn() } } as never,
      USER_ID,
      WORKSPACE_ID,
    );

    expect(result).toMatchObject({ isConnected: true, items: [], oauthStatus: "valid" });
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Dashboard fetch failed", userId: USER_ID }),
    );
  });
});

describe("githubAppService.saveInstallation", () => {
  it("rejects an invalid or expired state before touching the token", async () => {
    const { prisma, verification } = saveSetup();
    verification.findFirst.mockResolvedValue(null);

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Invalid, expired, or already used security state. Please try installing again.",
    });

    expect(logMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "CSRF/Replay attack or expired state", userId: USER_ID }),
    );
    expect(getValidToken).not.toHaveBeenCalled();
    expect(verification.findFirst).toHaveBeenCalledWith({
      select: { identifier: true },
      where: { expiresAt: { gt: expect.any(Date) }, valueHash: getRawHash(STATE) },
    });
  });

  it("rejects a state whose identifier does not name a workspace and user", async () => {
    const { prisma, verification } = saveSetup();
    verification.findFirst.mockResolvedValue({ identifier: "not-a-state" });

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(getValidToken).not.toHaveBeenCalled();
  });

  it("rejects a valid state that belongs to another user", async () => {
    const { prisma } = saveSetup();

    await expect(
      githubAppService.saveInstallation(
        prisma as never,
        "dddddddd-4444-7000-8000-000000000004",
        "4242",
        STATE,
      ),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Invalid, expired, or already used security state. Please try installing again.",
    });
    expect(getValidToken).not.toHaveBeenCalled();
  });

  it("anchors the identifier so leading or trailing junk cannot pass as a state", async () => {
    for (const identifier of [`xx${IDENTIFIER}`, `${IDENTIFIER}-zz`]) {
      const { prisma, verification } = saveSetup();
      verification.findFirst.mockResolvedValue({ identifier });

      await expect(
        githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Invalid, expired, or already used security state. Please try installing again.",
      });
    }
  });

  it("rejects a user who has left the workspace", async () => {
    const { member, prisma } = saveSetup();
    member.findUnique.mockResolvedValue(null);

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({ code: "FORBIDDEN", message: "Owner rights required" });
  });

  it("requires the caller to be the workspace owner", async () => {
    const { member, prisma } = saveSetup();
    member.findUnique.mockResolvedValue({ role: "MEMBER" });

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({ code: "FORBIDDEN", message: "Owner rights required" });
    expect(member.findUnique).toHaveBeenCalledWith({
      select: { role: true },
      where: { workspaceId_userId: { userId: USER_ID, workspaceId: WORKSPACE_ID } },
    });
    expect(getValidToken).not.toHaveBeenCalled();
  });

  it("requires a linked GitHub account", async () => {
    getValidToken.mockResolvedValue(null);
    const { prisma } = saveSetup();

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "You must link your GitHub account before installing the app.",
    });
  });

  it("maps an expired GitHub authorization to a relink instruction", async () => {
    paginate.mockRejectedValue(Object.assign(new Error("Bad credentials"), { status: 401 }));
    const { prisma } = saveSetup();

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "GitHub authorization expired. Please relink your GitHub account.",
    });
    expect(getInstallationInfo).not.toHaveBeenCalled();
  });

  it("treats a 403 from GitHub the same way as an expired token", async () => {
    paginate.mockRejectedValue(Object.assign(new Error("Forbidden"), { status: 403 }));
    const { prisma } = saveSetup();

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "GitHub authorization expired. Please relink your GitHub account.",
    });
  });

  it("does not mistake a GitHub server error for an expired token", async () => {
    paginate.mockRejectedValue(Object.assign(new Error("Server error"), { status: 500 }));
    const { prisma } = saveSetup();

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "Failed to verify installation ownership via GitHub.",
    });
  });

  it("maps any other GitHub failure to an internal verification error", async () => {
    paginate.mockRejectedValue(new Error("socket hang up"));
    const { prisma } = saveSetup();

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "Failed to verify installation ownership via GitHub.",
    });
  });

  it("refuses to claim an installation the caller does not own", async () => {
    paginate.mockResolvedValue([{ ...INSTALLATION, id: 999 }]);
    const { prisma } = saveSetup();

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "You do not have permission to claim this GitHub installation.",
    });

    expect(paginate).toHaveBeenCalledWith(LIST_FN, { per_page: 100 });
    expect(logMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "IDOR attempt: User tried to claim unowned installation" }),
    );
    expect(getInstallationInfo).not.toHaveBeenCalled();
  });

  it("accepts the target when GitHub lists it alongside other installations", async () => {
    paginate.mockResolvedValue([{ ...INSTALLATION, id: 111 }, INSTALLATION]);
    const { installation, prisma } = saveSetup();

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).resolves.toStrictEqual({ success: true });
    expect(installation.create).toHaveBeenCalled();
  });

  it("claims a new installation with every GitHub field mapped", async () => {
    const { installation, prisma } = saveSetup();

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).resolves.toStrictEqual({ success: true });

    expect(installation.create).toHaveBeenCalledWith({
      data: {
        accountAvatar: "https://a",
        accountLogin: "acme",
        appId: 12_345,
        htmlUrl: "https://github.com/apps/x",
        id: 4242n,
        repositorySelection: "SELECTED",
        targetId: 99n,
        targetType: "ORGANIZATION",
        userId: USER_ID,
        workspaceId: WORKSPACE_ID,
      },
    });
    expect(installation.update).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith("repo-updated", {});
  });

  it("refreshes an installation that this workspace already owns", async () => {
    const { installation, prisma } = saveSetup({ workspaceId: WORKSPACE_ID });

    await githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE);

    expect(installation.findUnique).toHaveBeenCalledWith({
      select: { workspaceId: true },
      where: { id: 4242n },
    });
    expect(installation.create).not.toHaveBeenCalled();
    expect(installation.update).toHaveBeenCalledWith({
      data: {
        accountAvatar: "https://a",
        accountLogin: "acme",
        htmlUrl: "https://github.com/apps/x",
        isSuspended: false,
        repositorySelection: "SELECTED",
        userId: USER_ID,
      },
      where: { id: 4242n },
    });
  });

  it("refuses an installation already linked to another workspace", async () => {
    const { installation, prisma } = saveSetup({ workspaceId: OTHER_WORKSPACE_ID });

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "This installation is already linked to another workspace.",
    });
    expect(installation.update).not.toHaveBeenCalled();
  });

  it("rejects a replay whose state was consumed inside the transaction", async () => {
    const { installation, prisma, verification } = saveSetup();
    verification.deleteMany.mockResolvedValue({ count: 0 });

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Security state already used or expired.",
    });
    expect(installation.create).not.toHaveBeenCalled();
  });

  it("wraps an unexpected transaction failure instead of leaking it", async () => {
    const { prisma } = saveSetup();
    prisma.$transaction.mockRejectedValue(new Error("connection reset"));

    await expect(
      githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "Failed to securely claim installation.",
    });
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Failed to securely claim installation" }),
    );
  });

  it("falls back to Unknown/User when GitHub omits the account and target type", async () => {
    getInstallationInfo.mockResolvedValue({
      account: null,
      app_id: 12_345,
      html_url: "https://github.com/apps/x",
      repository_selection: "all",
      target_id: 99,
    });
    const { installation, prisma } = saveSetup();

    await githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE);

    expect(installation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        accountAvatar: null,
        accountLogin: "Unknown",
        repositorySelection: "ALL",
        targetType: "USER",
      }),
    });
  });

  it("consumes the state by normalized identifier and raw value hash", async () => {
    const { prisma, verification } = saveSetup();

    await githubAppService.saveInstallation(prisma as never, USER_ID, "4242", STATE);

    expect(verification.deleteMany).toHaveBeenCalledWith({
      where: {
        identifierHash: getNormalizedHash(IDENTIFIER),
        valueHash: getRawHash(STATE),
      },
    });
  });
});

describe("githubAppService.syncInstallations", () => {
  it("does nothing when the caller has no GitHub token", async () => {
    const { db, findMany } = syncSetup();

    await githubAppService.syncInstallations(db as never, USER_ID, WORKSPACE_ID, null);

    expect(getPublicClient).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it("reuses a token resolved by the caller instead of resolving it again", async () => {
    const { db } = syncSetup([]);

    await githubAppService.syncInstallations(db as never, USER_ID, WORKSPACE_ID, "tok");

    expect(getValidToken).not.toHaveBeenCalled();
    expect(getPublicClient).toHaveBeenCalledWith("tok");
  });

  it("ignores installations that belong to another GitHub App", async () => {
    paginate.mockResolvedValue([{ ...INSTALLATION, app_id: 999 }]);
    const { db, findMany } = syncSetup();

    await githubAppService.syncInstallations(db as never, USER_ID, WORKSPACE_ID);

    expect(findMany).not.toHaveBeenCalled();
  });

  it("scopes the update to an unclaimed row or one already owned by this workspace", async () => {
    const { db, updateMany } = syncSetup([{ id: 4242n, workspaceId: WORKSPACE_ID }]);

    await githubAppService.syncInstallations(db as never, USER_ID, WORKSPACE_ID);

    expect(updateMany).toHaveBeenCalledWith({
      data: {
        accountAvatar: "https://a",
        accountLogin: "acme",
        htmlUrl: INSTALLATION.html_url,
        isSuspended: false,
        repositorySelection: "SELECTED",
      },
      where: { id: 4242n, workspaceId: WORKSPACE_ID },
    });
    expect(paginate).toHaveBeenCalledWith(LIST_FN, { per_page: 100 });
  });

  it("does not touch an installation owned by another workspace", async () => {
    const { create, db, updateMany } = syncSetup([{ id: 4242n, workspaceId: OTHER_WORKSPACE_ID }]);

    await githubAppService.syncInstallations(db as never, USER_ID, WORKSPACE_ID);

    expect(updateMany).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(logMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "Skipped GitHub installation sync: already linked to another workspace",
        ownerWorkspaceId: OTHER_WORKSPACE_ID,
      }),
    );
  });

  it("does not claim an installation that no workspace owns", async () => {
    const { create, db } = syncSetup([]);

    await githubAppService.syncInstallations(db as never, USER_ID, WORKSPACE_ID);

    expect(create).not.toHaveBeenCalled();
    expect(logMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "Skipped GitHub installation sync: installation is not claimed by a workspace",
      }),
    );
  });

  it("reads the existing installations once, not once per installation", async () => {
    const second = { ...INSTALLATION, id: 5252 };
    paginate.mockResolvedValue([INSTALLATION, second]);
    const { db, findMany } = syncSetup([
      { id: 4242n, workspaceId: WORKSPACE_ID },
      { id: 5252n, workspaceId: WORKSPACE_ID },
    ]);

    await githubAppService.syncInstallations(db as never, USER_ID, WORKSPACE_ID);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith({
      select: { id: true, workspaceId: true },
      where: { id: { in: [4242n, 5252n] } },
    });
  });

  it("falls back to Unknown/User when GitHub omits the account during sync", async () => {
    paginate.mockResolvedValue([
      {
        ...INSTALLATION,
        account: null,
        repository_selection: "all",
      },
    ]);
    const { db, updateMany } = syncSetup([{ id: 4242n, workspaceId: WORKSPACE_ID }]);

    await githubAppService.syncInstallations(db as never, USER_ID, WORKSPACE_ID);

    expect(updateMany).toHaveBeenCalledWith({
      data: expect.objectContaining({ accountAvatar: null, accountLogin: "Unknown" }),
      where: { id: 4242n, workspaceId: WORKSPACE_ID },
    });
  });

  it("logs and resolves when the sync write fails", async () => {
    const { db, updateMany } = syncSetup([{ id: 4242n, workspaceId: WORKSPACE_ID }]);
    updateMany.mockRejectedValue(new Error("db down"));

    await expect(
      githubAppService.syncInstallations(db as never, USER_ID, WORKSPACE_ID),
    ).resolves.toBeUndefined();
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        error: "db down",
        msg: "Failed to automatically sync/claim GitHub installations",
        userId: USER_ID,
      }),
    );
  });

  it("stringifies a non-Error sync failure so the log still carries a reason", async () => {
    const { db, updateMany } = syncSetup([{ id: 4242n, workspaceId: WORKSPACE_ID }]);
    updateMany.mockRejectedValue("boom");

    await githubAppService.syncInstallations(db as never, USER_ID, WORKSPACE_ID);

    expect(logMock.error).toHaveBeenCalledWith(expect.objectContaining({ error: "boom" }));
  });
});
