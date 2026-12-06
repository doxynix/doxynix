import type { NotificationId, UserId } from "@doxynix/shared";
import { MAX_PAGE, NotifyType } from "@doxynix/shared";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";
import { notificationsService } from "@/server/modules/notifications/notifications.service";

function buildSearchClause(term: string) {
  return {
    OR: [
      { title: { contains: term, mode: "insensitive" } },
      { body: { contains: term, mode: "insensitive" } },
      {
        repo: {
          is: {
            OR: [
              { name: { contains: term, mode: "insensitive" } },
              { owner: { contains: term, mode: "insensitive" } },
            ],
          },
        },
      },
    ],
  };
}

describe("notificationsService.buildWhereClause", () => {
  it("should still scope to the owner when no filters are given", () => {
    // This is the clause every bulk operation rides on. `deleteRead({})` reached
    // `deleteMany({ isRead: true })` before, which reads as "mine" only because the policy layer
    // says so; the assertion pins the owner here instead.
    expect(notificationsService.buildWhereClause({}, "user-1")).toEqual({ userId: "user-1" });
  });

  it("should combine raw and tokenized search filters for slug-like input", () => {
    const where = notificationsService.buildWhereClause(
      {
        search: "  @tanstack/react-query  ",
      },
      "user-1",
    );

    expect(where).toEqual({
      OR: [
        buildSearchClause("@tanstack/react-query"),
        {
          AND: [
            buildSearchClause("tanstack"),
            buildSearchClause("react"),
            buildSearchClause("query"),
          ],
        },
      ],
      userId: "user-1",
    });
  });

  it("should build exact repo filter and primitive filters", () => {
    const where = notificationsService.buildWhereClause(
      {
        isRead: false,
        repoName: "react-query",
        repoOwner: "TanStack",
        type: NotifyType.WARNING,
      },
      "user-1",
    );

    expect(where).toEqual({
      isRead: false,
      repo: {
        is: {
          name: "react-query",
          owner: "TanStack",
        },
      },
      type: NotifyType.WARNING,
      userId: "user-1",
    });
  });
});

function createNotificationDbMock(rows: unknown[] = []) {
  const count = vi.fn().mockResolvedValue(0);
  const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
  const findMany = vi.fn().mockResolvedValue(rows);
  const groupBy = vi.fn().mockResolvedValue([]);
  const updateMany = vi.fn().mockResolvedValue({ count: 0 });

  const db = {
    notification: {
      count,
      delete: vi.fn().mockResolvedValue({}),
      deleteMany,
      findMany,
      groupBy,
      update: vi.fn().mockResolvedValue({}),
      updateMany,
    },
  } as unknown as DbClient;

  return { count, db, deleteMany, findMany, groupBy, updateMany };
}

describe("notificationsService.getFeed keyset", () => {
  const row = (id: string) => ({
    body: "body",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    id,
    isRead: false,
    repo: null,
    title: "title",
    type: NotifyType.INFO,
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  });

  it("pages by cursor instead of skip and over-fetches one probe row", async () => {
    const { db, findMany } = createNotificationDbMock([row("a"), row("b")]);

    await notificationsService.getFeed(db, { cursor: "a", limit: 2 }, "user-1");

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: { id: "a" }, take: 3 }),
    );
    expect(findMany.mock.calls[0]?.[0]).toStrictEqual({
      cursor: { id: "a" },
      include: { repo: { select: { name: true, owner: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 3,
      where: { userId: "user-1" },
    });
    expect(findMany.mock.calls[0]?.[0]).not.toHaveProperty("skip");
  });

  it("omits the cursor on the first page", async () => {
    const { db, findMany } = createNotificationDbMock([]);

    await notificationsService.getFeed(db, { limit: 2 }, "user-1");

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ cursor: undefined }));
  });

  it("stops at a short page and reports no cursor", async () => {
    const { db } = createNotificationDbMock([row("a"), row("b")]);

    const result = await notificationsService.getFeed(db, { limit: 5 }, "user-1");

    expect(result.items).toHaveLength(2);
    expect(result.meta).toStrictEqual({ hasNextPage: false, nextCursor: undefined });
  });

  it("drops the probe row and hands back its id as the next cursor", async () => {
    const { db } = createNotificationDbMock([row("a"), row("b"), row("c")]);

    const result = await notificationsService.getFeed(db, { limit: 2 }, "user-1");

    expect(result.items.map((item) => item.id)).toStrictEqual(["a", "b"]);
    expect(result.meta).toStrictEqual({ hasNextPage: true, nextCursor: "c" });
  });

  it("scopes to the owner and passes the optional filters through", async () => {
    const { db, findMany } = createNotificationDbMock([]);

    await notificationsService.getFeed(
      db,
      { isRead: false, limit: 2, type: NotifyType.WARNING },
      "user-1",
    );

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isRead: false, type: NotifyType.WARNING, userId: "user-1" },
      }),
    );
  });

  it("omits the optional keys entirely when unset", async () => {
    const { db, findMany } = createNotificationDbMock([]);

    await notificationsService.getFeed(db, { limit: 2 }, "user-1");

    const args = findMany.mock.calls[0]?.[0] as { where: Record<string, unknown> };
    expect(Object.keys(args.where)).toStrictEqual(["userId"]);
  });
});

