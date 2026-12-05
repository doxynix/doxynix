import { beforeEach, describe, expect, it } from "vitest";

import { cleanupDatabase, createTestUser, expectValidationFail } from "../helpers";

describe("Concurrency & Integrity", () => {
  beforeEach(async () => {
    await cleanupDatabase();
  });

  it("should handle Race Conditions on Unique Constraints", async () => {
    const alice = await createTestUser("Alice");
    const base = {
      createdByUserId: alice.user.id,
      githubId: 999,
      owner: "a",
      url: "https://github.com/alice/race",
      visibility: "PRIVATE" as const,
      workspaceId: alice.workspace.id,
    };

    const p1 = alice.db.repo.create({ data: { ...base, name: "race1" } });
    const p2 = alice.db.repo.create({ data: { ...base, name: "race2" } });

    const results = await Promise.allSettled([p1, p2]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });

  it("should validate boundaries and injection strings", async () => {
    const alice = await createTestUser("Alice");
    const repo = await alice.db.repo.create({
      data: {
        createdByUserId: alice.user.id,
        githubId: 2,
        name: "b",
        owner: "a",
        url: "https://github.com/alice/b",
        workspaceId: alice.workspace.id,
      },
    });

    await expectValidationFail(
      alice.db.analysis.create({
        data: {
          commitSha: "x",
          repo: { connect: { id: repo.id } },
          score: 101,
          status: "DONE",
        },
      }),
    );

    const maliciousJson = { v: "'; DROP TABLE users; --" };
    const analysis = await alice.db.analysis.create({
      data: {
        commitSha: "x",
        metricsJson: maliciousJson,
        repo: { connect: { id: repo.id } },
        status: "DONE",
      },
    });

    const fetched = await alice.db.analysis.findUnique({ where: { id: analysis.id } });
    expect(fetched?.metricsJson).toEqual(maliciousJson);
  });
});
