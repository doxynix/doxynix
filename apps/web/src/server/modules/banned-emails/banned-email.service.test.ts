import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getNormalizedHash } from "@/server/utils/hash";

import { bannedEmailService } from "./banned-email.service";

const logMock = vi.hoisted(() => ({ warn: vi.fn() }));
const deleteUserSessionsMock = vi.hoisted(() => vi.fn());

vi.mock("@/server/core/app-logger", () => ({ appLogger: logMock }));
vi.mock("@/server/core/auth", () => ({
  auth: {
    $context: Promise.resolve({
      internalAdapter: { deleteUserSessions: deleteUserSessionsMock },
    }),
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
});

function makeDb(input: { revokedUser?: boolean } = {}) {
  const create = vi.fn().mockResolvedValue({
    createdAt: new Date("2026-01-01"),
    email: "spam@example.com",
    id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d",
    reason: "MANUAL",
  });
  // `create` revokes live sessions after the insert, which looks up the account by hash first.
  const findUser = vi.fn().mockResolvedValue(input.revokedUser === true ? { id: "user-1" } : null);
  const deleteSessions = vi.fn().mockResolvedValue({ count: 2 });
  const revokeKeys = vi.fn().mockResolvedValue({ count: 1 });
  const db = {
    apiKey: { updateMany: revokeKeys },
    bannedEmail: { count: vi.fn(), create, delete: vi.fn(), findMany: vi.fn() },
    session: { deleteMany: deleteSessions },
    user: { findUnique: findUser },
  };

  return {
    create,
    db: db as never,
    deleteSessions,
    findUser,
    revokeKeys,
  };
}

describe("bannedEmailService.buildWhereClause", () => {
  it("returns an empty clause for an unfiltered request", () => {
    expect(bannedEmailService.buildWhereClause({})).toStrictEqual({});
  });

  it("passes the reason filter straight through", () => {
    expect(bannedEmailService.buildWhereClause({ reason: "BOUNCED" })).toEqual({
      reason: "BOUNCED",
    });
  });

  it("keeps the search term out of the where clause because email is ciphertext", () => {
    expect(bannedEmailService.buildWhereClause({ search: "  Spam@Example.com " })).toEqual({});
    expect(bannedEmailService.buildWhereClause({ search: "   " })).toEqual({});
  });
});

describe("bannedEmailService.getAll", () => {
  // A date range is the only way a moderator reaches a row older than the first page, so it has to
  // reach the list query and both counts — a filter that only decorates the URL shows nothing.
  it("pushes the date range into the page and both counts", async () => {
    const from = new Date("2025-01-01T00:00:00.000Z");
    const to = new Date("2025-01-31T00:00:00.000Z");
    const findMany = vi.fn().mockResolvedValue([{ id: "old" }]);
    const db = { bannedEmail: { findMany } };

    await bannedEmailService.getAll(db as never, { from, limit: 10, to });

    const range = { createdAt: { gte: from, lt: new Date("2025-02-01T00:00:00.000Z") } };

    expect(findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: range }));
    expect(findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: range }));
    // The denominator stays the unfiltered table, so "1 of 2" still reads as filtered.
    expect(findMany).toHaveBeenNthCalledWith(3, expect.objectContaining({ where: {} }));
    expect(findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        select: { createdAt: true, email: true, id: true, reason: true },
        take: 10,
      }),
    );
    // Both counts take the cap rather than the page size, so they can report a range.
    expect(findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ select: { id: true }, take: 1000 }),
    );
    expect(findMany).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ select: { id: true }, take: 1000 }),
    );
    expect(findMany).toHaveBeenCalledTimes(3);
  });

  it("uses only the filtered count when no filter is active", async () => {
    const findMany = vi
      .fn()
      .mockResolvedValue([
        { createdAt: new Date(), email: "a@test.com", id: "a", reason: "MANUAL" },
      ]);
    const db = { bannedEmail: { findMany } };

    const result = await bannedEmailService.getAll(db as never, { limit: 10 });

    expect(findMany).toHaveBeenCalledTimes(2);
    expect(result.items).toHaveLength(1);
    expect(result.meta).toMatchObject({ filteredCount: 1, totalCount: 1 });
  });

  it("pages the decrypted matches after filtering", async () => {
    const rows = ["a@test.com", "b@test.com", "c@test.com", "d@test.com"].map((email, index) => ({
      createdAt: new Date(`2026-01-0${index + 1}`),
      email,
      id: `id-${index}`,
      reason: "MANUAL" as const,
    }));
    const findMany = vi.fn().mockResolvedValue(rows);
    const db = { bannedEmail: { findMany } };

    const result = await bannedEmailService.getAll(db as never, {
      limit: 2,
      page: 2,
      search: "@test.com",
    });

    expect(result.items.map((item) => item.email)).toStrictEqual(["c@test.com", "d@test.com"]);
    expect(result.meta.currentPage).toBe(2);
    expect(result.meta.filteredCount).toBe(4);
    expect(result.meta.capped).toBeUndefined();
    expect(findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { createdAt: true, email: true, id: true, reason: true },
        take: 200,
        where: {},
      }),
    );
  });

  it("flags the result as capped when the decrypted window hit the cap", async () => {
    const rows = Array.from({ length: 100 }, (_, index) => ({
      createdAt: new Date(),
      email: `user${index}@test.com`,
      id: `id-${index}`,
      reason: "MANUAL" as const,
    }));
    const findMany = vi.fn().mockResolvedValue(rows);
    const db = { bannedEmail: { findMany } };

    const result = await bannedEmailService.getAll(db as never, { limit: 1, search: "user" });

    expect(result.meta.capped).toBe(true);
    expect(result.meta.filteredCount).toBe(100);
    expect(result.items).toHaveLength(1);
  });

  it("filters a search term after decrypting the rows", async () => {
    const rows = [
      {
        createdAt: new Date("2026-01-01"),
        email: "spam@example.com",
        id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d",
        reason: "MANUAL" as const,
      },
      {
        createdAt: new Date("2026-01-02"),
        email: "ham@example.com",
        id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e",
        reason: "MANUAL" as const,
      },
    ];
    const findMany = vi.fn().mockResolvedValue(rows);
    const db = { bannedEmail: { findMany } };

    const result = await bannedEmailService.getAll(db as never, { limit: 10, search: "spam" });

    expect(result.items.map((item) => item.email)).toEqual(["spam@example.com"]);
    expect(result.meta.filteredCount).toBe(1);
    expect(result.meta.totalCount).toBe(2);
  });
});