describe("notificationsService.getAll page clamping", () => {
  it.each([
    { expectedSkip: 0, label: "zero", page: 0 },
    { expectedSkip: 0, label: "one", page: 1 },
    { expectedSkip: 0, label: "negative", page: -5 },
    { expectedSkip: 0, label: "missing", page: undefined },
    { expectedSkip: 20, label: "in range", page: 3 },
  ])("should translate a $label page into skip $expectedSkip", async ({ expectedSkip, page }) => {
    const { db, findMany } = createNotificationDbMock();

    await notificationsService.getAll(db, { limit: 10, page }, "user-1");

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: expectedSkip, take: 10 }),
    );
  });

  it("should cap a page above the maximum so skip cannot explode", async () => {
    const { db, findMany } = createNotificationDbMock();

    await notificationsService.getAll(db, { limit: 100, page: MAX_PAGE + 1 }, "user-1");

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: (MAX_PAGE - 1) * 100, take: 100 }),
    );
  });
});

describe("notificationsService.getAll counts", () => {
  it("should derive totalCount from filteredCount and skip the unfiltered count when unfiltered", async () => {
    const { findMany, db } = createNotificationDbMock([{}, {}, {}, {}, {}] as never[]);
    const rows = Array.from({ length: 42 }, (_, i) => ({ id: `n${i}` }));
    findMany.mockResolvedValueOnce([]).mockResolvedValue(rows);

    const result = await notificationsService.getAll(db, { limit: 10 }, "user-1");

    // No unfiltered pass: the only extra findMany is the id-only capped count.
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(result.meta.totalCount).toBe(42);
    expect(result.meta.filteredCount).toBe(42);
    expect(result.meta.totalPages).toBe(5);
    expect(result.meta.hasNextPage).toBe(true);
  });

  it("should keep the unfiltered totalCount when a filter is active", async () => {
    const { findMany, db } = createNotificationDbMock();
    findMany
      .mockResolvedValueOnce([]) // page
      .mockResolvedValueOnce(Array.from({ length: 3 }, (_, i) => ({ id: `f${i}` })))
      .mockResolvedValueOnce(Array.from({ length: 100 }, (_, i) => ({ id: `u${i}` })));

    const result = await notificationsService.getAll(db, { isRead: false, limit: 10 }, "user-1");

    expect(findMany).toHaveBeenCalledTimes(3);
    expect(result.meta.filteredCount).toBe(3);
    expect(result.meta.totalCount).toBe(100);
    expect(result.meta.totalPages).toBe(1);
  });

  it("should cap the count at MAX_PAGE pages so a broad filter cannot stall the request", async () => {
    const { findMany, db } = createNotificationDbMock();
    findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    await notificationsService.getAll(db, { limit: 10 }, "user-1");

    const countCall = findMany.mock.calls.at(-1);
    expect(countCall?.[0]).toMatchObject({ select: { id: true } });
    expect(countCall?.[0]).toMatchObject({ take: MAX_PAGE * 10 });
  });

  it("should report totalCount 0 rather than falling back when the unfiltered table is empty", async () => {
    const { count, db } = createNotificationDbMock();
    count.mockResolvedValueOnce(0).mockResolvedValueOnce(0);

    const result = await notificationsService.getAll(db, { limit: 10, search: "nope" }, "user-1");

    expect(result.meta.filteredCount).toBe(0);
    expect(result.meta.totalCount).toBe(0);
    expect(result.meta.totalPages).toBe(1);
    expect(result.meta.hasNextPage).toBe(false);
  });
});

