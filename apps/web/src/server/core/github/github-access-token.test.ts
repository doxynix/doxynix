import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MINUTE = 60 * 1000;

type TransactionClient = {
  $queryRawTyped: ReturnType<typeof vi.fn>;
  account: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
};

const mocks = vi.hoisted(() => {
  process.env.GITHUB_CLIENT_ID = "github-client-id";
  process.env.GITHUB_CLIENT_SECRET = "github-client-secret";

  return {
    appLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    createOAuthUserAuth: vi.fn(),
    prisma: {
      $transaction: vi.fn(),
      account: { findFirst: vi.fn(), updateMany: vi.fn() },
    },
    refreshAuth: vi.fn(),
    transactionState: { client: null as null | TransactionClient },
  };
});

vi.mock("@/server/core/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@octokit/auth-app", () => ({ createOAuthUserAuth: mocks.createOAuthUserAuth }));

import { buildRequestStore, requestContext } from "@/server/utils/request-context";

import { githubTokenService } from "./github-access-token";

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const ACCOUNT_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";
const ROTATED_EXPIRY = "2026-12-01T00:00:00.000Z";

type AccountRow = {
  accessToken: null | string;
  accessTokenExpiresAt: Date | null;
  id: string;
  refreshToken: null | string;
};

function tokenExpiringIn(milliseconds: number, overrides: Partial<AccountRow> = {}): AccountRow {
  return {
    accessToken: "stored-access-token",
    accessTokenExpiresAt: new Date(Date.now() + milliseconds),
    id: ACCOUNT_ID,
    refreshToken: "stored-refresh-token",
    ...overrides,
  };
}

function installTransaction(lockedAccount: AccountRow | null) {
  const client = {
    $queryRawTyped: vi.fn().mockResolvedValue([{ id: ACCOUNT_ID }]),
    account: {
      findUnique: vi.fn().mockResolvedValue(lockedAccount),
      update: vi.fn().mockImplementation(({ data }: { data: Partial<AccountRow> }) => ({
        ...lockedAccount,
        ...data,
      })),
    },
  };

  mocks.transactionState.client = client;
  return client;
}

function makeStore() {
  return buildRequestStore({
    method: "POST",
    path: "/api/trpc",
    req: new Request("http://localhost/api/trpc"),
  });
}

describe("githubTokenService.getValidToken", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.prisma.account.findFirst.mockResolvedValue(tokenExpiringIn(60 * MINUTE));
    mocks.prisma.account.updateMany.mockResolvedValue({ count: 1 });
    mocks.createOAuthUserAuth.mockReturnValue(mocks.refreshAuth);
    mocks.refreshAuth.mockResolvedValue({
      expiresAt: ROTATED_EXPIRY,
      refreshToken: "rotated-refresh-token",
      token: "fresh-access-token",
    });
    mocks.prisma.$transaction.mockImplementation((run: (client: unknown) => Promise<unknown>) =>
      run(mocks.transactionState.client),
    );
  });

  it("reads the token once per request store", async () => {
    const [first, second] = await requestContext.run(makeStore(), () =>
      Promise.all([
        githubTokenService.getValidToken(USER_ID),
        githubTokenService.getValidToken(USER_ID),
      ]),
    );

    expect(first).toBe("stored-access-token");
    expect(second).toBe("stored-access-token");
    expect(mocks.prisma.account.findFirst).toHaveBeenCalledTimes(1);
  });

  it("reads again outside a request store", async () => {
    await githubTokenService.getValidToken(USER_ID);
    await githubTokenService.getValidToken(USER_ID);

    expect(mocks.prisma.account.findFirst).toHaveBeenCalledTimes(2);
  });

  it("keeps one entry per user inside the same store", async () => {
    await requestContext.run(makeStore(), () =>
      Promise.all([
        githubTokenService.getValidToken(USER_ID),
        githubTokenService.getValidToken("0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5f"),
      ]),
    );

    expect(mocks.prisma.account.findFirst).toHaveBeenCalledTimes(2);
  });
});

