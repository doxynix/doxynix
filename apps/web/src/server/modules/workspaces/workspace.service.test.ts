import { createHash } from "node:crypto";

import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { APP_URL } from "@/shared/config/env.client";

import { prisma } from "@/server/core/db";
import { getNormalizedHash } from "@/server/utils/hash";

import { workspaceService } from "./workspace.service";

const prismaMock = vi.hoisted(() => ({
  $queryRawTyped: vi.fn(),
  $transaction: vi.fn(),
  user: { findUnique: vi.fn() },
  workspace: { findUnique: vi.fn() },
  workspaceInvite: { create: vi.fn(), findUnique: vi.fn() },
  workspaceMember: { create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
}));
const resolveWorkspaceMock = vi.hoisted(() => vi.fn());
const sendInviteMock = vi.hoisted(() => vi.fn());
const seatSyncMock = vi.hoisted(() => vi.fn());
const issueMock = vi.hoisted(() => vi.fn());
const logMock = vi.hoisted(() => ({
  debug: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/server/core/db", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;

  return { ...actual, prisma: prismaMock };
});
vi.mock("@/server/core/workspaces/resolve-workspace", () => ({
  resolveWorkspace: resolveWorkspaceMock,
}));
vi.mock("@/server/core/workspaces/send-workspace-invite", () => ({
  sendWorkspaceInviteEmail: sendInviteMock,
}));
vi.mock("@/server/core/billing/seat-sync", () => ({ syncWorkspaceSeats: seatSyncMock }));
vi.mock("@/server/core/billing/issue", () => ({ upsertBillingIssue: issueMock }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: logMock }));

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn(prismaMock),
  );
  prismaMock.$queryRawTyped.mockResolvedValue([{ ok: true }]);
  prismaMock.workspaceInvite.create.mockResolvedValue({});
  seatSyncMock.mockResolvedValue({ quantity: 1, synced: true });
  issueMock.mockResolvedValue(undefined);
  sendInviteMock.mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

function prismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError(`prisma ${code}`, {
    clientVersion: "6.0.0",
    code,
  });
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function invite(overrides: Record<string, unknown> = {}) {
  return {
    acceptedAt: null,
    emailHash: null,
    expiresAt: new Date(Date.now() + 86_400_000),
    id: "invite-1",
    tokenHash: hashToken("raw-token"),
    workspaceId: WORKSPACE_ID,
    ...overrides,
  };
}

function paidWorkspace() {
  return workspace({ entitlement: entitlement({ planCode: "PRO", seatLimit: 3 }) });
}

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";
const MEMBER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a60";

// Emulates the Prisma transaction client over the same mocks: addMember takes an advisory lock
// and mutates inside $transaction, so the fake client must expose both methods.
function withTransaction<T extends object>(db: T): never {
  const client = {
    ...db,
    $queryRawTyped: vi.fn().mockResolvedValue([]),
  };

  return {
    ...client,
    $transaction: vi.fn(async (fn: (tx: typeof client) => unknown) => fn(client)),
  } as never;
}

function entitlement(overrides: Record<string, unknown> = {}) {
  return {
    accessState: "ACTIVE",
    aiTokensPerMonth: 1_000_000,
    analysesPerMonth: 20,
    autoResync: false,
    createdAt: new Date("2026-01-01"),
    historyDays: 7,
    id: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5f",
    planCode: "HOBBY",
    privateReposAllowed: false,
    prReviews: false,
    reposLimit: null,
    seatLimit: 1,
    updatedAt: new Date("2026-01-01"),
    workspaceId: WORKSPACE_ID,
    ...overrides,
  };
}

function workspace(overrides: Record<string, unknown> = {}) {
  return {
    createdAt: new Date("2026-01-01"),
    entitlement: entitlement(),
    id: WORKSPACE_ID,
    name: "Alice workspace",
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  };
}

