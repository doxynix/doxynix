import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: () => ({ publish: vi.fn() }) },
}));
vi.mock("@/server/core/github/github-api", () => ({
  getRepoInfo: vi.fn(async () => ({
    created_at: "2024-01-01T00:00:00Z",
    default_branch: "main",
    description: "A repo",
    forks_count: 1,
    html_url: "https://github.com/acme/demo",
    id: 7_700_001,
    language: "TypeScript",
    license: { name: "MIT" },
    name: "demo",
    open_issues_count: 0,
    owner: { avatar_url: "https://a", login: "acme" },
    private: false,
    pushed_at: "2025-01-01T00:00:00Z",
    size: 10,
    stargazers_count: 2,
    topics: ["demo"],
  })),
}));

import { prisma } from "@/server/core/db";
import { repoService } from "@/server/modules/repos/repo.service";

import { cleanupDatabase, createTestUser } from "../helpers";

describe("repoService.createRepo against the real unique index", () => {
  beforeEach(async () => {
    await cleanupDatabase();
  });

  it("allows the same GitHub repo in two workspaces", async () => {
    const alice = await createTestUser("Alice");
    const bob = await createTestUser("Bob");

    const first = await repoService.createRepo(
      alice.db,
      alice.user.id,
      alice.workspace.id,
      "acme/demo",
    );
    const second = await repoService.createRepo(bob.db, bob.user.id, bob.workspace.id, "acme/demo");

    expect(first.id).not.toBe(second.id);
    await expect(prisma.repo.count({ where: { githubId: 7_700_001 } })).resolves.toBe(2);
  });

  it("maps a duplicate githubId inside one workspace to CONFLICT", async () => {
    const alice = await createTestUser("Alice");

    // Same natural GitHub key, different owner/name, so the failure can only come from
    // `[githubId, workspaceId]` and not from the `[workspaceId, owner, name]` index.
    await prisma.repo.create({
      data: {
        createdByUserId: alice.user.id,
        defaultBranch: "main",
        githubId: 7_700_001,
        name: "legacy",
        owner: "legacy",
        url: "https://github.com/legacy/legacy",
        visibility: "PUBLIC",
        workspaceId: alice.workspace.id,
      },
    });

    await expect(
      repoService.createRepo(alice.db, alice.user.id, alice.workspace.id, "acme/demo"),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      // Prisma names the composite index (`repos_github_id_workspace_id_key`) instead of listing
      // fields, so the githubId-keyed copy in the map cannot match; defaultConflict is the real copy.
      message: "You have already added this repository",
    });

    await expect(prisma.repo.count({ where: { workspaceId: alice.workspace.id } })).resolves.toBe(
      1,
    );
  });
});
