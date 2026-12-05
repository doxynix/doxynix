import type * as TimersPromises from "node:timers/promises";

import { Prisma } from "@prisma/client";
import type { TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { REALTIME_CONFIG } from "@/shared/config/realtime";

import type * as DbModule from "@/server/core/db";
import type { DbClient } from "@/server/core/db";
import { assertCanDisconnectAccount, userService } from "@/server/modules/users/user.service";

const LAST_AUTH_METHOD_MESSAGE =
  "You cannot disconnect your only authentication method. Add another one first.";

const BASE_MS = 20;
const JITTER_MS = 10;
const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

const { sleepCalls } = vi.hoisted(() => ({ sleepCalls: [] as number[] }));

const { delMock, logMock, publishMock, userChannelMock } = vi.hoisted(() => ({
  delMock: vi.fn(),
  logMock: { error: vi.fn() },
  publishMock: vi.fn(),
  userChannelMock: vi.fn(),
}));

const { authMock, prismaMock, revokeUserSessionsMock, redisMock } = vi.hoisted(() => ({
  authMock: {
    deleteSession: vi.fn(),
    listSessions: vi.fn(),
    revokeSession: vi.fn(),
  },
  prismaMock: {
    session: {
      deleteMany: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
  },
  redisMock: { deleteMany: vi.fn() },
  revokeUserSessionsMock: vi.fn(),
}));

const {
  assertNotSubscriptionOwnerMock,
  listMemberWorkspaceIdsMock,
  syncSeatsAfterUserDeletionMock,
} = vi.hoisted(() => ({
  assertNotSubscriptionOwnerMock: vi.fn(),
  listMemberWorkspaceIdsMock: vi.fn(),
  syncSeatsAfterUserDeletionMock: vi.fn(),
}));

vi.mock("@/server/utils/access-revocation", () => ({
  revokeUserSessions: revokeUserSessionsMock,
}));

vi.mock("@vercel/blob", () => ({ del: delMock }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: logMock }));
vi.mock("@/server/core/realtime", () => ({
  realtimeService: {
    user: userChannelMock.mockImplementation(() => ({ publish: publishMock })),
  },
}));

vi.mock("./owned-subscription", () => ({
  assertNotSubscriptionOwner: assertNotSubscriptionOwnerMock,
  listMemberWorkspaceIds: listMemberWorkspaceIdsMock,
  syncSeatsAfterUserDeletion: syncSeatsAfterUserDeletionMock,
}));

vi.mock("@/server/core/auth", () => ({
  auth: {
    $context: Promise.resolve({ internalAdapter: { deleteSession: authMock.deleteSession } }),
    api: authMock,
  },
}));

vi.mock("@/server/core/redis", () => ({
  redisService: { authStorage: { deleteMany: redisMock.deleteMany } },
}));

vi.mock("@/server/core/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();

  return { ...actual, prisma: prismaMock };
});

vi.mock("node:timers/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof TimersPromises>();

  return {
    ...actual,
    setTimeout: (ms: number) => {
      sleepCalls.push(ms);
      return actual.setTimeout(0);
    },
  };
});

function writeConflict() {
  return new Prisma.PrismaClientKnownRequestError(
    "Transaction failed due to a write conflict or a deadlock",
    { clientVersion: Prisma.prismaVersion.client, code: "P2034" },
  );
}

function conflictThenSucceed(conflicts: number) {
  let remaining = conflicts;
  const transactionOptions: unknown[] = [];

  const db = {
    $transaction(_body: never, options: never) {
      transactionOptions.push(options);

      if (remaining > 0) {
        remaining -= 1;
        return Promise.reject(writeConflict());
      }

      return Promise.resolve();
    },
  } as unknown as DbClient;

  return { db, transactionOptions };
}

function recordedPair(): [number, number] {
  expect(sleepCalls).toHaveLength(2);

  const [first, second] = sleepCalls;
  if (first == null || second == null) {
    throw new Error("expected two recorded retry delays");
  }

  return [first, second];
}

function recordedDelay(): number {
  expect(sleepCalls).toHaveLength(1);

  const [first] = sleepCalls;
  if (first == null) {
    throw new Error("expected one recorded retry delay");
  }

  return first;
}