describe("workspaceService.addMember", () => {
  it("refuses a HOBBY workspace with the upgrade code the UI can route on", async () => {
    const db = {
      workspace: { findUnique: vi.fn().mockResolvedValue(workspace()) },
    } as never;

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com"),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: "UPGRADE_REQUIRED" });
  });

  it("adds an existing user to a PRO workspace as a member", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: USER_ID,
      image: null,
      name: "Bob",
    } as never);
    const create = vi.fn().mockResolvedValue({
      id: MEMBER_ID,
      role: "MEMBER",
      user: { id: USER_ID, name: "Bob" },
      userId: USER_ID,
    });
    const db = withTransaction({
      user: { findUnique: vi.fn().mockResolvedValue({ id: USER_ID }) },
      workspace: {
        findUnique: vi
          .fn()
          .mockResolvedValue(
            workspace({ entitlement: entitlement({ planCode: "PRO", seatLimit: 2 }) }),
          ),
      },
      workspaceMember: {
        count: vi.fn().mockResolvedValue(1),
        create,
        findUnique: vi.fn().mockResolvedValue(null),
      },
    });

    const member = await workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com");

    expect(member.role).toBe("MEMBER");
    expect(member.user).toStrictEqual({ id: USER_ID, image: null, name: "Bob" });
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      select: { id: true, image: true, name: true },
      where: { emailHash: getNormalizedHash("bob@test.com") },
    });
    expect(create.mock.calls[0]?.[0]).toStrictEqual({
      data: { role: "MEMBER", userId: USER_ID, workspaceId: WORKSPACE_ID },
      select: { id: true, role: true, userId: true },
    });
    expect(seatSyncMock).toHaveBeenCalledWith({
      requestId: MEMBER_ID,
      workspaceId: WORKSPACE_ID,
    });
  });

  it("keeps the committed membership and records an issue when Stripe rejects the seat sync", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: USER_ID,
      image: null,
      name: "Bob",
    } as never);
    seatSyncMock.mockRejectedValueOnce(new Error("stripe unavailable"));
    const db = withTransaction({
      user: { findUnique: vi.fn().mockResolvedValue({ id: USER_ID }) },
      workspace: {
        findUnique: vi
          .fn()
          .mockResolvedValue(
            workspace({ entitlement: entitlement({ planCode: "PRO", seatLimit: 2 }) }),
          ),
      },
      workspaceMember: {
        count: vi.fn().mockResolvedValue(1),
        create: vi.fn().mockResolvedValue({ id: MEMBER_ID, role: "MEMBER", userId: USER_ID }),
        findUnique: vi.fn().mockResolvedValue(null),
      },
    });

    const member = await workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com");

    expect(member.role).toBe("MEMBER");
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "workspace.seat_sync_failed",
        requestId: MEMBER_ID,
        workspaceId: WORKSPACE_ID,
      }),
    );
    expect(issueMock).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        dedupeKey: `seat_sync_failed:${WORKSPACE_ID}`,
        details: { error: "stripe unavailable", requestId: MEMBER_ID },
        kind: "SEAT_SYNC_FAILED",
        severity: "WARNING",
        source: "workspace",
        workspaceId: WORKSPACE_ID,
      }),
    );
  });

  it("adds a member past the configured seat limit and asks seat-sync to reconcile", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: USER_ID,
      image: null,
      name: "Bob",
    } as never);
    const create = vi.fn().mockResolvedValue({
      id: MEMBER_ID,
      role: "MEMBER",
      userId: USER_ID,
    });
    const db = withTransaction({
      user: { findUnique: vi.fn().mockResolvedValue({ id: USER_ID }) },
      workspace: {
        findUnique: vi
          .fn()
          .mockResolvedValue(
            workspace({ entitlement: entitlement({ planCode: "PRO", seatLimit: 1 }) }),
          ),
      },
      workspaceMember: {
        count: vi.fn().mockResolvedValue(1),
        create,
        findUnique: vi.fn().mockResolvedValue(null),
      },
    });

    const member = await workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com");

    expect(member.role).toBe("MEMBER");
    expect(seatSyncMock).toHaveBeenCalledWith({
      requestId: MEMBER_ID,
      workspaceId: WORKSPACE_ID,
    });
  });

  it("refuses to add a seat while the subscription is not ACTIVE", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: USER_ID,
      image: null,
      name: "Bob",
    } as never);
    const db = withTransaction({
      user: { findUnique: vi.fn().mockResolvedValue({ id: USER_ID }) },
      workspace: {
        findUnique: vi.fn().mockResolvedValue(
          workspace({
            entitlement: entitlement({
              accessState: "REVIEW",
              planCode: "PRO",
              seatLimit: 3,
            }),
          }),
        ),
      },
      workspaceMember: {
        count: vi.fn().mockResolvedValue(1),
        findUnique: vi.fn().mockResolvedValue(null),
      },
    });

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com"),
    ).rejects.toMatchObject({ code: "PAYMENT_REQUIRED", message: "PAYMENT_REQUIRED" });
  });

  it("refuses to raise seats during grace", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: USER_ID,
      image: null,
      name: "Bob",
    } as never);
    const db = withTransaction({
      user: { findUnique: vi.fn().mockResolvedValue({ id: USER_ID }) },
      workspace: {
        findUnique: vi.fn().mockResolvedValue(
          workspace({
            entitlement: entitlement({
              accessState: "GRACE",
              graceEndsAt: new Date(Date.now() + 86_400_000),
              planCode: "PRO",
              seatLimit: 3,
            }),
          }),
        ),
      },
      workspaceMember: {
        count: vi.fn().mockResolvedValue(1),
        create: vi.fn(),
        findUnique: vi.fn().mockResolvedValue(null),
      },
    });

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com"),
    ).rejects.toMatchObject({ code: "PAYMENT_REQUIRED", message: "PAYMENT_REQUIRED" });
    expect(seatSyncMock).not.toHaveBeenCalled();
  });

  it("refuses grace whose deadline has already passed", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: USER_ID,
      image: null,
      name: "Bob",
    } as never);
    const db = withTransaction({
      user: { findUnique: vi.fn().mockResolvedValue({ id: USER_ID }) },
      workspace: {
        findUnique: vi.fn().mockResolvedValue(
          workspace({
            entitlement: entitlement({
              accessState: "GRACE",
              graceEndsAt: new Date(Date.now() - 1000),
              planCode: "PRO",
              seatLimit: 3,
            }),
          }),
        ),
      },
      workspaceMember: {
        count: vi.fn().mockResolvedValue(1),
        findUnique: vi.fn().mockResolvedValue(null),
      },
    });

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com"),
    ).rejects.toMatchObject({ code: "PAYMENT_REQUIRED", message: "PAYMENT_REQUIRED" });
  });
});

