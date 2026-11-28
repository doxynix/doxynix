import { AuditOperation } from "@doxynix/shared";
import type { Prisma } from "@prisma/client";
import { enhance } from "@zenstackhq/runtime";
import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/core/db";
import { assertNotSubscriptionOwner } from "@/server/modules/users/owned-subscription";

import { cleanupDatabase, createTestUser, expectDenied, expectValidationFail } from "../helpers";

describe("Users, Admin & Audit Flows", () => {
  beforeEach(async () => {
    await cleanupDatabase();
  });

  it("should handle User Profile CRUD and validation", async () => {
    const alice = await createTestUser("Alice");
    const bob = await createTestUser("Bob");

    await expect(
      alice.db.user.update({
        data: { name: "Alice Wonderland" },
        where: { id: alice.user.id },
      }),
    ).resolves.toMatchObject({ name: "Alice Wonderland" });

    await expectDenied(
      bob.db.user.update({ data: { name: "HACKED" }, where: { id: alice.user.id } }),
    );
    await expectDenied(alice.db.user.delete({ where: { id: bob.user.id } }));

    await expectValidationFail(
      alice.db.user.update({
        data: { email: "bad-email" },
        where: { id: alice.user.id },
      }),
    );
    await expectValidationFail(
      alice.db.user.update({ data: { name: "" }, where: { id: alice.user.id } }),
    );
  });

  it("should enforce Role escalation protection & Admin powers", async () => {
    const admin = await createTestUser("Admin", "ADMIN");
    const alice = await createTestUser("Alice", "USER");
    const bob = await createTestUser("Bob", "USER");

    await expectDenied(
      alice.db.user.update({ data: { role: "ADMIN" }, where: { id: alice.user.id } }),
    );

    await expect(
      admin.db.user.update({ data: { role: "ADMIN" }, where: { id: alice.user.id } }),
    ).resolves.toMatchObject({ role: "ADMIN" });

    // `toBeDefined` passed on the pre-update row too, so the persisted role is the assertion.
    await expect(
      prisma.user.findUniqueOrThrow({ select: { role: true }, where: { id: alice.user.id } }),
    ).resolves.toStrictEqual({ role: "ADMIN" });

    const aliceAdminDb = enhance(prisma, { user: { id: alice.user.id, role: "ADMIN" } });
    await expect(
      aliceAdminDb.user.update({ data: { role: "ADMIN" }, where: { id: bob.user.id } }),
    ).resolves.toMatchObject({ role: "ADMIN" });
    await expect(
      prisma.user.findUniqueOrThrow({ select: { role: true }, where: { id: bob.user.id } }),
    ).resolves.toStrictEqual({ role: "ADMIN" });
  });

  it("should secure Audit Logs (Tamper resistance)", async () => {
    const admin = await createTestUser("Admin", "ADMIN");
    const alice = await createTestUser("Alice", "USER");
    const bob = await createTestUser("Bob", "USER");

    const log = await alice.db.auditLog.create({
      data: {
        model: "User",
        operation: AuditOperation.UPDATE,
        payload: { ok: true },
        userId: alice.user.id,
      },
    });

    await expect(
      alice.db.auditLog.findUniqueOrThrow({ where: { id: log.id } }),
    ).resolves.toBeDefined();

    await expectDenied(bob.db.auditLog.findUniqueOrThrow({ where: { id: log.id } }));

    await expectDenied(
      alice.db.auditLog.update({ data: { payload: { tampered: true } }, where: { id: log.id } }),
    );
    await expectDenied(alice.db.auditLog.delete({ where: { id: log.id } }));

    await expect(
      admin.db.auditLog.findUniqueOrThrow({ where: { id: log.id } }),
    ).resolves.toBeDefined();
  });

  it("should cascade delete user resources", async () => {
    const alice = await createTestUser("Alice");

    const repo = await alice.db.repo.create({
      data: {
        createdByUserId: alice.user.id,
        githubId: 1,
        name: "cascade",
        owner: "a",
        url: "https://github.com/alice/cascade",
        workspaceId: alice.workspace.id,
      },
    });
    await alice.db.apiKey.create({
      data: {
        hashedKey: "h",
        name: "k",
        prefix: "p",
        userId: alice.user.id,
        workspaceId: alice.workspace.id,
      },
    });
    await alice.db.analysis.create({
      data: { commitSha: "x", repo: { connect: { id: repo.id } }, status: "NEW" },
    });

    await alice.db.user.delete({ where: { id: alice.user.id } });

    const counts = await Promise.all([
      prisma.repo.count(),
      prisma.apiKey.count(),
      prisma.analysis.count(),
    ]);
    expect(counts).toEqual([0, 0, 0]);
  });

  it("should handle Audit Log pagination and ordering", async () => {
    const alice = await createTestUser("Alice");
    const batch = Array.from(
      { length: 60 },
      (_, i) =>
        ({
          model: "Repo",
          operation: AuditOperation.UPDATE,
          payload: { i },
          userId: alice.user.id,
        }) satisfies Prisma.AuditLogCreateManyInput,
    );

    await prisma.auditLog.createMany({ data: batch });

    const page1 = await alice.db.auditLog.findMany({ take: 50, where: { userId: alice.user.id } });
    const page2 = await alice.db.auditLog.findMany({
      skip: 50,
      take: 50,
      where: { userId: alice.user.id },
    });

    expect(page1).toHaveLength(50);
    expect(page2).toHaveLength(10);
  });

  // breaks when: `LIVE_ACCESS_STATES` stops including ACTIVE (case 1) or gains NO_SUBSCRIPTION
  // (case 3), or when `sourceSubscriptionId: { not: null }` is dropped (case 2).
  describe("assertNotSubscriptionOwner", () => {
    const subscriptionId = "0192f6a0-0000-7000-8000-00000000c0de";

    async function setEntitlement(
      workspaceId: string,
      data: Prisma.WorkspaceEntitlementUpdateInput,
    ) {
      await prisma.workspaceEntitlement.update({ data, where: { workspaceId } });
    }

    it("refuses to delete the OWNER of a workspace whose subscription is live", async () => {
      const alice = await createTestUser("Alice");
      await setEntitlement(alice.workspace.id, {
        accessState: "ACTIVE",
        sourceSubscriptionId: subscriptionId,
      });

      await expect(assertNotSubscriptionOwner(alice.user.id)).rejects.toMatchObject({
        code: "PRECONDITION_FAILED",
        message: "OWNER_OF_ACTIVE_SUBSCRIPTION",
      });
    });

    it("allows deleting an OWNER whose workspace is live but has no paid subscription behind it", async () => {
      const alice = await createTestUser("Alice");
      await setEntitlement(alice.workspace.id, {
        accessState: "ACTIVE",
        sourceSubscriptionId: null,
      });

      await expect(assertNotSubscriptionOwner(alice.user.id)).resolves.toBeUndefined();
    });

    it("allows deleting an OWNER whose workspace has no subscription at all", async () => {
      const alice = await createTestUser("Alice");
      await setEntitlement(alice.workspace.id, {
        accessState: "NO_SUBSCRIPTION",
        sourceSubscriptionId: null,
      });

      await expect(assertNotSubscriptionOwner(alice.user.id)).resolves.toBeUndefined();
    });
  });
});
