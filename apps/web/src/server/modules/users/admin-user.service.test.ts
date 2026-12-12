import { Prisma } from "@prisma/client";
import type { TRPCError } from "@trpc/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { adminUserService, assertNotActor, assertNotLastAdmin } from "./admin-user.service";

const revokeMock = vi.hoisted(() => vi.fn());
const verifyTotpMock = vi.hoisted(() => vi.fn());
const deleteSessionMock = vi.hoisted(() => vi.fn());
const logMock = vi.hoisted(() => ({ error: vi.fn(), warn: vi.fn() }));
const prismaMock = vi.hoisted(() => ({
  session: { deleteMany: vi.fn(), findUnique: vi.fn() },
}));
const ownedMock = vi.hoisted(() => ({
  assertNotSubscriptionOwner: vi.fn(),
  listMemberWorkspaceIds: vi.fn(),
  syncSeatsAfterUserDeletion: vi.fn(),
}));

vi.mock("@/server/core/db", () => ({ prisma: prismaMock }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: logMock }));
vi.mock("@/server/core/auth", () => ({
  auth: {
    $context: Promise.resolve({ internalAdapter: { deleteSession: deleteSessionMock } }),
    api: { verifyTOTP: verifyTotpMock },
  },
}));
vi.mock("@/server/utils/access-revocation", () => ({ revokeUserSessions: revokeMock }));
vi.mock("./owned-subscription", () => ownedMock);

const ADMIN_USER_SELECT = {
  banExpires: true,
  banned: true,
  banReason: true,
  createdAt: true,
  email: true,
  emailVerified: true,
  id: true,
  image: true,
  lastLoginMethod: true,
  name: true,
  role: true,
  twoFactorEnabled: true,
  updatedAt: true,
};

const ADMIN_USER_COUNT_SELECT = {
  apiKeys: true,
  chatSession: true,
  createdRepos: true,
  notifications: true,
  sessions: true,
};

const TOTP_REAUTH = { headers: new Headers(), twoFactorEnabled: true };

function prismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError(`prisma ${code}`, {
    clientVersion: "6.0.0",
    code,
  });
}

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const OTHER_ID = "018f0000-0000-7000-8000-0000000000b2";