describe("workspaceService.removeMember", () => {
  it("refuses to delete the last OWNER", async () => {
    const remove = vi.fn();
    const tx = {
      workspaceMember: {
        delete: remove,
        findMany: vi.fn().mockResolvedValue([{ role: "OWNER", userId: USER_ID }]),
      },
    };
    const db = {
      $transaction: vi.fn(async (body: (client: unknown) => unknown) => body(tx)),
    } as never;

    await expect(workspaceService.removeMember(db, WORKSPACE_ID, USER_ID)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "LAST_OWNER",
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it("removes an owner when another owner remains", async () => {
    const remove = vi.fn().mockResolvedValue({ id: "member_removed" });
    const tx = {
      workspaceMember: {
        delete: remove,
        findMany: vi.fn().mockResolvedValue([
          { id: "member_removed", role: "OWNER", userId: USER_ID },
          {
            id: "member_other_owner",
            role: "OWNER",
            userId: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61",
          },
        ]),
      },
    };
    const db = {
      $transaction: vi.fn(async (body: (client: unknown) => unknown) => body(tx)),
    } as never;

    await workspaceService.removeMember(db, WORKSPACE_ID, USER_ID);

    expect(remove).toHaveBeenCalledWith({
      select: { id: true },
      where: { workspaceId_userId: { userId: USER_ID, workspaceId: WORKSPACE_ID } },
    });
    expect(seatSyncMock).toHaveBeenCalledWith({
      requestId: "remove:member_removed",
      workspaceId: WORKSPACE_ID,
    });
  });
});

describe("workspaceService.listMembers", () => {
  const PAGE = { limit: 2 };

  function memberRow(overrides: Record<string, unknown> = {}) {
    return {
      id: MEMBER_ID,
      role: "MEMBER",
      user: { id: USER_ID, image: null, name: "Bob" },
      userId: USER_ID,
      ...overrides,
    };
  }

  function membersDb(rows: unknown[], counts = { owners: 1, total: 1 }) {
    const findMany = vi.fn().mockResolvedValue(rows);
    const count = vi.fn(async (args: { where: { role?: string } }) =>
      args.where.role === "OWNER" ? counts.owners : counts.total,
    );

    return { count, db: { workspaceMember: { count, findMany } } as never, findMany };
  }

  it("reads one probe row past the oldest-first page", async () => {
    const { db, findMany } = membersDb([
      memberRow({ id: "member-1" }),
      memberRow({ id: "member-2" }),
      memberRow({ id: "probe" }),
    ]);

    const result = await workspaceService.listMembers(db, WORKSPACE_ID, PAGE);

    expect(result.items.map((member) => member.id)).toStrictEqual(["member-1", "member-2"]);
    expect(result.meta).toStrictEqual({ hasNextPage: true, nextCursor: "probe" });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        cursor: undefined,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          role: true,
          user: { select: { id: true, image: true, name: true } },
          userId: true,
        },
        take: 3,
        where: { workspaceId: WORKSPACE_ID },
      }),
    );
  });

  it("keysets past the cursor id", async () => {
    const { db, findMany } = membersDb([memberRow({ id: "member-3" })]);

    await workspaceService.listMembers(db, WORKSPACE_ID, { cursor: MEMBER_ID, limit: 2 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: { id: MEMBER_ID }, take: 3 }),
    );
  });

  it("counts owners and members in SQL so the counts survive paging", async () => {
    const { count, db } = membersDb([memberRow()], { owners: 2, total: 7 });

    const result = await workspaceService.listMembers(db, WORKSPACE_ID, PAGE);

    expect(result.ownerCount).toBe(2);
    expect(result.total).toBe(7);
    expect(count).toHaveBeenCalledWith({ where: { role: "OWNER", workspaceId: WORKSPACE_ID } });
    expect(count).toHaveBeenCalledWith({ where: { workspaceId: WORKSPACE_ID } });
    expect(count).toHaveBeenCalledTimes(2);
  });

  it("reports the last page without a cursor when the probe row is missing", async () => {
    const { db } = membersDb([memberRow()]);

    const result = await workspaceService.listMembers(db, WORKSPACE_ID, PAGE);

    expect(result.meta).toStrictEqual({ hasNextPage: false, nextCursor: undefined });
  });
});

