import { describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";
import { auditService } from "@/server/modules/audit-logs/audit.service";

const highlightMock = vi.hoisted(() => vi.fn());

vi.mock("@/shared/lib/shiki", () => ({ highlightCode: highlightMock }));

function createAuditDbMock(rows: unknown[] = []) {
  const findMany = vi.fn().mockResolvedValue(rows);
  const db = { auditLog: { findMany } } as unknown as DbClient;

  return { db, findMany };
}

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
function makeAuditLog(id: string) {
  return {
    createdAt: new Date("2025-03-01T10:00:00Z"),
    id,
    ip: null,
    model: "Repo",
    operation: "create",
    payload: {},
    requestId: "req-1",
    userAgent: "vitest",
    userId: USER_ID,
  };
}

describe("auditService.getActivityLogs pagination", () => {
  it("should order by createdAt desc with an id tiebreaker", async () => {
    const { db, findMany } = createAuditDbMock();

    await auditService.getActivityLogs(db, USER_ID, { limit: 20 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
    );
  });

  it("should scope the page to the calling user and the business models", async () => {
    const { db, findMany } = createAuditDbMock();

    await auditService.getActivityLogs(db, USER_ID, { limit: 20 });

    const [args] = findMany.mock.calls[0] as [
      { where: { model: { in: string[] }; userId: string } },
    ];
    expect(args.where.userId).toBe(USER_ID);
    expect(args.where.model.in).toEqual(expect.arrayContaining(["Repo", "User", "ApiKey"]));
    expect(args.where.model.in).not.toContain("Session");
  });

  it("should keep the id cursor and take limit + 1", async () => {
    const { db, findMany } = createAuditDbMock();

    await auditService.getActivityLogs(db, USER_ID, {
      cursor: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
      limit: 20,
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        cursor: { id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b" },
        take: 21,
      }),
    );
  });

  it("should omit the cursor on the first page", async () => {
    const { db, findMany } = createAuditDbMock();

    await auditService.getActivityLogs(db, USER_ID, { limit: 20 });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ cursor: undefined }));
  });

  it("should return no nextCursor when the page is not full", async () => {
    const { db } = createAuditDbMock([makeAuditLog("a"), makeAuditLog("b")]);

    const result = await auditService.getActivityLogs(db, USER_ID, { limit: 20 });

    expect(result.items).toHaveLength(2);
    expect(result.meta.hasNextPage).toBe(false);
    expect(result.meta.nextCursor).toBeUndefined();
  });

  it("should emit the extra row id as the nextCursor on a full page", async () => {
    const { db } = createAuditDbMock([makeAuditLog("a"), makeAuditLog("b"), makeAuditLog("c")]);

    const result = await auditService.getActivityLogs(db, USER_ID, { limit: 2 });

    expect(result.items).toHaveLength(2);
    expect(result.meta.hasNextPage).toBe(true);
    expect(result.meta.nextCursor).toBe("c");
  });

  it("maps every returned row through the audit DTO", async () => {
    const { db } = createAuditDbMock([makeAuditLog("a")]);

    const result = await auditService.getActivityLogs(db, USER_ID, { limit: 20 });

    expect(result.items[0]).toMatchObject({ id: "a", requestId: "req-1" });
  });
});

describe("auditService.getLogPayloadHtml", () => {
  it("scopes the read to the caller and highlights the sanitized payload", async () => {
    highlightMock.mockResolvedValue("<pre>highlighted</pre>");
    const findUnique = vi.fn().mockResolvedValue({
      payload: { id: "internal-row-id", name: "Alice" },
    });
    const db = { auditLog: { findUnique } } as unknown as DbClient;

    await expect(auditService.getLogPayloadHtml(db, USER_ID, "log-1")).resolves.toBe(
      "<pre>highlighted</pre>",
    );

    expect(findUnique).toHaveBeenCalledWith({
      select: { payload: true },
      where: { id: "log-1", userId: USER_ID },
    });
    const [source, language, theme, cacheKey] = highlightMock.mock.calls[0] as string[];
    expect(source).toContain('"name": "Alice"');
    expect(source).not.toContain("internal-row-id");
    expect([language, theme, cacheKey]).toStrictEqual(["json", "dark", "log-1"]);
  });

  it("answers NOT_FOUND for another user's log without leaking its payload", async () => {
    const db = { auditLog: { findUnique: vi.fn().mockResolvedValue(null) } } as unknown as DbClient;

    await expect(auditService.getLogPayloadHtml(db, USER_ID, "log-1")).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Audit log not found",
    });
    expect(highlightMock).not.toHaveBeenCalled();
  });
});