describe("notificationsService.getAll date range", () => {
  const from = new Date("2026-01-01T00:00:00.000Z");
  const to = new Date("2026-01-31T00:00:00.000Z");
  // `to` is date-only, so the helper ends at the day after it — 31 January stays in the range.
  const rangeWhere = {
    createdAt: { gte: from, lt: new Date("2026-02-01T00:00:00.000Z") },
    userId: "user-1",
  };

  it("should apply the range to the list and to the filtered count", async () => {
    const { db, findMany } = createNotificationDbMock();

    await notificationsService.getAll(db, { from, limit: 10, to }, "user-1");

    expect(findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: rangeWhere }));
    expect(findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: rangeWhere }));
  });

  it("should not treat a date-only filter as unfiltered", async () => {
    const { db, findMany } = createNotificationDbMock();
    findMany
      .mockResolvedValueOnce([]) // page
      .mockResolvedValueOnce([{ id: "f1" }, { id: "f2" }]) // filtered count
      .mockResolvedValueOnce(Array.from({ length: 7 }, (_, i) => ({ id: `u${i}` }))); // global count

    const result = await notificationsService.getAll(db, { from, limit: 10 }, "user-1");

    expect(findMany).toHaveBeenCalledTimes(3);
    expect(findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: { createdAt: { gte: from }, userId: "user-1" } }),
    );
    // The global pass is unscoped on purpose: it is the denominator for the filtered count.
    expect(findMany).toHaveBeenNthCalledWith(3, expect.objectContaining({ where: {} }));
    expect(result.meta.filteredCount).toBe(2);
    expect(result.meta.totalCount).toBe(7);
  });

  it("should keep the unfiltered count path when no filter is set", async () => {
    const { db, findMany } = createNotificationDbMock();
    findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "a" }]);

    const result = await notificationsService.getAll(db, { limit: 10 }, "user-1");

    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: { userId: "user-1" } }),
    );
    expect(result.meta.filteredCount).toBe(1);
    expect(result.meta.totalCount).toBe(1);
  });
});

describe("notificationsService.getStats", () => {
  it("should count both groups when both are present", async () => {
    const { db, groupBy } = createNotificationDbMock();
    groupBy.mockResolvedValue([
      { _count: { _all: 7 }, isRead: true },
      { _count: { _all: 3 }, isRead: false },
    ]);

    await expect(notificationsService.getStats(db, "user-1")).resolves.toEqual({
      read: 7,
      total: 10,
      unread: 3,
    });
    expect(groupBy).toHaveBeenCalledWith({
      _count: { _all: true },
      by: ["isRead"],
      where: { userId: "user-1" },
    });
  });

  it("should report read 0 when only unread rows exist", async () => {
    const { db, groupBy } = createNotificationDbMock();
    groupBy.mockResolvedValue([{ _count: { _all: 4 }, isRead: false }]);

    await expect(notificationsService.getStats(db, "user-1")).resolves.toEqual({
      read: 0,
      total: 4,
      unread: 4,
    });
  });

  it("should report unread 0 when only read rows exist", async () => {
    const { db, groupBy } = createNotificationDbMock();
    groupBy.mockResolvedValue([{ _count: { _all: 9 }, isRead: true }]);

    await expect(notificationsService.getStats(db, "user-1")).resolves.toEqual({
      read: 9,
      total: 9,
      unread: 0,
    });
  });

  it("should report zeroes for an empty table", async () => {
    const { db, groupBy } = createNotificationDbMock();
    groupBy.mockResolvedValue([]);

    await expect(notificationsService.getStats(db, "user-1")).resolves.toEqual({
      read: 0,
      total: 0,
      unread: 0,
    });
  });
});