function captureError(run: () => void): TRPCError {
  try {
    run();
  } catch (error) {
    return error as TRPCError;
  }

  throw new Error("expected assertCanDisconnectAccount to throw");
}

describe("assertCanDisconnectAccount", () => {
  it("rejects disconnecting the only linked account when the email is not verified", () => {
    const error = captureError(() =>
      assertCanDisconnectAccount({ accountCount: 1, hasEmailAuth: false }),
    );

    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toBe(LAST_AUTH_METHOD_MESSAGE);
  });

  it("rejects when the user has no linked accounts and no verified email", () => {
    expect(() => assertCanDisconnectAccount({ accountCount: 0, hasEmailAuth: false })).toThrow(
      LAST_AUTH_METHOD_MESSAGE,
    );
  });

  it("allows disconnecting the only linked account when the email is verified", () => {
    expect(() => assertCanDisconnectAccount({ accountCount: 1, hasEmailAuth: true })).not.toThrow();
  });

  it("allows disconnecting when another linked account remains", () => {
    expect(() =>
      assertCanDisconnectAccount({ accountCount: 2, hasEmailAuth: false }),
    ).not.toThrow();
  });
});

describe("disconnectAccount: P2034 backoff", () => {
  beforeEach(() => {
    sleepCalls.length = 0;
    logMock.error.mockReset();
  });

  // breaks when: the jitter stops being added on top of the exponential base.
  it("adds the jitter on top of the exponential base", async () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);

    try {
      const { db } = conflictThenSucceed(1);

      await userService.disconnectAccount(db, USER_ID, "github");

      expect(recordedDelay()).toBe(25);
    } finally {
      random.mockRestore();
    }
  });

  it("gives up after three write conflicts and reports the retry advice", async () => {
    const { db, transactionOptions } = conflictThenSucceed(99);

    await expect(userService.disconnectAccount(db, USER_ID, "github")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "This account was modified by another request. Please try again.",
    });

    expect(transactionOptions).toHaveLength(3);
    expect(sleepCalls).toHaveLength(2);
  });

  // breaks when: a non-conflict error is retried as if it were a deadlock.
  it("rethrows a non-conflict Prisma error without retrying", async () => {
    const duplicate = new Prisma.PrismaClientKnownRequestError("duplicate", {
      clientVersion: Prisma.prismaVersion.client,
      code: "P2002",
    });
    const calls: unknown[] = [];
    const db = {
      $transaction() {
        calls.push(duplicate);
        return Promise.reject(duplicate);
      },
    } as unknown as DbClient;

    await expect(userService.disconnectAccount(db, USER_ID, "github")).rejects.toMatchObject({
      code: "CONFLICT",
    });

    expect(calls).toHaveLength(1);
    expect(sleepCalls).toHaveLength(0);
  });

  it("rethrows a non-Prisma failure as an internal error without retrying", async () => {
    const failure = new Error("boom");
    const calls: unknown[] = [];
    const db = {
      $transaction() {
        calls.push(failure);
        return Promise.reject(failure);
      },
    } as unknown as DbClient;

    await expect(userService.disconnectAccount(db, USER_ID, "github")).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });

    expect(calls).toHaveLength(1);
    expect(sleepCalls).toHaveLength(0);
  });

  it("rejects a client that cannot open a serializable transaction", async () => {
    await expect(
      userService.disconnectAccount({} as DbClient, USER_ID, "github"),
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });

  it("grows the delay on each successive retry instead of sleeping a constant", async () => {
    const { db, transactionOptions } = conflictThenSucceed(2);

    await expect(userService.disconnectAccount(db, USER_ID, "github")).resolves.toEqual({
      success: true,
    });

    const [firstDelay, secondDelay] = recordedPair();
    expect(firstDelay).toBeGreaterThanOrEqual(BASE_MS);
    expect(firstDelay).toBeLessThan(BASE_MS + JITTER_MS);
    expect(secondDelay).toBeGreaterThanOrEqual(BASE_MS * 2);
    expect(secondDelay).toBeLessThan(BASE_MS * 2 + JITTER_MS);

    expect(secondDelay).toBeGreaterThan(firstDelay);

    expect(transactionOptions).toEqual([
      { isolationLevel: "Serializable" },
      { isolationLevel: "Serializable" },
      { isolationLevel: "Serializable" },
    ]);
  });

  it("jitters the delay so concurrent double-clicks do not retry in lockstep", async () => {
    const firstDelays: number[] = [];

    for (let run = 0; run < 24; run++) {
      sleepCalls.length = 0;
      const { db } = conflictThenSucceed(1);

      await userService.disconnectAccount(db, USER_ID, "github");

      const delay = recordedDelay();
      firstDelays.push(delay);
    }

    expect(new Set(firstDelays).size).toBeGreaterThan(1);
  });
});