describe("workspaceService.switchWorkspace", () => {
  it("answers FORBIDDEN for a workspace the user does not belong to", async () => {
    const db = { workspaceMember: { findUnique: vi.fn().mockResolvedValue(null) } } as never;

    await expect(workspaceService.switchWorkspace(db, WORKSPACE_ID, USER_ID)).rejects.toMatchObject(
      { code: "FORBIDDEN", message: "Workspace access denied" },
    );
  });

  it("returns the workspace summary for a member", async () => {
    const findUnique = vi.fn().mockResolvedValue({
      role: "MEMBER",
      workspace: workspace({ entitlement: entitlement({ planCode: "PRO" }), name: "Acme" }),
    });
    const db = { workspaceMember: { findUnique } } as never;

    await expect(
      workspaceService.switchWorkspace(db, WORKSPACE_ID, USER_ID),
    ).resolves.toMatchObject({
      entitlement: expect.objectContaining({ planCode: "PRO" }),
      id: WORKSPACE_ID,
      name: "Acme",
      role: "MEMBER",
    });
    expect(findUnique).toHaveBeenCalledWith({
      include: { workspace: { include: { entitlement: true } } },
      where: { workspaceId_userId: { userId: USER_ID, workspaceId: WORKSPACE_ID } },
    });
  });
});

describe("workspaceService.requirePaidWorkspace through addMember", () => {
  it("answers FORBIDDEN for a workspace the caller cannot see", async () => {
    const findUnique = vi.fn().mockResolvedValue(null);
    const db = { workspace: { findUnique } } as never;

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com"),
    ).rejects.toMatchObject({ code: "FORBIDDEN", message: "Workspace access denied" });
    expect(findUnique).toHaveBeenCalledWith({
      include: { entitlement: true },
      where: { id: WORKSPACE_ID },
    });
  });

  it("treats a workspace with no entitlement row as HOBBY", async () => {
    const db = {
      workspace: { findUnique: vi.fn().mockResolvedValue(workspace({ entitlement: null })) },
    } as never;

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com"),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: "UPGRADE_REQUIRED" });
  });
});