describe("githubTokenService.getValidToken stored token", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.createOAuthUserAuth.mockReturnValue(mocks.refreshAuth);
    mocks.prisma.account.updateMany.mockResolvedValue({ count: 1 });
    mocks.prisma.$transaction.mockImplementation((run: (client: unknown) => Promise<unknown>) =>
      run(mocks.transactionState.client),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the stored token scoped to the user without contacting GitHub", async () => {
    mocks.prisma.account.findFirst.mockResolvedValue(tokenExpiringIn(2 * 60 * MINUTE));

    const token = await githubTokenService.getValidToken(USER_ID);

    expect(token).toBe("stored-access-token");
    expect(mocks.prisma.account.findFirst).toHaveBeenCalledWith({
      select: { accessToken: true, accessTokenExpiresAt: true, id: true, refreshToken: true },
      where: { providerId: "github", userId: USER_ID },
    });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
    expect(mocks.createOAuthUserAuth).not.toHaveBeenCalled();
  });

  it("keeps a token that expires just outside the five-minute refresh window", async () => {
    mocks.prisma.account.findFirst.mockResolvedValue(tokenExpiringIn(5 * MINUTE + 1000));

    const token = await githubTokenService.getValidToken(USER_ID);

    expect(token).toBe("stored-access-token");
    expect(mocks.createOAuthUserAuth).not.toHaveBeenCalled();
  });

  it("treats a token expiring exactly five minutes from now as still valid", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-29T12:00:00.000Z") });
    mocks.prisma.account.findFirst.mockResolvedValue(tokenExpiringIn(5 * MINUTE));

    const token = await githubTokenService.getValidToken(USER_ID);

    expect(token).toBe("stored-access-token");
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("returns null when the user has no GitHub account", async () => {
    mocks.prisma.account.findFirst.mockResolvedValue(null);

    const token = await githubTokenService.getValidToken(USER_ID);

    expect(token).toBeNull();
    expect(mocks.createOAuthUserAuth).not.toHaveBeenCalled();
  });

  it.each([
    {
      account: tokenExpiringIn(MINUTE, { accessToken: null }),
      label: "the access token was cleared",
    },
    {
      account: tokenExpiringIn(MINUTE, { refreshToken: null }),
      label: "the refresh token was cleared",
    },
    {
      account: tokenExpiringIn(MINUTE, { accessTokenExpiresAt: null }),
      label: "the expiry was cleared",
    },
  ])("returns null when $label", async ({ account }) => {
    mocks.prisma.account.findFirst.mockResolvedValue(account);

    const token = await githubTokenService.getValidToken(USER_ID);

    expect(token).toBeNull();
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
    expect(mocks.createOAuthUserAuth).not.toHaveBeenCalled();
  });
});

describe("githubTokenService.getValidToken refresh", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.prisma.account.updateMany.mockResolvedValue({ count: 1 });
    mocks.createOAuthUserAuth.mockReturnValue(mocks.refreshAuth);
    mocks.refreshAuth.mockResolvedValue({
      expiresAt: ROTATED_EXPIRY,
      refreshToken: "rotated-refresh-token",
      token: "fresh-access-token",
    });
    mocks.prisma.$transaction.mockImplementation((run: (client: unknown) => Promise<unknown>) =>
      run(mocks.transactionState.client),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("refreshes an expiring token with the OAuth app credentials", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-29T12:00:00.000Z") });
    const expiring = tokenExpiringIn(MINUTE);
    mocks.prisma.account.findFirst.mockResolvedValue(expiring);
    installTransaction(expiring);

    const token = await githubTokenService.getValidToken(USER_ID);

    expect(token).toBe("fresh-access-token");
    expect(mocks.createOAuthUserAuth).toHaveBeenCalledWith({
      clientId: "github-client-id",
      clientSecret: "github-client-secret",
      clientType: "github-app",
      expiresAt: "2026-11-29T12:01:00.000Z",
      refreshToken: "stored-refresh-token",
      token: "stored-access-token",
    });
    expect(mocks.refreshAuth).toHaveBeenCalledWith({ type: "refresh" });
  });

  it("persists the rotated token on the account it locked", async () => {
    const expiring = tokenExpiringIn(MINUTE);
    mocks.prisma.account.findFirst.mockResolvedValue(expiring);
    const client = installTransaction(expiring);

    await githubTokenService.getValidToken(USER_ID);

    expect(client.$queryRawTyped).toHaveBeenCalledTimes(1);
    expect(client.account.findUnique).toHaveBeenCalledWith({
      where: { userId_providerId: { providerId: "github", userId: USER_ID } },
    });
    expect(client.account.update).toHaveBeenCalledWith({
      data: {
        accessToken: "fresh-access-token",
        accessTokenExpiresAt: new Date(ROTATED_EXPIRY),
        refreshToken: "rotated-refresh-token",
      },
      where: { id: ACCOUNT_ID },
    });
  });

  it("takes the account row lock before asking GitHub for a new token", async () => {
    const expiring = tokenExpiringIn(MINUTE);
    mocks.prisma.account.findFirst.mockResolvedValue(expiring);
    const client = installTransaction(expiring);

    await githubTokenService.getValidToken(USER_ID);

    const lockOrder =
      client.$queryRawTyped.mock.invocationCallOrder.at(0) ?? Number.POSITIVE_INFINITY;
    const refreshOrder = mocks.createOAuthUserAuth.mock.invocationCallOrder.at(0) ?? 0;

    expect(lockOrder).toBeLessThan(refreshOrder);
  });

  it("uses the token another request rotated while it waited for the lock", async () => {
    mocks.prisma.account.findFirst.mockResolvedValue(tokenExpiringIn(MINUTE));
    const client = installTransaction(
      tokenExpiringIn(30 * MINUTE, { accessToken: "rotated-by-peer" }),
    );

    const token = await githubTokenService.getValidToken(USER_ID);

    expect(token).toBe("rotated-by-peer");
    expect(mocks.createOAuthUserAuth).not.toHaveBeenCalled();
    expect(client.account.update).not.toHaveBeenCalled();
  });

  it("returns null when the account disappears before the lock is acquired", async () => {
    mocks.prisma.account.findFirst.mockResolvedValue(tokenExpiringIn(MINUTE));
    installTransaction(null);

    const token = await githubTokenService.getValidToken(USER_ID);

    expect(token).toBeNull();
    expect(mocks.createOAuthUserAuth).not.toHaveBeenCalled();
  });

  it("refreshes once for concurrent calls inside one request store", async () => {
    mocks.prisma.account.findFirst.mockResolvedValue(tokenExpiringIn(MINUTE));
    const client = installTransaction(tokenExpiringIn(MINUTE));

    const [first, second] = await requestContext.run(makeStore(), () =>
      Promise.all([
        githubTokenService.getValidToken(USER_ID),
        githubTokenService.getValidToken(USER_ID),
      ]),
    );

    expect([first, second]).toEqual(["fresh-access-token", "fresh-access-token"]);
    expect(mocks.prisma.account.findFirst).toHaveBeenCalledTimes(1);
    expect(mocks.createOAuthUserAuth).toHaveBeenCalledTimes(1);
    expect(client.account.update).toHaveBeenCalledTimes(1);
  });
});