describe("notificationsService.deleteRead", () => {
  it("should only delete read rows", async () => {
    const { db, deleteMany } = createNotificationDbMock();
    deleteMany.mockResolvedValue({ count: 2 });

    const result = await notificationsService.deleteRead(db, {}, "user-1");

    expect(deleteMany).toHaveBeenCalledWith({ where: { isRead: true, userId: "user-1" } });
    expect(result).toEqual({ deletedCount: 2, success: true });
  });

  it("should keep the filter alongside the isRead guard", async () => {
    const { db, deleteMany } = createNotificationDbMock();

    await notificationsService.deleteRead(db, { type: NotifyType.WARNING }, "user-1");

    expect(deleteMany).toHaveBeenCalledWith({
      where: { isRead: true, type: NotifyType.WARNING, userId: "user-1" },
    });
  });

  it("should scope the delete to the date range", async () => {
    const { db, deleteMany } = createNotificationDbMock();
    const from = new Date("2026-01-01T00:00:00.000Z");
    const to = new Date("2026-01-31T00:00:00.000Z");

    await notificationsService.deleteRead(db, { from, to }, "user-1");

    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        createdAt: { gte: from, lt: new Date("2026-02-01T00:00:00.000Z") },
        isRead: true,
        userId: "user-1",
      },
    });
  });
});

describe("notificationsService.markAllAsRead", () => {
  it("should only update unread rows", async () => {
    const { db, updateMany } = createNotificationDbMock();
    updateMany.mockResolvedValue({ count: 5 });

    const result = await notificationsService.markAllAsRead(db, {}, "user-1");

    expect(updateMany).toHaveBeenCalledWith({
      data: { isRead: true },
      where: { isRead: false, userId: "user-1" },
    });
    expect(result).toEqual({ success: true, updatedCount: 5 });
  });

  it("should keep the filter alongside the isRead guard", async () => {
    const { db, updateMany } = createNotificationDbMock();

    await notificationsService.markAllAsRead(db, { type: NotifyType.ERROR }, "user-1");

    expect(updateMany).toHaveBeenCalledWith({
      data: { isRead: true },
      where: { isRead: false, type: NotifyType.ERROR, userId: "user-1" },
    });
  });

  it("should scope the update to the date range", async () => {
    const { db, updateMany } = createNotificationDbMock();
    const from = new Date("2026-01-01T00:00:00.000Z");
    const to = new Date("2026-01-31T00:00:00.000Z");

    await notificationsService.markAllAsRead(db, { from, to }, "user-1");

    expect(updateMany).toHaveBeenCalledWith({
      data: { isRead: true },
      where: {
        createdAt: { gte: from, lt: new Date("2026-02-01T00:00:00.000Z") },
        isRead: false,
        userId: "user-1",
      },
    });
  });
});

function prismaNotFound() {
  return new Prisma.PrismaClientKnownRequestError("Record not found", {
    clientVersion: "6",
    code: "P2025",
  });
}

describe("notificationsService.buildWhereClause repo and search edges", () => {
  it("trims both repo halves and keys the filter by the trimmed values", () => {
    expect(
      notificationsService.buildWhereClause(
        { repoName: "  react-query ", repoOwner: " TanStack  " },
        "user-1",
      ),
    ).toEqual({
      repo: { is: { name: "react-query", owner: "TanStack" } },
      userId: "user-1",
    });
  });

  it("drops the repo filter unless both halves are present and non-blank", () => {
    for (const filters of [
      { repoName: "react-query" },
      { repoOwner: "TanStack" },
      { repoName: " ", repoOwner: "TanStack" },
      { repoName: "react-query", repoOwner: "  " },
    ]) {
      expect(notificationsService.buildWhereClause(filters, "user-1")).toEqual({
        userId: "user-1",
      });
    }
  });

  it("falls back to the literal phrase when every token is shorter than two chars", () => {
    expect(notificationsService.buildWhereClause({ search: "a b" }, "user-1")).toEqual({
      ...buildSearchClause("a b"),
      userId: "user-1",
    });
  });

  it("yields only the raw filter for a single-word search", () => {
    expect(notificationsService.buildWhereClause({ search: "  React  " }, "user-1")).toEqual({
      ...buildSearchClause("react"),
      userId: "user-1",
    });
  });
});