function makeUser(id: string) {
  return {
    banExpires: null,
    banned: false,
    banReason: null,
    createdAt: new Date("2026-03-01T10:00:00Z"),
    email: `${id}@example.com`,
    emailVerified: true,
    id,
    image: null,
    lastLoginMethod: null,
    name: id,
    role: "USER",
    twoFactorEnabled: false,
    updatedAt: new Date("2026-03-02T10:00:00Z"),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  verifyTotpMock.mockResolvedValue(undefined);
  deleteSessionMock.mockResolvedValue(undefined);
  ownedMock.assertNotSubscriptionOwner.mockResolvedValue(undefined);
  ownedMock.listMemberWorkspaceIds.mockResolvedValue([]);
  ownedMock.syncSeatsAfterUserDeletion.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

function captureError(run: () => void): TRPCError {
  try {
    run();
  } catch (error) {
    return error as TRPCError;
  }

  throw new Error("expected a throw");
}

describe("assertNotActor", () => {
  it("blocks an admin from acting on their own account", () => {
    const error = captureError(() => assertNotActor({ isSelf: true }));

    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toContain("cannot change your own");
  });

  it("allows acting on somebody else", () => {
    expect(() => assertNotActor({ isSelf: false })).not.toThrow();
  });
});

describe("assertNotLastAdmin", () => {
  it("blocks demoting or banning the only active admin, which would lock everyone out", () => {
    const error = captureError(() =>
      assertNotLastAdmin({ activeAdminCount: 1, isTargetAdmin: true }),
    );

    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toContain("only active admin");
  });

  it("allows demoting an admin when another one is still active", () => {
    expect(() => assertNotLastAdmin({ activeAdminCount: 2, isTargetAdmin: true })).not.toThrow();
  });

  it("does not consult the admin count when the target is not an admin", () => {
    expect(() => assertNotLastAdmin({ activeAdminCount: 0, isTargetAdmin: false })).not.toThrow();
  });
});

describe("adminUserService.buildWhereClause", () => {
  it("returns an empty clause for an unfiltered request, keeping the total-count shortcut honest", () => {
    expect(adminUserService.buildWhereClause({})).toStrictEqual({});
  });

  it("passes role and banned filters straight through", () => {
    expect(adminUserService.buildWhereClause({ banned: false, role: "USER" })).toEqual({
      banned: false,
      role: "USER",
    });
  });

  it("searches name loosely and the encrypted email by exact match", () => {
    const clause = adminUserService.buildWhereClause({ search: "  Karen " });

    expect(clause.OR).toEqual([
      { name: { contains: "karen", mode: "insensitive" } },
      { email: { equals: "karen" } },
    ]);
  });

  it("normalizes the searched address the same way it was stored", () => {
    const clause = adminUserService.buildWhereClause({ search: "User+Tag@GoogleMail.com" });

    expect(clause.OR).toContainEqual({ email: { equals: "user@gmail.com" } });
  });

  it("matches the id exactly when the search term is a uuid, so admins can paste one", () => {
    const clause = adminUserService.buildWhereClause({ search: USER_ID.toUpperCase() });

    expect(clause.OR).toContainEqual({ id: USER_ID });
  });

  it("never feeds a non-uuid term into the id filter, which Prisma would reject", () => {
    const clause = adminUserService.buildWhereClause({ search: "karen" });

    expect(clause.OR).not.toContainEqual({ id: "karen" });
  });

  it("ignores a blank search instead of matching everything", () => {
    expect(adminUserService.buildWhereClause({ search: "   " })).toEqual({});
  });

  it("keeps the filters independent of a search", () => {
    expect(adminUserService.buildWhereClause({ role: "ADMIN", search: "karen" })).toEqual({
      OR: [{ name: { contains: "karen", mode: "insensitive" } }, { email: { equals: "karen" } }],
      role: "ADMIN",
    });
  });
});

describe("adminUserService.getAll", () => {
  function createListDb(rows: unknown[] = []) {
    const findMany = vi.fn().mockResolvedValue(rows);
    return { db: { user: { findMany } } as never, findMany };
  }

  it("reads one probe row past the newest-first page, once", async () => {
    const { db, findMany } = createListDb();

    const result = await adminUserService.getAll(db, { limit: 20 });

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith({
      cursor: undefined,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: ADMIN_USER_SELECT,
      take: 21,
      where: {},
    });
    expect(result).toEqual({ items: [], meta: { hasNextPage: false, nextCursor: undefined } });
  });

  it("keysets past the cursor id", async () => {
    const { db, findMany } = createListDb();

    await adminUserService.getAll(db, { cursor: USER_ID, limit: 20 });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ cursor: { id: USER_ID } }));
  });

  it("turns the probe row into the next cursor and maps the page", async () => {
    const { db } = createListDb([makeUser("page-1"), makeUser("probe")]);

    const result = await adminUserService.getAll(db, { limit: 1 });

    expect(result.items.map((item) => item.id)).toEqual(["page-1"]);
    expect(result.meta).toEqual({ hasNextPage: true, nextCursor: "probe" });
  });

  it("keeps the role, banned and date filters in the where clause", async () => {
    const { db, findMany } = createListDb();

    await adminUserService.getAll(db, {
      banned: false,
      from: new Date("2026-01-01"),
      limit: 20,
      role: "ADMIN",
      to: new Date("2026-02-01"),
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          banned: false,
          createdAt: { gte: new Date("2026-01-01"), lt: new Date("2026-02-02") },
          role: "ADMIN",
        },
      }),
    );
  });
});

describe("adminUserService.getDetail", () => {
  it("maps every counted relation onto the detail payload", async () => {
    const findUnique = vi.fn().mockResolvedValue({
      ...makeUser(USER_ID),
      _count: { apiKeys: 2, chatSession: 3, createdRepos: 4, notifications: 5, sessions: 6 },
    });

    const detail = await adminUserService.getDetail({ user: { findUnique } } as never, USER_ID);

    expect(detail.counts).toStrictEqual({
      apiKeys: 2,
      chatSessions: 3,
      notifications: 5,
      repos: 4,
      sessions: 6,
    });
    expect(findUnique).toHaveBeenCalledWith({
      select: { ...ADMIN_USER_SELECT, _count: { select: ADMIN_USER_COUNT_SELECT } },
      where: { id: USER_ID },
    });
  });

  it("answers NOT_FOUND for an id that no longer exists", async () => {
    const db = { user: { findUnique: vi.fn().mockResolvedValue(null) } } as never;

    await expect(adminUserService.getDetail(db, USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "User not found",
    });
  });
});