describe("githubTokenService.getValidToken refresh failure", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.prisma.account.findFirst.mockResolvedValue(tokenExpiringIn(MINUTE));
    mocks.prisma.account.updateMany.mockResolvedValue({ count: 1 });
    mocks.createOAuthUserAuth.mockReturnValue(mocks.refreshAuth);
    installTransaction(tokenExpiringIn(MINUTE));
    mocks.prisma.$transaction.mockImplementation((run: (client: unknown) => Promise<unknown>) =>
      run(mocks.transactionState.client),
    );
  });

  it("returns null without clearing the account when GitHub fails with a server error", async () => {
    mocks.refreshAuth.mockRejectedValue(
      Object.assign(new Error("GitHub is unavailable"), { status: 500 }),
    );

    const token = await githubTokenService.getValidToken(USER_ID);

    expect(token).toBeNull();
    expect(mocks.prisma.account.updateMany).not.toHaveBeenCalled();
  });

  it.each([400, 401])("clears the poisoned credentials when GitHub answers %s", async (status) => {
    mocks.refreshAuth.mockRejectedValue(
      Object.assign(new Error("Invalid refresh token"), { status }),
    );

    const token = await githubTokenService.getValidToken(USER_ID);

    expect(token).toBeNull();
    expect(mocks.prisma.account.updateMany).toHaveBeenCalledWith({
      data: { accessToken: null, accessTokenExpiresAt: null, refreshToken: null },
      where: { providerId: "github", userId: USER_ID },
    });
  });

  it("still returns null when clearing the poisoned credentials fails", async () => {
    mocks.refreshAuth.mockRejectedValue(
      Object.assign(new Error("Invalid refresh token"), { status: 401 }),
    );
    mocks.prisma.account.updateMany.mockRejectedValue(new Error("Database is unreachable"));

    const token = await githubTokenService.getValidToken(USER_ID);

    expect(token).toBeNull();
    expect(mocks.prisma.account.updateMany).toHaveBeenCalledTimes(1);
  });

  it("never rejects the caller with the refresh error that carries the token", async () => {
    mocks.refreshAuth.mockRejectedValue(
      Object.assign(new Error("bad credentials for refresh token gho_secret_refresh_token"), {
        status: 401,
      }),
    );

    await expect(githubTokenService.getValidToken(USER_ID)).resolves.toBeNull();
  });
});