describe("disconnectAccount: independent reads", () => {
  it("issues the three validation reads concurrently and deletes last", async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    async function gated(name: string, value: unknown) {
      order.push(name);
      if (order.length === 3) {
        release();
      }
      await gate;
      return value;
    }

    const removeAccount = vi.fn().mockImplementation(() => order.push("delete"));
    const tx = {
      account: {
        count: () => gated("count", 2),
        delete: removeAccount,
        findUnique: () => gated("findUnique", { id: "account-1" }),
      },
      user: {
        findUnique: () => gated("user", { email: "ivan@doxynix.dev", emailVerified: true }),
      },
    };
    const db = {
      $transaction: (body: (client: typeof tx) => Promise<void>) => body(tx),
    } as unknown as DbClient;

    await expect(userService.disconnectAccount(db, USER_ID, "github")).resolves.toEqual({
      success: true,
    });

    // The gate only opens once all three reads are in flight, so a sequential body would hang.
    expect(order.slice(0, 3).sort()).toEqual(["count", "findUnique", "user"]);
    expect(order.at(-1)).toBe("delete");
  });
});

describe("disconnectAccount: validation and delete scope", () => {
  function validationTx(input: { account?: unknown; accountCount?: number; user?: unknown }) {
    const findAccount = vi.fn().mockResolvedValue(input.account ?? null);
    const countAccounts = vi.fn().mockResolvedValue(input.accountCount ?? 0);
    const findUser = vi.fn().mockResolvedValue(input.user ?? null);
    const removeAccount = vi.fn().mockResolvedValue({});
    const tx = {
      account: { count: countAccounts, delete: removeAccount, findUnique: findAccount },
      user: { findUnique: findUser },
    };
    const db = {
      $transaction: (body: (client: typeof tx) => Promise<void>) => body(tx),
    } as unknown as DbClient;

    return { countAccounts, db, findAccount, findUser, removeAccount };
  }

  it("reads and deletes the account under the same compound key", async () => {
    const { countAccounts, db, findAccount, findUser, removeAccount } = validationTx({
      account: { id: "account-1" },
      accountCount: 2,
      user: { email: "ivan@doxynix.dev", emailVerified: true },
    });

    await expect(userService.disconnectAccount(db, USER_ID, "github")).resolves.toEqual({
      success: true,
    });

    const compoundKey = { userId_providerId: { providerId: "github", userId: USER_ID } };

    expect(findAccount).toHaveBeenCalledWith({ where: compoundKey });
    expect(countAccounts).toHaveBeenCalledWith({ where: { userId: USER_ID } });
    expect(findUser).toHaveBeenCalledWith({
      select: { email: true, emailVerified: true },
      where: { id: USER_ID },
    });
    expect(removeAccount).toHaveBeenCalledWith({ where: compoundKey });
  });

  // breaks when: a missing account is deleted anyway or reported as success.
  it("rejects a provider that is not linked", async () => {
    const { db, removeAccount } = validationTx({ account: null, accountCount: 2 });

    await expect(userService.disconnectAccount(db, USER_ID, "github")).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Account not found or already disconnected.",
    });

    expect(removeAccount).not.toHaveBeenCalled();
  });

  it("allows removing the only account when its email is verified", async () => {
    const { db, removeAccount } = validationTx({
      account: { id: "account-1" },
      accountCount: 1,
      user: { email: "ivan@doxynix.dev", emailVerified: true },
    });

    await expect(userService.disconnectAccount(db, USER_ID, "github")).resolves.toEqual({
      success: true,
    });

    expect(removeAccount).toHaveBeenCalledTimes(1);
  });

  it("refuses to remove the only account when the email is not verified", async () => {
    const { db, removeAccount } = validationTx({
      account: { id: "account-1" },
      accountCount: 1,
      user: { email: "ivan@doxynix.dev", emailVerified: false },
    });

    await expect(userService.disconnectAccount(db, USER_ID, "github")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: LAST_AUTH_METHOD_MESSAGE,
    });

    expect(removeAccount).not.toHaveBeenCalled();
  });

  it("allows removing the account when the user row is gone but another provider remains", async () => {
    const { db, removeAccount } = validationTx({
      account: { id: "account-1" },
      accountCount: 2,
      user: null,
    });

    await expect(userService.disconnectAccount(db, USER_ID, "github")).resolves.toEqual({
      success: true,
    });

    expect(removeAccount).toHaveBeenCalledTimes(1);
  });

  it("refuses to remove the last account when the user row is gone", async () => {
    const { db, removeAccount } = validationTx({
      account: { id: "account-1" },
      accountCount: 1,
      user: null,
    });

    await expect(userService.disconnectAccount(db, USER_ID, "github")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: LAST_AUTH_METHOD_MESSAGE,
    });

    expect(removeAccount).not.toHaveBeenCalled();
  });
});