describe("workspaceService.acceptInvite", () => {
  function paidAcceptSetup(memberRow: null | { id: string } = null) {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(invite());
    prismaMock.workspace.findUnique.mockResolvedValue(paidWorkspace());
    prismaMock.workspaceMember.findUnique.mockResolvedValue(memberRow);
    prismaMock.workspaceMember.create.mockResolvedValue({ id: MEMBER_ID });
  }

  it("looks the invite up by a sha256 hash, never by the raw token", async () => {
    paidAcceptSetup();

    await workspaceService.acceptInvite("raw-token", USER_ID);

    expect(prismaMock.workspaceInvite.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashToken("raw-token") },
    });
    expect(hashToken("raw-token")).toMatch(/^[\da-f]{64}$/);
  });

  it("rejects an unknown token", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(null);

    await expect(workspaceService.acceptInvite("raw-token", USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "INVITE_INVALID",
    });
  });

  it("rejects an expired invite before consulting the workspace", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(
      invite({ expiresAt: new Date(Date.now() - 1) }),
    );

    await expect(workspaceService.acceptInvite("raw-token", USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "INVITE_INVALID",
    });
    expect(prismaMock.workspace.findUnique).not.toHaveBeenCalled();
  });

  it("treats the exact expiry instant as expired", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(
      invite({ expiresAt: new Date("2026-03-01T12:00:00Z") }),
    );

    await expect(workspaceService.acceptInvite("raw-token", USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("binds an email invite to the invited address", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(invite({ emailHash: "hash-b" }));
    prismaMock.user.findUnique.mockResolvedValue({ emailHash: "hash-a" });

    await expect(workspaceService.acceptInvite("raw-token", USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "INVITE_INVALID",
    });
    expect(prismaMock.workspace.findUnique).not.toHaveBeenCalled();
  });

  it("lets the invited address redeem the link when the hashes match", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(invite({ emailHash: "hash-a" }));
    prismaMock.user.findUnique.mockResolvedValue({ emailHash: "hash-a" });
    prismaMock.workspace.findUnique.mockResolvedValue(paidWorkspace());
    prismaMock.workspaceMember.findUnique.mockResolvedValue(null);
    prismaMock.workspaceMember.create.mockResolvedValue({ id: MEMBER_ID });

    await expect(workspaceService.acceptInvite("raw-token", USER_ID)).resolves.toStrictEqual({
      workspaceId: WORKSPACE_ID,
    });
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
      select: { emailHash: true },
      where: { id: USER_ID },
    });
    expect(prismaMock.workspaceMember.create).toHaveBeenCalledWith({
      data: { role: "MEMBER", userId: USER_ID, workspaceId: WORKSPACE_ID },
      select: { id: true },
    });
  });

  it("refuses an email invite whose user row has vanished", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(invite({ emailHash: "hash-a" }));
    prismaMock.user.findUnique.mockResolvedValue(null);

    await expect(workspaceService.acceptInvite("raw-token", USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "INVITE_INVALID",
    });
    expect(prismaMock.workspace.findUnique).not.toHaveBeenCalled();
  });

  it("does not read the user row for an open link without an email binding", async () => {
    paidAcceptSetup();

    await workspaceService.acceptInvite("raw-token", USER_ID);

    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a workspace that downgraded before the accept", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(invite());
    prismaMock.workspace.findUnique.mockResolvedValue(workspace());

    await expect(workspaceService.acceptInvite("raw-token", USER_ID)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "UPGRADE_REQUIRED",
    });
  });

  it("refuses a workspace whose subscription is not ACTIVE", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(invite());
    prismaMock.workspace.findUnique.mockResolvedValue(
      workspace({ entitlement: entitlement({ accessState: "REVIEW", planCode: "PRO" }) }),
    );

    await expect(workspaceService.acceptInvite("raw-token", USER_ID)).rejects.toMatchObject({
      code: "PAYMENT_REQUIRED",
      message: "PAYMENT_REQUIRED",
    });
  });

  it("refuses a replay whose single-use claim was already consumed", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(invite());
    prismaMock.workspace.findUnique.mockResolvedValue(paidWorkspace());
    prismaMock.$queryRawTyped.mockResolvedValue([]);

    await expect(workspaceService.acceptInvite("raw-token", USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "INVITE_INVALID",
    });
    expect(prismaMock.workspaceMember.create).not.toHaveBeenCalled();
  });

  it("reuses an existing membership instead of creating a duplicate seat", async () => {
    paidAcceptSetup({ id: "member-existing" });

    await workspaceService.acceptInvite("raw-token", USER_ID);

    expect(prismaMock.workspaceMember.findUnique).toHaveBeenCalledWith({
      select: { id: true },
      where: { workspaceId_userId: { userId: USER_ID, workspaceId: WORKSPACE_ID } },
    });
    expect(prismaMock.workspaceMember.create).not.toHaveBeenCalled();
    expect(seatSyncMock).toHaveBeenCalledWith({
      requestId: "member-existing",
      workspaceId: WORKSPACE_ID,
    });
  });

  it("adds the invitee as MEMBER and re-bills the new seat", async () => {
    paidAcceptSetup();

    await workspaceService.acceptInvite("raw-token", USER_ID);

    expect(prismaMock.workspaceMember.create).toHaveBeenCalledWith({
      data: { role: "MEMBER", userId: USER_ID, workspaceId: WORKSPACE_ID },
      select: { id: true },
    });
    expect(seatSyncMock).toHaveBeenCalledWith({
      requestId: MEMBER_ID,
      workspaceId: WORKSPACE_ID,
    });
    expect(logMock.info).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "Workspace invite accepted",
        type: "workspace.invite_accepted",
        userId: USER_ID,
        workspaceId: WORKSPACE_ID,
      }),
    );
  });
});