describe("adminUserService.getSessions", () => {
  function makeSession(id: string) {
    return {
      createdAt: new Date("2026-03-01T12:00:00Z"),
      expiresAt: new Date("2026-03-08T12:00:00Z"),
      id,
      ipAddress: null,
      userAgent: "internal",
    };
  }

  it("reads one probe row past the page in the newest-first order", async () => {
    const findMany = vi.fn().mockResolvedValue([makeSession("session-1"), makeSession("probe")]);
    const db = { session: { findMany } };

    const result = await adminUserService.getSessions(db as never, {
      limit: 1,
      userId: USER_ID,
    });

    expect(result.items.map((session) => session.id)).toStrictEqual(["session-1"]);
    expect(result.meta).toStrictEqual({ hasNextPage: true, nextCursor: "probe" });
    expect(findMany).toHaveBeenCalledWith({
      cursor: undefined,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { createdAt: true, expiresAt: true, id: true, ipAddress: true, userAgent: true },
      take: 2,
      where: { userId: USER_ID },
    });
  });

  it("keysets past the cursor id and stops on the last page", async () => {
    const findMany = vi.fn().mockResolvedValue([makeSession("session-9")]);
    const db = { session: { findMany } };

    const result = await adminUserService.getSessions(db as never, {
      cursor: "session-8",
      limit: 2,
      userId: USER_ID,
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: { id: "session-8" }, take: 3 }),
    );
    expect(result.meta).toStrictEqual({ hasNextPage: false, nextCursor: undefined });
  });

  it("marks a session expired from its expiry date", async () => {
    const findMany = vi
      .fn()
      .mockResolvedValue([{ ...makeSession("session-1"), expiresAt: new Date(0) }]);
    const db = { session: { findMany } };

    const result = await adminUserService.getSessions(db as never, { limit: 2, userId: USER_ID });

    expect(result.items[0]?.expired).toBe(true);
  });

  it("treats the exact expiry instant as expired but keeps a session one millisecond younger alive", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    const findMany = vi.fn().mockResolvedValue([
      { ...makeSession("at-boundary"), expiresAt: new Date("2026-03-01T12:00:00Z") },
      { ...makeSession("still-live"), expiresAt: new Date("2026-03-01T12:00:00.001Z") },
    ]);

    const result = await adminUserService.getSessions({ session: { findMany } } as never, {
      limit: 2,
      userId: USER_ID,
    });

    expect(result.items.map((session) => session.expired)).toStrictEqual([true, false]);
  });
});

describe("adminUserService.revokeSession", () => {
  it("answers NOT_FOUND for a session that is already gone", async () => {
    prismaMock.session.findUnique.mockResolvedValue(null);

    await expect(adminUserService.revokeSession({} as never, "session-1")).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Session not found",
    });
    expect(deleteSessionMock).not.toHaveBeenCalled();
  });

  it("clears the auth cache and then the session row", async () => {
    prismaMock.session.findUnique.mockResolvedValue({ token: "session-token", userId: USER_ID });
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });

    await expect(
      adminUserService.revokeSession({ session: { deleteMany } } as never, "session-1"),
    ).resolves.toStrictEqual({ success: true });

    expect(prismaMock.session.findUnique).toHaveBeenCalledWith({
      select: { token: true, userId: true },
      where: { id: "session-1" },
    });
    expect(deleteSessionMock).toHaveBeenCalledWith("session-token");
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: "session-1" } });
  });

  it("still revokes the row when the cache cannot be cleared", async () => {
    prismaMock.session.findUnique.mockResolvedValue({ token: "session-token", userId: USER_ID });
    deleteSessionMock.mockRejectedValue(new Error("redis down"));
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });

    await expect(
      adminUserService.revokeSession({ session: { deleteMany } } as never, "session-1"),
    ).resolves.toStrictEqual({ success: true });

    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "Session cache could not be cleared",
        sessionId: "session-1",
      }),
    );
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: "session-1" } });
  });
});