describe("deleteAccount", () => {
  const calls: string[] = [];

  beforeEach(() => {
    calls.length = 0;
    assertNotSubscriptionOwnerMock.mockReset().mockResolvedValue(undefined);
    delMock.mockReset().mockResolvedValue(undefined);
    listMemberWorkspaceIdsMock.mockReset().mockResolvedValue([]);
    logMock.error.mockReset();
    prismaMock.user.findUnique.mockReset().mockResolvedValue({ imageKey: null });
    revokeUserSessionsMock.mockReset().mockImplementation(() => calls.push("revoke"));
    syncSeatsAfterUserDeletionMock.mockReset().mockResolvedValue(undefined);
  });

  it("revokes Redis-backed sessions before deleting the user row", async () => {
    const deleteUser = vi.fn().mockImplementation(() => calls.push("delete"));
    const db = { user: { delete: deleteUser } } as unknown as DbClient;

    await expect(userService.deleteAccount(db, USER_ID)).resolves.toEqual({ success: true });

    expect(assertNotSubscriptionOwnerMock).toHaveBeenCalledWith(USER_ID);
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
      select: { imageKey: true },
      where: { id: USER_ID },
    });
    expect(revokeUserSessionsMock).toHaveBeenCalledWith(db, USER_ID);
    expect(deleteUser).toHaveBeenCalledWith({ where: { id: USER_ID } });
    expect(calls).toEqual(["revoke", "delete"]);
    expect(syncSeatsAfterUserDeletionMock).toHaveBeenCalledWith([], USER_ID);
    expect(delMock).not.toHaveBeenCalled();
  });

  it("removes the avatar blob after the row is gone", async () => {
    listMemberWorkspaceIdsMock.mockResolvedValue(["workspace-1"]);
    prismaMock.user.findUnique.mockResolvedValue({ imageKey: "avatars/u.png" });
    const db = { user: { delete: vi.fn().mockResolvedValue({}) } } as unknown as DbClient;

    await expect(userService.deleteAccount(db, USER_ID)).resolves.toEqual({ success: true });

    expect(delMock).toHaveBeenCalledWith("avatars/u.png");
    expect(syncSeatsAfterUserDeletionMock).toHaveBeenCalledWith(["workspace-1"], USER_ID);
  });

  // breaks when: a blob outage turns a completed account deletion into a failed request.
  it("keeps the deletion successful when the avatar cannot be removed", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ imageKey: "avatars/u.png" });
    delMock.mockRejectedValue(new Error("blob down"));
    const db = { user: { delete: vi.fn().mockResolvedValue({}) } } as unknown as DbClient;

    await expect(userService.deleteAccount(db, USER_ID)).resolves.toEqual({ success: true });

    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        error: "blob down",
        imageKey: "avatars/u.png",
        userId: USER_ID,
      }),
    );
  });

  it("rejects an unknown user before touching sessions or seats", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const db = { user: { delete: vi.fn() } } as unknown as DbClient;

    await expect(userService.deleteAccount(db, USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "User not found",
    });

    expect(db.user.delete).not.toHaveBeenCalled();
    expect(revokeUserSessionsMock).not.toHaveBeenCalled();
    expect(syncSeatsAfterUserDeletionMock).not.toHaveBeenCalled();
  });
});