describe("workspaceService.createInvite", () => {
  beforeEach(() => {
    prismaMock.workspace.findUnique.mockResolvedValue(paidWorkspace());
  });

  it("creates an open link for a blank address without emailing anyone", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));

    const result = await workspaceService.createInvite(WORKSPACE_ID, USER_ID, { email: "   " });

    expect(sendInviteMock).not.toHaveBeenCalled();
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(result.emailSent).toBe(false);
    expect(result.expiresAt.getTime() - Date.now()).toBe(604_800_000);
    expect(result.token).toMatch(/^[\w-]{32}$/);
    expect(prismaMock.workspaceInvite.create).toHaveBeenCalledWith({
      data: {
        createdByUserId: USER_ID,
        emailHash: undefined,
        expiresAt: result.expiresAt,
        tokenHash: hashToken(result.token),
        workspaceId: WORKSPACE_ID,
      },
    });
  });

  it("normalizes the address, binds the stored hash and emails the invite", async () => {
    const result = await workspaceService.createInvite(WORKSPACE_ID, USER_ID, {
      email: "Bob+Tag@GoogleMail.com",
      inviterName: "   ",
    });

    expect(prismaMock.workspaceInvite.create).toHaveBeenCalledWith({
      data: {
        createdByUserId: USER_ID,
        emailHash: getNormalizedHash("bob@gmail.com"),
        expiresAt: result.expiresAt,
        tokenHash: hashToken(result.token),
        workspaceId: WORKSPACE_ID,
      },
    });
    expect(sendInviteMock).toHaveBeenCalledWith({
      expiresAt: result.expiresAt,
      inviterName: "Doxynix",
      to: "bob@gmail.com",
      url: `${APP_URL}/invite/${result.token}`,
      workspaceName: "Alice workspace",
    });
    expect(result.emailSent).toBe(true);
    expect(logMock.info).toHaveBeenCalledWith(
      expect.objectContaining({
        email: expect.not.stringContaining("Bob+Tag"),
        msg: "Workspace invite created",
        type: "workspace.invite_created",
      }),
    );
  });

  it("keeps the invite an open link when the mail provider declines", async () => {
    sendInviteMock.mockResolvedValue(false);

    const result = await workspaceService.createInvite(WORKSPACE_ID, USER_ID, {
      email: "bob@test.com",
    });

    expect(result.emailSent).toBe(false);
    expect(prismaMock.workspaceInvite.create).toHaveBeenCalled();
  });

  it("refuses inviting an address that already belongs to a member", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: USER_ID });
    prismaMock.workspaceMember.findUnique.mockResolvedValue({ id: MEMBER_ID });

    await expect(
      workspaceService.createInvite(WORKSPACE_ID, USER_ID, { email: "bob@test.com" }),
    ).rejects.toMatchObject({ code: "CONFLICT", message: "ALREADY_MEMBER" });

    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({
      select: { id: true },
      where: { emailHash: getNormalizedHash("bob@test.com") },
    });
    expect(prismaMock.workspaceMember.findUnique).toHaveBeenCalledWith({
      select: { id: true },
      where: { workspaceId_userId: { userId: USER_ID, workspaceId: WORKSPACE_ID } },
    });
    expect(prismaMock.workspaceInvite.create).not.toHaveBeenCalled();
  });

  it("invites an existing user who is not a member yet", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: USER_ID });
    prismaMock.workspaceMember.findUnique.mockResolvedValue(null);

    await workspaceService.createInvite(WORKSPACE_ID, USER_ID, { email: "bob@test.com" });

    expect(prismaMock.workspaceInvite.create).toHaveBeenCalled();
    expect(sendInviteMock).toHaveBeenCalled();
  });

  it("invites an address that has no account yet, leaving acceptance to bind it", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    await workspaceService.createInvite(WORKSPACE_ID, USER_ID, { email: "new@test.com" });

    expect(prismaMock.workspaceMember.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.workspaceInvite.create).toHaveBeenCalled();
  });

  it("refuses to mint an invite on a workspace that is not paid", async () => {
    prismaMock.workspace.findUnique.mockResolvedValue(workspace());

    await expect(
      workspaceService.createInvite(WORKSPACE_ID, USER_ID, { email: "bob@test.com" }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: "UPGRADE_REQUIRED" });

    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.workspaceInvite.create).not.toHaveBeenCalled();
  });
});

describe("workspaceService.previewInvite", () => {
  function previewRow(overrides: Record<string, unknown> = {}) {
    return {
      acceptedAt: null,
      expiresAt: new Date(Date.now() + 86_400_000),
      workspace: { name: "Acme" },
      ...overrides,
    };
  }

  it("reports a live invite and its workspace name", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(previewRow());

    await expect(workspaceService.previewInvite("raw-token")).resolves.toStrictEqual({
      valid: true,
      workspaceName: "Acme",
    });
  });

  it("reports an accepted invite as invalid but still names the workspace", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(
      previewRow({ acceptedAt: new Date("2026-02-01T00:00:00Z") }),
    );

    await expect(workspaceService.previewInvite("raw-token")).resolves.toStrictEqual({
      valid: false,
      workspaceName: "Acme",
    });
  });

  it("reports an expired invite as invalid", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(
      previewRow({ expiresAt: new Date(Date.now() - 1) }),
    );

    await expect(workspaceService.previewInvite("raw-token")).resolves.toStrictEqual({
      valid: false,
      workspaceName: "Acme",
    });
  });

  it("reports the exact expiry instant as invalid", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(
      previewRow({ expiresAt: new Date("2026-03-01T12:00:00Z") }),
    );

    await expect(workspaceService.previewInvite("raw-token")).resolves.toMatchObject({
      valid: false,
    });
  });

  it("reports an unknown token without a workspace name", async () => {
    prismaMock.workspaceInvite.findUnique.mockResolvedValue(null);

    await expect(workspaceService.previewInvite("raw-token")).resolves.toStrictEqual({
      valid: false,
      workspaceName: null,
    });
    expect(prismaMock.workspaceInvite.findUnique).toHaveBeenCalledWith({
      select: {
        acceptedAt: true,
        expiresAt: true,
        workspace: { select: { name: true } },
      },
      where: { tokenHash: hashToken("raw-token") },
    });
  });
});