describe("bannedEmailService.create", () => {
  it("normalizes the address before storing it, so a plus-tag cannot dodge the block", async () => {
    const { create, db } = makeDb();

    await bannedEmailService.create(db, { email: "  User+spam@GoogleMail.com " });

    expect(create.mock.calls[0]?.[0]).toMatchObject({
      data: { email: "user@gmail.com", reason: "MANUAL" },
    });
  });

  it("defaults the reason so an unclassified block is still explicit", async () => {
    const { create, db } = makeDb();

    await bannedEmailService.create(db, { email: "spam@example.com" });

    expect(create.mock.calls[0]?.[0]).toMatchObject({ data: { reason: "MANUAL" } });
  });

  it("keeps a supplied reason", async () => {
    const { create, db } = makeDb();

    await bannedEmailService.create(db, { email: "spam@example.com", reason: "BOUNCED" });

    expect(create.mock.calls[0]?.[0]).toMatchObject({ data: { reason: "BOUNCED" } });
  });

  it("looks up accounts by the derived hash, so it revokes live sessions of the blocked address", async () => {
    const { create, db, findUser } = makeDb();

    await bannedEmailService.create(db, { email: "Spam+tag@googlemail.com" });

    expect(create.mock.calls[0]?.[0]).toMatchObject({ data: { email: "spam@gmail.com" } });
    expect(findUser).toHaveBeenCalledWith({
      select: { id: true },
      where: { emailHash: getNormalizedHash("spam@gmail.com") },
    });
  });

  it("never asks the caller for the hash column, which is @omit and derived on write", async () => {
    const { create, db } = makeDb();

    await bannedEmailService.create(db, { email: "spam@example.com" });

    expect(create.mock.calls[0]?.[0].data).not.toHaveProperty("emailHash");
    expect(create.mock.calls[0]?.[0].select).not.toHaveProperty("emailHash");
  });

  it("returns the stored summary with the exact admin select", async () => {
    const { create, db } = makeDb();

    const summary = await bannedEmailService.create(db, { email: "Spam@Example.com" });

    expect(create.mock.calls[0]?.[0].select).toStrictEqual({
      createdAt: true,
      email: true,
      id: true,
      reason: true,
    });
    expect(summary).toStrictEqual({
      createdAt: new Date("2026-01-01"),
      email: "spam@example.com",
      id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d",
      reason: "MANUAL",
    });
  });

  it("warns when the new block actually revoked live access", async () => {
    const { db, deleteSessions, revokeKeys } = makeDb({ revokedUser: true });

    await bannedEmailService.create(db, { email: "spam@example.com" });

    expect(deleteUserSessionsMock).toHaveBeenCalledWith("user-1");
    expect(deleteSessions).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(revokeKeys).toHaveBeenCalledWith({
      data: { revoked: true },
      where: { userId: "user-1" },
    });
    expect(logMock.warn).toHaveBeenCalledWith({
      msg: "Revoked access of newly blocked email",
      revoked: 1,
    });
  });

  it("stays quiet when the address has no account to revoke", async () => {
    const { db } = makeDb();

    await bannedEmailService.create(db, { email: "spam@example.com" });

    expect(deleteUserSessionsMock).not.toHaveBeenCalled();
    expect(logMock.warn).not.toHaveBeenCalled();
  });

  it("maps a duplicate address to the moderator-facing conflict copy", async () => {
    const duplicate = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
      clientVersion: "6",
      code: "P2002",
      meta: { target: ["emailHash"] },
    });
    const { create, db } = makeDb();
    create.mockRejectedValue(duplicate);

    await expect(
      bannedEmailService.create(db, { email: "spam@example.com" }),
    ).rejects.toMatchObject({ code: "CONFLICT", message: "This email is already blocked" });
    expect(logMock.warn).not.toHaveBeenCalled();
  });

  it("maps an unexpected Prisma failure to NOT_FOUND without revoking anything", async () => {
    const { create, db } = makeDb();
    create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Record not found", {
        clientVersion: "6",
        code: "P2025",
      }),
    );

    await expect(
      bannedEmailService.create(db, { email: "spam@example.com" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND", message: "Banned email not found" });
    expect(deleteUserSessionsMock).not.toHaveBeenCalled();
  });
});

describe("bannedEmailService.remove", () => {
  it("deletes the row by id and reports success", async () => {
    const remove = vi.fn().mockResolvedValue({ id: "banned-1" });
    const db = { bannedEmail: { delete: remove } } as never;

    await expect(bannedEmailService.remove(db, "banned-1")).resolves.toStrictEqual({
      success: true,
    });
    expect(remove).toHaveBeenCalledWith({ where: { id: "banned-1" } });
  });

  it("reports a missing row as NOT_FOUND rather than surfacing a raw Prisma code", async () => {
    const missing = new Prisma.PrismaClientKnownRequestError("Record to delete does not exist", {
      clientVersion: "6",
      code: "P2025",
    });
    const db = { bannedEmail: { delete: vi.fn().mockRejectedValue(missing) } } as never;

    await expect(bannedEmailService.remove(db, "missing")).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Banned email not found",
    });
  });
});