describe("revokeSession", () => {
  const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

  const OWN_SESSION = {
    id: "018f0000-0000-7000-8000-0000000000a1",
    token: "own-token-value",
  };
  const OTHER_SESSION = {
    id: "018f0000-0000-7000-8000-0000000000a2",
    token: "other-token-value",
  };
  beforeEach(() => {
    authMock.deleteSession.mockReset();
    prismaMock.session.findFirst.mockReset();
  });

  it("deletes the matching session so it leaves the sessions list", async () => {
    prismaMock.session.findFirst.mockResolvedValue(OTHER_SESSION);

    await expect(userService.revokeSession(USER_ID, OTHER_SESSION.id)).resolves.toEqual({
      success: true,
    });

    expect(prismaMock.session.findFirst).toHaveBeenCalledWith({
      select: { token: true },
      where: { id: OTHER_SESSION.id, userId: USER_ID },
    });
    expect(authMock.deleteSession).toHaveBeenCalledWith(OTHER_SESSION.token);
  });

  it("scopes the lookup to the caller, so another user's session is never revoked", async () => {
    prismaMock.session.findFirst.mockResolvedValue(null);

    await expect(userService.revokeSession(USER_ID, OWN_SESSION.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Session not found",
    });

    expect(authMock.deleteSession).not.toHaveBeenCalled();
  });

  it("refuses an unknown session id and never reaches the delete call", async () => {
    prismaMock.session.findFirst.mockResolvedValue(null);

    await expect(
      userService.revokeSession(USER_ID, "018f0000-0000-7000-8000-00000000dead"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(authMock.deleteSession).not.toHaveBeenCalled();
  });
});

describe("revokeOtherSessions", () => {
  const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
  const CURRENT_SESSION_ID = "018f0000-0000-7000-8000-0000000000a1";

  beforeEach(() => {
    authMock.deleteSession.mockReset();
    prismaMock.session.deleteMany.mockReset();
    prismaMock.session.findMany.mockReset();
    redisMock.deleteMany.mockReset();
  });

  it("deletes every other session with one statement and one redis pipeline", async () => {
    const others = [
      { id: "018f0000-0000-7000-8000-0000000000a2", token: "other-token" },
      { id: "018f0000-0000-7000-8000-0000000000a3", token: "third-token" },
    ];
    prismaMock.session.findMany.mockResolvedValue(others);

    await expect(userService.revokeOtherSessions(USER_ID, CURRENT_SESSION_ID)).resolves.toEqual({
      success: true,
    });

    expect(prismaMock.session.findMany).toHaveBeenCalledWith({
      select: { token: true },
      where: { id: { not: CURRENT_SESSION_ID }, userId: USER_ID },
    });
    expect(redisMock.deleteMany).toHaveBeenCalledTimes(1);
    expect(redisMock.deleteMany).toHaveBeenCalledWith(["other-token", "third-token"]);
    expect(prismaMock.session.deleteMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.session.deleteMany).toHaveBeenCalledWith({
      where: { token: { in: ["other-token", "third-token"] } },
    });
    // The secondary storage record is gone, so a session restored from the cookie cache has
    // nothing to resolve against once the cache expires.
    expect(authMock.deleteSession).not.toHaveBeenCalled();
  });

  it("does not touch the database when the current session is the only one", async () => {
    prismaMock.session.findMany.mockResolvedValue([]);

    await expect(userService.revokeOtherSessions(USER_ID, CURRENT_SESSION_ID)).resolves.toEqual({
      success: true,
    });

    expect(redisMock.deleteMany).not.toHaveBeenCalled();
    expect(prismaMock.session.deleteMany).not.toHaveBeenCalled();
  });
});

describe("getActiveSessions", () => {
  const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

  function mockDb(sessions: unknown[]) {
    const findMany = vi.fn().mockResolvedValue(sessions);

    return { db: { session: { findMany } } as unknown as DbClient, findMany };
  }

  function makeSession(id: string) {
    return {
      createdAt: new Date("2026-03-01T12:00:00Z"),
      id,
      ipAddress: "127.0.0.1",
      userAgent: "internal",
    };
  }

  it("reads one probe row past the page in the newest-first order", async () => {
    const { db, findMany } = mockDb([
      makeSession("session-1"),
      makeSession("session-2"),
      makeSession("probe"),
    ]);

    const result = await userService.getActiveSessions(db, USER_ID, false, { limit: 2 });

    expect(result.items.map((session) => session.id)).toStrictEqual(["session-1", "session-2"]);
    expect(result.meta).toStrictEqual({ hasNextPage: true, nextCursor: "probe" });
    expect(findMany).toHaveBeenCalledWith({
      cursor: undefined,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { createdAt: true, id: true, ipAddress: true, userAgent: true },
      take: 3,
      where: { expiresAt: { gt: expect.any(Date) }, userId: USER_ID },
    });
  });

  it("keysets past the cursor id", async () => {
    const { db, findMany } = mockDb([makeSession("session-3")]);

    await userService.getActiveSessions(db, USER_ID, false, { cursor: "session-2", limit: 2 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: { id: "session-2" }, take: 3 }),
    );
  });

  it("reports the last page without a cursor when the probe row is missing", async () => {
    const { db } = mockDb([makeSession("session-1")]);

    const result = await userService.getActiveSessions(db, USER_ID, false, { limit: 2 });

    expect(result.meta).toStrictEqual({ hasNextPage: false, nextCursor: undefined });
  });

  it("maps the user agent of every session", async () => {
    const createdAt = new Date("2026-03-01T12:00:00Z");
    const { db } = mockDb([makeSession("session-1")]);

    const result = await userService.getActiveSessions(db, USER_ID, false, { limit: 2 });

    expect(result.items).toStrictEqual([
      {
        createdAt,
        id: "session-1",
        ipAddress: "127.0.0.1",
        userAgent: "System",
      },
    ]);
  });

  it("excludes expired sessions", async () => {
    const { db, findMany } = mockDb([]);

    await userService.getActiveSessions(db, USER_ID, false, { limit: 2 });

    const where = findMany.mock.calls[0]?.[0]?.where as { expiresAt: { gt: Date } };
    expect(where.expiresAt.gt).toBeInstanceOf(Date);
  });

  it("returns nothing for an API-key session, which has no session row", async () => {
    const { db, findMany } = mockDb([]);

    await expect(userService.getActiveSessions(db, USER_ID, true, { limit: 2 })).resolves.toEqual({
      items: [],
      meta: { hasNextPage: false },
    });
    expect(findMany).not.toHaveBeenCalled();
  });
});

const PUBLIC_USER_ROW = {
  createdAt: new Date("2025-01-02T03:04:05.000Z"),
  email: "ivan@doxynix.dev",
  emailVerified: true,
  id: USER_ID,
  image: "https://img.example/u.png",
  name: "Ivan",
  role: "USER" as const,
  updatedAt: new Date("2026-02-03T04:05:06.000Z"),
};

describe("getMe", () => {
  it("projects the public fields of the current user", async () => {
    const findUnique = vi.fn().mockResolvedValue(PUBLIC_USER_ROW);
    const db = { user: { findUnique } } as unknown as DbClient;

    const result = await userService.getMe(db, USER_ID);

    expect(findUnique).toHaveBeenCalledWith({
      select: {
        createdAt: true,
        email: true,
        emailVerified: true,
        id: true,
        image: true,
        name: true,
        role: true,
        updatedAt: true,
      },
      where: { id: USER_ID },
    });
    expect(result.user).toStrictEqual(PUBLIC_USER_ROW);
  });

  it("rejects a user that no longer exists", async () => {
    const db = { user: { findUnique: vi.fn().mockResolvedValue(null) } } as unknown as DbClient;

    await expect(userService.getMe(db, USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "User not found",
    });
  });
});

describe("getLinkedAccounts", () => {
  function linkedDb(accounts: unknown[], user: unknown) {
    const findMany = vi.fn().mockResolvedValue(accounts);
    const findUnique = vi.fn().mockResolvedValue(user);

    return {
      db: { account: { findMany }, user: { findUnique } } as unknown as DbClient,
      findMany,
      findUnique,
    };
  }

  it("lists the providers and falls back to the account email", async () => {
    const { db, findMany, findUnique } = linkedDb(
      [
        { accountId: "gh_1", email: null, image: null, name: "Ivan", providerId: "github" },
        {
          accountId: "gg_1",
          email: "other@doxynix.dev",
          image: "https://img.example/g.png",
          name: null,
          providerId: "google",
        },
      ],
      { email: "ivan@doxynix.dev", emailVerified: true },
    );

    const result = await userService.getLinkedAccounts(db, USER_ID);

    expect(findMany).toHaveBeenCalledWith({
      orderBy: { providerId: "asc" },
      select: { accountId: true, email: true, image: true, name: true, providerId: true },
      where: { userId: USER_ID },
    });
    expect(findUnique).toHaveBeenCalledWith({
      select: { email: true, emailVerified: true },
      where: { id: USER_ID },
    });
    expect(result.accounts).toStrictEqual([
      {
        accountId: "gh_1",
        email: "ivan@doxynix.dev",
        image: null,
        name: "Ivan",
        provider: "github",
      },
      {
        accountId: "gg_1",
        email: "other@doxynix.dev",
        image: "https://img.example/g.png",
        name: null,
        provider: "google",
      },
    ]);
    expect(result.user).toStrictEqual({ email: "ivan@doxynix.dev", emailVerified: true });
  });

  // breaks when: the user lookup stops being optional for workspaces without an email.
  it("keeps a null account email when the user row is missing", async () => {
    const { db } = linkedDb(
      [{ accountId: "gh_1", email: null, image: null, name: "Ivan", providerId: "github" }],
      null,
    );

    const result = await userService.getLinkedAccounts(db, USER_ID);

    expect(result.accounts[0]?.email).toBeNull();
    expect(result.user).toBeNull();
  });
});

describe("removeAvatar", () => {
  beforeEach(() => {
    delMock.mockReset().mockResolvedValue(undefined);
    logMock.error.mockReset();
    prismaMock.user.findUnique.mockReset().mockResolvedValue({ imageKey: null });
    publishMock.mockReset();
    userChannelMock.mockClear();
  });

  // breaks when: the blob is deleted before the row stops pointing at it, or not at all.
  it("clears the stored key and deletes the blob it pointed at", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ imageKey: "avatars/u.png" });
    const update = vi.fn().mockResolvedValue({});
    const db = { user: { update } } as unknown as DbClient;

    await expect(userService.removeAvatar(db, USER_ID)).resolves.toEqual({ success: true });

    expect(update).toHaveBeenCalledWith({
      data: { image: null, imageKey: null },
      where: { id: USER_ID },
    });
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
      select: { imageKey: true },
      where: { id: USER_ID },
    });
    expect(delMock).toHaveBeenCalledWith("avatars/u.png");
    expect(userChannelMock).toHaveBeenCalledWith(USER_ID);
    expect(publishMock).toHaveBeenCalledWith(REALTIME_CONFIG.events.user.userUpdated, {});
  });

  // breaks when: a missing user row aborts the avatar reset instead of clearing the null key.
  it("clears the avatar without a blob call when no key is stored", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const update = vi.fn().mockResolvedValue({});
    const db = { user: { update } } as unknown as DbClient;

    await expect(userService.removeAvatar(db, USER_ID)).resolves.toEqual({ success: true });

    expect(update).toHaveBeenCalledTimes(1);
    expect(delMock).not.toHaveBeenCalled();
  });

  it("keeps the avatar removal successful when the blob cannot be deleted", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ imageKey: "avatars/u.png" });
    delMock.mockRejectedValue(new Error("blob down"));
    const db = { user: { update: vi.fn().mockResolvedValue({}) } } as unknown as DbClient;

    await expect(userService.removeAvatar(db, USER_ID)).resolves.toEqual({ success: true });

    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        error: "blob down",
        keyToDelete: "avatars/u.png",
        userId: USER_ID,
      }),
    );
  });
});

describe("updateUser", () => {
  it("updates the display name and publishes the change", async () => {
    publishMock.mockReset();
    userChannelMock.mockClear();
    const updated = { ...PUBLIC_USER_ROW, name: "Ivan Petrov" };
    const update = vi.fn().mockResolvedValue(updated);
    const db = { user: { update } } as unknown as DbClient;

    const result = await userService.updateUser(db, USER_ID, { name: "Ivan Petrov" });

    expect(update).toHaveBeenCalledWith({
      data: { name: "Ivan Petrov" },
      where: { id: USER_ID },
    });
    expect(result.user).toStrictEqual(updated);
    expect(publishMock).toHaveBeenCalledWith(REALTIME_CONFIG.events.user.userUpdated, {});
  });
});