describe("workspaceService.listForUser", () => {
  function memberRow(overrides: Record<string, unknown> = {}) {
    return {
      role: "MEMBER",
      workspace: workspace({ name: "Acme" }),
      ...overrides,
    };
  }

  it("maps the memberships with their entitlement and the resolved active workspace", async () => {
    resolveWorkspaceMock.mockResolvedValue({ id: "resolved-ws", reset: true });
    const findMany = vi.fn().mockResolvedValue([memberRow()]);
    const db = { workspaceMember: { findMany } } as never;

    const result = await workspaceService.listForUser(db, USER_ID, "header-ws", "Acme");

    expect(resolveWorkspaceMock).toHaveBeenCalledWith({
      headerWorkspaceId: "header-ws",
      name: "Acme",
      userId: USER_ID,
    });
    expect(findMany).toHaveBeenCalledWith({
      include: { workspace: { include: { entitlement: true } } },
      orderBy: { createdAt: "asc" },
      where: { userId: USER_ID },
    });
    expect(result.activeWorkspaceId).toBe("resolved-ws");
    expect(result.reset).toBe(true);
    expect(result.items[0]).toStrictEqual({
      entitlement: {
        aiTokensPerMonth: 1_000_000,
        analysesPerMonth: 20,
        autoResync: false,
        historyDays: 7,
        planCode: "HOBBY",
        privateReposAllowed: false,
        prReviews: false,
        reposLimit: null,
        seatLimit: 1,
      },
      id: WORKSPACE_ID,
      name: "Acme",
      role: "MEMBER",
    });
  });

  it("degrades an unknown plan code to HOBBY instead of throwing on read", async () => {
    resolveWorkspaceMock.mockResolvedValue({ id: WORKSPACE_ID, reset: false });
    const db = {
      workspaceMember: {
        findMany: vi.fn().mockResolvedValue([
          memberRow({
            workspace: workspace({ entitlement: entitlement({ planCode: "LEGACY" }) }),
          }),
        ]),
      },
    } as never;

    const result = await workspaceService.listForUser(db, USER_ID, null);

    expect(result.items[0]?.entitlement?.planCode).toBe("HOBBY");
  });

  it("returns a null entitlement when the row is missing", async () => {
    resolveWorkspaceMock.mockResolvedValue({ id: WORKSPACE_ID, reset: false });
    const db = {
      workspaceMember: {
        findMany: vi
          .fn()
          .mockResolvedValue([memberRow({ workspace: workspace({ entitlement: null }) })]),
      },
    } as never;

    const result = await workspaceService.listForUser(db, USER_ID, null);

    expect(result.items[0]?.entitlement).toBeNull();
  });
});

describe("workspaceService.addMember failures", () => {
  it("answers MEMBER_ADD_FAILED when no account owns the address", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    const db = { workspace: { findUnique: vi.fn().mockResolvedValue(paidWorkspace()) } } as never;

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "nobody@test.com"),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: "MEMBER_ADD_FAILED" });
  });

  it("answers ALREADY_MEMBER for an existing membership before creating one", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: USER_ID, image: null, name: "Bob" });
    const create = vi.fn();
    const findUnique = vi.fn().mockResolvedValue({ id: MEMBER_ID });
    const db = withTransaction({
      workspace: { findUnique: vi.fn().mockResolvedValue(paidWorkspace()) },
      workspaceMember: { create, findUnique },
    });

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com"),
    ).rejects.toMatchObject({ code: "CONFLICT", message: "ALREADY_MEMBER" });

    expect(findUnique).toHaveBeenCalledWith({
      select: { id: true },
      where: { workspaceId_userId: { userId: USER_ID, workspaceId: WORKSPACE_ID } },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("maps a unique-constraint race to ALREADY_MEMBER", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: USER_ID, image: null, name: "Bob" });
    const db = withTransaction({
      workspace: { findUnique: vi.fn().mockResolvedValue(paidWorkspace()) },
      workspaceMember: {
        create: vi.fn().mockRejectedValue(prismaError("P2002")),
        findUnique: vi.fn().mockResolvedValue(null),
      },
    });

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com"),
    ).rejects.toMatchObject({ code: "CONFLICT", message: "ALREADY_MEMBER" });
  });

  it("rethrows an unexpected Prisma failure instead of labelling it ALREADY_MEMBER", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: USER_ID, image: null, name: "Bob" });
    const db = withTransaction({
      workspace: { findUnique: vi.fn().mockResolvedValue(paidWorkspace()) },
      workspaceMember: {
        create: vi.fn().mockRejectedValue(prismaError("P2025")),
        findUnique: vi.fn().mockResolvedValue(null),
      },
    });

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com"),
    ).rejects.toMatchObject({ code: "P2025" });
  });

  it("refuses a client without transactions, since the seat check needs the lock", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: USER_ID, image: null, name: "Bob" });
    const db = { workspace: { findUnique: vi.fn().mockResolvedValue(paidWorkspace()) } } as never;

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com"),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "Workspace mutation requires a database client",
    });
  });

  it("keeps the membership when the issue write also fails", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: USER_ID, image: null, name: "Bob" });
    seatSyncMock.mockRejectedValue(new Error("stripe unavailable"));
    issueMock.mockRejectedValue(new Error("db down"));
    const db = withTransaction({
      workspace: { findUnique: vi.fn().mockResolvedValue(paidWorkspace()) },
      workspaceMember: {
        create: vi.fn().mockResolvedValue({ id: MEMBER_ID, role: "MEMBER", userId: USER_ID }),
        findUnique: vi.fn().mockResolvedValue(null),
      },
    });

    await expect(
      workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com"),
    ).resolves.toMatchObject({ role: "MEMBER" });
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "workspace.seat_sync_issue_failed",
        workspaceId: WORKSPACE_ID,
      }),
    );
  });

  it("labels a non-Error seat-sync rejection as unknown in the issue", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: USER_ID, image: null, name: "Bob" });
    seatSyncMock.mockRejectedValue("boom");
    const db = withTransaction({
      workspace: { findUnique: vi.fn().mockResolvedValue(paidWorkspace()) },
      workspaceMember: {
        create: vi.fn().mockResolvedValue({ id: MEMBER_ID, role: "MEMBER", userId: USER_ID }),
        findUnique: vi.fn().mockResolvedValue(null),
      },
    });

    await workspaceService.addMember(db, WORKSPACE_ID, "bob@test.com");

    expect(issueMock).toHaveBeenCalledWith(
      prismaMock,
      expect.objectContaining({
        details: { error: "unknown", requestId: MEMBER_ID },
      }),
    );
  });
});

