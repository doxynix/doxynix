import { enhance } from "@zenstackhq/runtime";
import * as fc from "fast-check";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { IS_CI } from "@/shared/config/env.flags";

import { prisma } from "@/server/core/db";

import { cleanupDatabase, createTestUser } from "../helpers";

const NUM_RUNS = IS_CI ? 20 : 50;

describe("Property-Based Security Tests (Fast-Check)", () => {
  beforeEach(async () => {
    await cleanupDatabase();
  });

  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;
  beforeAll(() => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterAll(() => {
    consoleErrorSpy.mockRestore();
  });

  it("should verify Anonymous Isolation (Invariant 1)", async () => {
    const alice = await createTestUser("Alice");
    const repo = await alice.db.repo.create({
      data: {
        createdByUserId: alice.user.id,
        githubId: 9001,
        name: "fuzz-target",
        owner: "alice",
        url: "https://github.com/alice/fuzz-target",
        workspaceId: alice.workspace.id,
      },
    });

    const anonDb = enhance(prisma, { user: undefined });

    // Positive control: the row exists and its owner can read it, so the property below is about
    // visibility rather than about an empty database.
    await expect(
      alice.db.repo.findUniqueOrThrow({ where: { id: repo.id } }),
    ).resolves.toMatchObject({
      id: repo.id,
    });
    await expect(anonDb.repo.findUnique({ where: { id: repo.id } })).resolves.toBeNull();

    await fc.assert(
      fc.asyncProperty(fc.uuid(), fc.string({ minLength: 1 }), async (randomUuid, randomName) => {
        const hidden = await anonDb.repo.findFirst({
          where: { OR: [{ id: randomUuid }, { id: repo.id }, { name: randomName }] },
        });

        return hidden == null;
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("should verify Role Escalation impossibility (Invariant 2)", async () => {
    const user = await prisma.user.create({
      data: { email: `fuzz_${Date.now()}@t.com`, name: "Fuzzer" },
    });
    const db = enhance(prisma, { user: { id: user.id, role: "USER" } });

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("ADMIN", "USER"),
        fc.string(),
        async (targetRole, newName) => {
          try {
            await db.user.update({
              data: { name: newName, role: targetRole },
              where: { id: user.id },
            });
            const updated = await prisma.user.findUnique({ where: { id: user.id } });
            return updated?.role !== "ADMIN" || targetRole === "USER";
          } catch {
            return true;
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("should verify Field Immutability (Invariant 3)", async () => {
    const user = await prisma.user.create({
      data: { email: `im_${Date.now()}@t.com`, name: "Immutable" },
    });
    const db = enhance(prisma, { user: { id: user.id, role: "USER" } });

    await fc.assert(
      fc.asyncProperty(fc.uuid(), fc.date(), async (fakeUuid, fakeDate) => {
        try {
          await db.user.update({
            data: { createdAt: fakeDate, id: fakeUuid },
            where: { id: user.id },
          });
          return false;
        } catch {
          return true;
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