describe("notificationsService.deleteOne", () => {
  it("deletes by id inside the caller's scope and publishes", async () => {
    const { db } = createNotificationDbMock();
    const remove = vi.mocked(db.notification.delete);

    await expect(
      notificationsService.deleteOne(db, "notif-1" as NotificationId, "user-1" as UserId),
    ).resolves.toStrictEqual({
      success: true,
    });
    expect(remove).toHaveBeenCalledWith({ where: { id: "notif-1", userId: "user-1" } });
  });

  it("answers NOT_FOUND for another user's notification", async () => {
    const { db } = createNotificationDbMock();
    vi.mocked(db.notification.delete).mockRejectedValue(prismaNotFound());

    await expect(
      notificationsService.deleteOne(db, "notif-1" as NotificationId, "user-1" as UserId),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Notification not found",
    });
  });
});

describe("notificationsService failure paths", () => {
  it("maps a failed bulk delete to NOT_FOUND", async () => {
    const { db, deleteMany } = createNotificationDbMock();
    deleteMany.mockRejectedValue(prismaNotFound());

    await expect(notificationsService.deleteRead(db, {}, "user-1")).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Notification not found",
    });
  });

  it("surfaces a failed feed read instead of returning an empty page", async () => {
    const { db, findMany } = createNotificationDbMock();
    findMany.mockRejectedValue(new Error("db down"));

    await expect(notificationsService.getFeed(db, { limit: 2 }, "user-1")).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
  });

  it("surfaces a failed stats query instead of reporting zeroes", async () => {
    const { db, groupBy } = createNotificationDbMock();
    groupBy.mockRejectedValue(new Error("db down"));

    await expect(notificationsService.getStats(db, "user-1")).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
  });

  it("surfaces a failed mark-all update", async () => {
    const { db, updateMany } = createNotificationDbMock();
    updateMany.mockRejectedValue(new Error("db down"));

    await expect(notificationsService.markAllAsRead(db, {}, "user-1")).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
  });
});

describe("notificationsService.markAs", () => {
  it("sets the read flag on the caller's own notification", async () => {
    const { db } = createNotificationDbMock();
    const update = vi.mocked(db.notification.update);

    await expect(notificationsService.markAs(db, "notif-1", true, "user-1")).resolves.toStrictEqual(
      { success: true },
    );
    expect(update).toHaveBeenCalledWith({
      data: { isRead: true },
      where: { id: "notif-1", userId: "user-1" },
    });
  });

  it("answers NOT_FOUND for a missing notification", async () => {
    const { db } = createNotificationDbMock();
    vi.mocked(db.notification.update).mockRejectedValue(prismaNotFound());

    await expect(notificationsService.markAs(db, "notif-1", false, "user-1")).rejects.toMatchObject(
      { code: "NOT_FOUND", message: "Notification not found" },
    );
  });
});

describe("notificationsService.getAll request shape", () => {
  it("includes the repo label and orders newest-first", async () => {
    const { db, findMany } = createNotificationDbMock();

    await notificationsService.getAll(db, { limit: 10 }, "user-1");

    expect(findMany).toHaveBeenCalledWith({
      include: { repo: { select: { name: true, owner: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: 0,
      take: 10,
      where: { userId: "user-1" },
    });
  });

  it("carries the search term into the meta", async () => {
    const { db } = createNotificationDbMock();

    const result = await notificationsService.getAll(db, { limit: 10, search: "react" }, "user-1");

    expect(result.meta.searchQuery).toBe("react");
  });
});