describe("workspaceService.removeMember failures", () => {
  it("answers NOT_FOUND when the target is not a member", async () => {
    const remove = vi.fn();
    const db = {
      $transaction: vi.fn(async (body: (client: unknown) => unknown) =>
        body({ workspaceMember: { delete: remove, findMany: vi.fn().mockResolvedValue([]) } }),
      ),
    } as never;

    await expect(workspaceService.removeMember(db, WORKSPACE_ID, USER_ID)).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Member not found",
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it("removes a plain MEMBER while owners remain", async () => {
    const remove = vi.fn().mockResolvedValue({ id: MEMBER_ID });
    const findMany = vi.fn().mockResolvedValue([
      { id: "owner-1", role: "OWNER", userId: "owner-user" },
      { id: MEMBER_ID, role: "MEMBER", userId: USER_ID },
    ]);
    const transaction = vi.fn(async (body: (client: unknown) => unknown) =>
      body({ workspaceMember: { delete: remove, findMany } }),
    );
    const db = { $transaction: transaction } as never;

    await workspaceService.removeMember(db, WORKSPACE_ID, USER_ID);

    expect(findMany).toHaveBeenCalledWith({
      select: { id: true, role: true, userId: true },
      where: { workspaceId: WORKSPACE_ID },
    });
    expect(remove).toHaveBeenCalledWith({
      select: { id: true },
      where: { workspaceId_userId: { userId: USER_ID, workspaceId: WORKSPACE_ID } },
    });
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "Serializable",
    });
  });

  it("refuses to remove an OWNER while the remaining member is not an owner", async () => {
    const remove = vi.fn();
    const db = {
      $transaction: vi.fn(async (body: (client: unknown) => unknown) =>
        body({
          workspaceMember: {
            delete: remove,
            findMany: vi.fn().mockResolvedValue([
              { id: "owner-1", role: "OWNER", userId: USER_ID },
              { id: "member-2", role: "MEMBER", userId: "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a99" },
            ]),
          },
        }),
      ),
    } as never;

    await expect(workspaceService.removeMember(db, WORKSPACE_ID, USER_ID)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "LAST_OWNER",
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it("rethrows an unexpected failure instead of mapping it to CONCURRENT_WORKSPACE_UPDATE", async () => {
    const db = { $transaction: vi.fn().mockRejectedValue(prismaError("P2025")) } as never;

    await expect(workspaceService.removeMember(db, WORKSPACE_ID, USER_ID)).rejects.toMatchObject({
      code: "P2025",
    });
  });

  it("maps a serialization failure to CONCURRENT_WORKSPACE_UPDATE", async () => {
    const db = { $transaction: vi.fn().mockRejectedValue(prismaError("P2034")) } as never;

    await expect(workspaceService.removeMember(db, WORKSPACE_ID, USER_ID)).rejects.toMatchObject({
      code: "CONFLICT",
      message: "CONCURRENT_WORKSPACE_UPDATE",
    });
  });

  it("refuses a client without transactions", async () => {
    await expect(
      workspaceService.removeMember({} as never, WORKSPACE_ID, USER_ID),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "Workspace mutation requires a database client",
    });
  });
});