describe("adminUserService.deleteUser", () => {
  function deleteDb(targetRole: "ADMIN" | "USER" = "USER", adminCount = 3) {
    const findUnique = vi.fn().mockResolvedValue({ id: OTHER_ID, role: targetRole });
    const count = vi.fn().mockResolvedValue(adminCount);
    const remove = vi.fn().mockResolvedValue({ id: OTHER_ID });

    return {
      count,
      db: { user: { count, delete: remove, findUnique } } as never,
      findUnique,
      remove,
    };
  }

  it("revokes the sessions, deletes the row and re-bills the workspaces the user belonged to", async () => {
    const { db, remove } = deleteDb();
    ownedMock.listMemberWorkspaceIds.mockResolvedValue(["ws_1", "ws_2"]);

    await expect(
      adminUserService.deleteUser(db, USER_ID, { code: "123456", id: OTHER_ID }, TOTP_REAUTH),
    ).resolves.toStrictEqual({ success: true });

    expect(verifyTotpMock).toHaveBeenCalledWith({
      body: { code: "123456" },
      headers: TOTP_REAUTH.headers,
    });
    expect(ownedMock.assertNotSubscriptionOwner).toHaveBeenCalledWith(OTHER_ID);
    expect(revokeMock).toHaveBeenCalledWith(prismaMock, OTHER_ID);
    expect(remove).toHaveBeenCalledWith({ where: { id: OTHER_ID } });
    expect(ownedMock.syncSeatsAfterUserDeletion).toHaveBeenCalledWith(["ws_1", "ws_2"], OTHER_ID);
  });

  it("refuses deleting yourself before re-authenticating", async () => {
    const { db, remove } = deleteDb();

    await expect(
      adminUserService.deleteUser(db, OTHER_ID, { code: "123456", id: OTHER_ID }, TOTP_REAUTH),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(verifyTotpMock).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("refuses deleting the last active admin", async () => {
    const { db, remove } = deleteDb("ADMIN", 1);

    await expect(
      adminUserService.deleteUser(db, USER_ID, { code: "123456", id: OTHER_ID }, TOTP_REAUTH),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(remove).not.toHaveBeenCalled();
  });

  it("deletes a plain user even when they are the only account with the USER role", async () => {
    const { db, remove } = deleteDb("USER", 1);

    await expect(
      adminUserService.deleteUser(db, USER_ID, { code: "123456", id: OTHER_ID }, TOTP_REAUTH),
    ).resolves.toStrictEqual({ success: true });

    expect(remove).toHaveBeenCalledWith({ where: { id: OTHER_ID } });
  });

  it("refuses deleting a user who owns a workspace with a live subscription", async () => {
    const { db, remove } = deleteDb();
    ownedMock.assertNotSubscriptionOwner.mockRejectedValue(
      Object.assign(new Error("OWNER_OF_ACTIVE_SUBSCRIPTION"), { code: "PRECONDITION_FAILED" }),
    );

    await expect(
      adminUserService.deleteUser(db, USER_ID, { code: "123456", id: OTHER_ID }, TOTP_REAUTH),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    expect(remove).not.toHaveBeenCalled();
  });

  it("rejects a confirmation code the authenticator refuses", async () => {
    const { db, remove } = deleteDb();
    verifyTotpMock.mockRejectedValue(new Error("invalid code"));

    await expect(
      adminUserService.deleteUser(db, USER_ID, { code: "123456", id: OTHER_ID }, TOTP_REAUTH),
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      message: "That confirmation code is not valid.",
    });
    expect(logMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Admin re-authentication failed" }),
    );
    expect(remove).not.toHaveBeenCalled();
  });

  it("blocks the delete when the admin has not enrolled a second factor", async () => {
    const { db, remove } = deleteDb();

    await expect(
      adminUserService.deleteUser(
        db,
        USER_ID,
        { code: "123456", id: OTHER_ID },
        { headers: new Headers(), twoFactorEnabled: false },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(verifyTotpMock).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("turns a vanished row into NOT_FOUND", async () => {
    const { db, remove } = deleteDb();
    remove.mockRejectedValue(prismaError("P2025"));

    await expect(
      adminUserService.deleteUser(db, USER_ID, { code: "123456", id: OTHER_ID }, TOTP_REAUTH),
    ).rejects.toMatchObject({ code: "NOT_FOUND", message: "User not found" });
  });
});

describe("adminUserService.setBanned", () => {
  function banDb(targetRole: "ADMIN" | "USER" = "USER", adminCount = 3) {
    const findUnique = vi.fn().mockResolvedValue({ id: OTHER_ID, role: targetRole });
    const count = vi.fn().mockResolvedValue(adminCount);
    const update = vi.fn().mockResolvedValue({
      ...makeUser(OTHER_ID),
      banned: true,
      banReason: null,
    });

    return { count, db: { user: { count, findUnique, update } } as never, update };
  }

  it("bans, revokes the target's sessions and stores the reason and expiry", async () => {
    const { db, update } = banDb();
    const banExpires = new Date(Date.now() + 86_400_000);

    await adminUserService.setBanned(
      db,
      USER_ID,
      { banExpires, banned: true, banReason: "spam", code: "123456", id: OTHER_ID },
      TOTP_REAUTH,
    );

    expect(update).toHaveBeenCalledWith({
      data: { banExpires, banned: true, banReason: "spam" },
      select: ADMIN_USER_SELECT,
      where: { id: OTHER_ID },
    });
    expect(revokeMock).toHaveBeenCalledWith(db, OTHER_ID);
  });

  it("unbans without a second factor and clears both ban fields", async () => {
    const { db, update } = banDb();

    await adminUserService.setBanned(db, USER_ID, { banned: false, id: OTHER_ID }, TOTP_REAUTH);

    expect(verifyTotpMock).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      data: { banExpires: null, banned: false, banReason: null },
      select: ADMIN_USER_SELECT,
      where: { id: OTHER_ID },
    });
    expect(revokeMock).not.toHaveBeenCalled();
  });

  it("refuses banning yourself", async () => {
    const { db, update } = banDb();

    await expect(
      adminUserService.setBanned(
        db,
        OTHER_ID,
        { banned: true, code: "123456", id: OTHER_ID },
        TOTP_REAUTH,
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(update).not.toHaveBeenCalled();
  });

  it("refuses banning the last active admin", async () => {
    const { db, update } = banDb("ADMIN", 1);

    await expect(
      adminUserService.setBanned(
        db,
        USER_ID,
        { banned: true, code: "123456", id: OTHER_ID },
        TOTP_REAUTH,
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("only active admin"),
    });
    expect(update).not.toHaveBeenCalled();
  });

  it("bans a plain user even when they are the only account with the USER role", async () => {
    const { db, update } = banDb("USER", 1);

    await adminUserService.setBanned(
      db,
      USER_ID,
      { banned: true, code: "123456", id: OTHER_ID },
      TOTP_REAUTH,
    );

    expect(update).toHaveBeenCalled();
  });

  it("rejects an expiry that is already in the past before asking for a code", async () => {
    const { db, update } = banDb();

    await expect(
      adminUserService.setBanned(
        db,
        USER_ID,
        {
          banExpires: new Date(Date.now() - 1000),
          banned: true,
          code: "123456",
          id: OTHER_ID,
        },
        TOTP_REAUTH,
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "A ban expiry must be in the future.",
    });

    expect(verifyTotpMock).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects an expiry that is exactly now, which would ban forever", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    const { db, update } = banDb();

    await expect(
      adminUserService.setBanned(
        db,
        USER_ID,
        {
          banExpires: new Date("2026-03-01T12:00:00Z"),
          banned: true,
          code: "123456",
          id: OTHER_ID,
        },
        TOTP_REAUTH,
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "A ban expiry must be in the future.",
    });

    expect(update).not.toHaveBeenCalled();
  });

  it("rejects a code the authenticator refuses", async () => {
    const { db, update } = banDb();
    verifyTotpMock.mockRejectedValue(new Error("invalid code"));

    await expect(
      adminUserService.setBanned(
        db,
        USER_ID,
        { banned: true, code: "123456", id: OTHER_ID },
        TOTP_REAUTH,
      ),
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      message: "That confirmation code is not valid.",
    });

    expect(update).not.toHaveBeenCalled();
  });
});

describe("adminUserService.setRole guards", () => {
  function makeDb(target: { role: string }, adminCount: number) {
    const update = vi.fn();

    const db = {
      user: {
        count: vi.fn().mockResolvedValue(adminCount),
        findUnique: vi.fn().mockResolvedValue({ id: OTHER_ID, role: target.role }),
        update,
      },
    };

    return { db, update };
  }

  it("refuses a self-demotion before touching the database", async () => {
    const { db, update } = makeDb({ role: "ADMIN" }, 3);

    await expect(
      adminUserService.setRole(db as never, OTHER_ID, { id: OTHER_ID, role: "USER" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(update).not.toHaveBeenCalled();
  });

  it("refuses a self-promotion too, which otherwise falls through to a bare policy violation", async () => {
    const { db, update } = makeDb({ role: "USER" }, 3);

    await expect(
      adminUserService.setRole(db as never, OTHER_ID, { id: OTHER_ID, role: "ADMIN" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(update).not.toHaveBeenCalled();
  });

  it("refuses demoting the last admin and never reaches the update", async () => {
    const { db, update } = makeDb({ role: "ADMIN" }, 1);

    await expect(
      adminUserService.setRole(db as never, USER_ID, { id: OTHER_ID, role: "USER" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(db.user.count).toHaveBeenCalledWith({ where: { banned: false, role: "ADMIN" } });
    expect(update).not.toHaveBeenCalled();
  });

  it("allows setting an existing admin to ADMIN again without consulting the admin count", async () => {
    const { db, update } = makeDb({ role: "ADMIN" }, 1);
    update.mockResolvedValue({ ...makeUser(OTHER_ID), role: "ADMIN" });

    await adminUserService.setRole(db as never, USER_ID, { id: OTHER_ID, role: "ADMIN" });

    expect(db.user.count).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      data: { role: "ADMIN" },
      select: ADMIN_USER_SELECT,
      where: { id: OTHER_ID },
    });
  });

  it("leaves a plain user as USER without tripping the last-admin guard", async () => {
    const { db, update } = makeDb({ role: "USER" }, 1);
    update.mockResolvedValue(makeUser(OTHER_ID));

    await adminUserService.setRole(db as never, USER_ID, { id: OTHER_ID, role: "USER" });

    expect(db.user.count).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      data: { role: "USER" },
      select: ADMIN_USER_SELECT,
      where: { id: OTHER_ID },
    });
  });

  it("answers NOT_FOUND for an id that no longer exists", async () => {
    const { db, update } = makeDb({ role: "USER" }, 3);
    db.user.findUnique.mockResolvedValue(null);

    await expect(
      adminUserService.setRole(db as never, USER_ID, { id: OTHER_ID, role: "ADMIN" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND", message: "User not found" });

    expect(update).not.toHaveBeenCalled();
  });

  it("maps a vanished row from the update to NOT_FOUND instead of leaking the Prisma error", async () => {
    const { db, update } = makeDb({ role: "USER" }, 3);
    update.mockRejectedValue(prismaError("P2025"));

    await expect(
      adminUserService.setRole(db as never, USER_ID, { id: OTHER_ID, role: "ADMIN" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND", message: "User not found" });

    expect(revokeMock).not.toHaveBeenCalled();
  });

  it("promotes a plain user without counting admins, since the count cannot lose a member", async () => {
    const { db } = makeDb({ role: "USER" }, 1);
    db.user.update.mockResolvedValue({ ...makeUser(OTHER_ID), role: "ADMIN" });

    const result = await adminUserService.setRole(db as never, USER_ID, {
      id: OTHER_ID,
      role: "ADMIN",
    });

    expect(db.user.update).toHaveBeenCalledWith({
      data: { role: "ADMIN" },
      select: ADMIN_USER_SELECT,
      where: { id: OTHER_ID },
    });
    expect(db.user.findUnique).toHaveBeenCalledWith({
      select: { id: true, role: true },
      where: { id: OTHER_ID },
    });
    expect(db.user.count).not.toHaveBeenCalled();
    expect(result.user).toMatchObject({ id: OTHER_ID, role: "ADMIN" });
    expect(revokeMock).toHaveBeenCalledWith(prismaMock, OTHER_ID);
  });
});
