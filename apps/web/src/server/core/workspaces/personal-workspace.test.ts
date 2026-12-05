import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as DbModule from "@/server/core/db";

import {
  createPersonalWorkspace,
  PERSONAL_WORKSPACE_ENTITLEMENT,
  personalWorkspaceName,
} from "./personal-workspace";

const { createWorkspaceMock, findMembershipMock, prismaMock, queryRawMock, transactionMock } =
  vi.hoisted(() => {
    const findMembershipMock = vi.fn();
    const createWorkspaceMock = vi.fn();
    const queryRawMock = vi.fn();
    const transactionMock = vi.fn();

    return {
      createWorkspaceMock,
      findMembershipMock,
      prismaMock: {
        $transaction: transactionMock,
        workspace: { create: createWorkspaceMock },
        workspaceMember: { findFirst: findMembershipMock },
      },
      queryRawMock,
      transactionMock,
    };
  });

vi.mock("@/server/core/db", async (importOriginal) => {
  const actual = await importOriginal<typeof DbModule>();

  return { ...actual, prisma: prismaMock };
});

const USER_ID = "user-7f3c";
const TRANSACTION_CLIENT = {
  $queryRawTyped: queryRawMock,
  workspace: { create: createWorkspaceMock },
  workspaceMember: { findFirst: findMembershipMock },
};

describe("createPersonalWorkspace", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    transactionMock.mockImplementation(async (body: (tx: unknown) => Promise<unknown>) =>
      body(TRANSACTION_CLIENT),
    );
    findMembershipMock.mockResolvedValue(null);
    createWorkspaceMock.mockResolvedValue({ id: "workspace-created" });
    queryRawMock.mockResolvedValue([]);
  });

  it("creates the workspace with its trial entitlement and an OWNER membership in one transaction", async () => {
    const workspaceId = await createPersonalWorkspace(USER_ID);

    expect(workspaceId).toBe("workspace-created");
    expect(transactionMock).toHaveBeenCalledTimes(1);
    expect(createWorkspaceMock).toHaveBeenCalledWith({
      data: {
        entitlement: {
          create: {
            accessState: "ACTIVE",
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
        },
        members: { create: { role: "OWNER", userId: USER_ID } },
        name: "Personal workspace",
      },
      select: { id: true },
    });
    expect(findMembershipMock).toHaveBeenCalledWith({
      orderBy: { createdAt: "asc" },
      select: { workspaceId: true },
      where: { userId: USER_ID },
    });
  });

  // The auth hook calls this on every sign-up; a second workspace would fork the user's data.
  it("returns the existing workspace without creating a second one", async () => {
    findMembershipMock.mockResolvedValue({ workspaceId: "workspace-existing" });

    await expect(createPersonalWorkspace(USER_ID)).resolves.toBe("workspace-existing");
    expect(createWorkspaceMock).not.toHaveBeenCalled();
  });

  it("takes the per-user advisory lock before it writes", async () => {
    await createPersonalWorkspace(USER_ID);

    expect(queryRawMock).toHaveBeenCalledTimes(1);
    expect(queryRawMock.mock.invocationCallOrder[0]).toBeLessThan(
      createWorkspaceMock.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
  });

  it("names the workspace after the account when a name is supplied", async () => {
    await createPersonalWorkspace(USER_ID, "  Ada Lovelace  ");

    expect(createWorkspaceMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: "Ada Lovelace workspace" }),
      }),
    );
  });

  it("falls back to the default name when the supplied name is only whitespace", async () => {
    await createPersonalWorkspace(USER_ID, "   ");

    expect(createWorkspaceMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: "Personal workspace" }),
      }),
    );
  });

  it("propagates a transaction failure instead of reporting a workspace", async () => {
    transactionMock.mockRejectedValueOnce(new Error("deadlock detected"));

    await expect(createPersonalWorkspace(USER_ID)).rejects.toThrow("deadlock detected");
  });

  it("propagates a failed workspace insert from inside the transaction", async () => {
    createWorkspaceMock.mockRejectedValueOnce(new Error("insert rejected"));

    await expect(createPersonalWorkspace(USER_ID)).rejects.toThrow("insert rejected");
    expect(findMembershipMock).toHaveBeenCalledTimes(1);
  });
});

describe("personalWorkspaceName", () => {
  it("suffixes a trimmed caller-supplied name", () => {
    expect(personalWorkspaceName("Acme")).toBe("Acme workspace");
    expect(personalWorkspaceName("  Acme  ")).toBe("Acme workspace");
  });

  it("uses the default for a missing, empty or blank name", () => {
    expect(personalWorkspaceName()).toBe("Personal workspace");
    expect(personalWorkspaceName(null)).toBe("Personal workspace");
    expect(personalWorkspaceName("")).toBe("Personal workspace");
    expect(personalWorkspaceName("   ")).toBe("Personal workspace");
  });
});

describe("PERSONAL_WORKSPACE_ENTITLEMENT", () => {
  it("is the HOBBY trial granted to a new workspace", () => {
    expect(PERSONAL_WORKSPACE_ENTITLEMENT).toStrictEqual({
      accessState: "ACTIVE",
      aiTokensPerMonth: 1_000_000,
      analysesPerMonth: 20,
      autoResync: false,
      historyDays: 7,
      planCode: "HOBBY",
      privateReposAllowed: false,
      prReviews: false,
      reposLimit: null,
      seatLimit: 1,
    });
  });
});
