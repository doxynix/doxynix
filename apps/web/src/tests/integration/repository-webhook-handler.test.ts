import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/server/core/db";
import type { RepositoryPayload } from "@/server/core/github/github-webhook.types";
import { handleRepositoryEvent } from "@/server/modules/webhooks/repository-webhook-handler";

import { cleanupDatabase, createTestUser } from "../helpers";

vi.mock("@/server/core/app-logger", () => ({
  appLogger: {
    debug: () => undefined,
    error: () => undefined,
    flush: () => undefined,
    info: () => undefined,
    warn: () => undefined,
  },
}));

const BASELINE_PUSHED_AT = new Date("2025-01-01T00:00:00.000Z");
const SYNCED_PUSHED_AT = new Date("2025-11-10T18:40:00.000Z");
const SYNCED_OWNER_AVATAR = "https://avatars.githubusercontent.com/u/2000";

const BASELINE = {
  defaultBranch: "main",
  description: "Documentation for the shared repository.",
  forks: 3,
  language: "TypeScript",
  license: "MIT",
  name: "doxynix",
  openIssues: 2,
  owner: "acme",
  ownerAvatarUrl: "https://avatars.githubusercontent.com/u/1000",
  pushedAt: BASELINE_PUSHED_AT,
  size: 1000,
  stars: 10,
  topics: ["docs"],
  url: "https://github.com/acme/doxynix",
  visibility: "PUBLIC" as const,
};

type RepositoryFixture = {
  default_branch: string;
  description: string | null;
  forks_count: number;
  full_name: string;
  html_url: string;
  id: number;
  language: string | null;
  license: { name: string; spdx_id: string } | null;
  name: string;
  open_issues_count: number;
  owner: { avatar_url: string; login: string };
  private: boolean;
  pushed_at: number;
  size: number;
  stargazers_count: number;
  topics: string[];
  visibility: "private" | "public";
};

// The handler reads only these fields; the cast keeps the fixture free of GitHub's unrelated
// payload fields.
function payloadFor(input: {
  action: RepositoryPayload["action"];
  githubId: number;
  repository?: Partial<RepositoryFixture>;
}): RepositoryPayload {
  const repository: RepositoryFixture = {
    default_branch: "trunk",
    description: "Docs generated from the source tree.",
    forks_count: 21,
    full_name: "acme-labs/doxynix-docs",
    html_url: "https://github.com/acme-labs/doxynix-docs",
    id: input.githubId,
    language: "Rust",
    license: { name: "Apache License 2.0", spdx_id: "Apache-2.0" },
    name: "doxynix-docs",
    open_issues_count: 9,
    owner: { avatar_url: SYNCED_OWNER_AVATAR, login: "acme-labs" },
    private: false,
    pushed_at: 1_762_800_000,
    size: 98_765,
    stargazers_count: 432,
    topics: ["documentation", "static-analysis"],
    visibility: "public",
    ...input.repository,
  };

  return { action: input.action, repository } as unknown as RepositoryPayload;
}

async function seedRepoPair(githubId: number) {
  const alice = await createTestUser("Alice");
  const bob = await createTestUser("Bob");

  const aliceRepo = await prisma.repo.create({
    data: {
      ...BASELINE,
      createdByUserId: alice.user.id,
      githubId,
      workspaceId: alice.workspace.id,
    },
  });
  const bobRepo = await prisma.repo.create({
    data: {
      ...BASELINE,
      createdByUserId: bob.user.id,
      githubId,
      workspaceId: bob.workspace.id,
    },
  });

  return { alice, aliceRepo, bob, bobRepo };
}

beforeEach(async () => {
  await cleanupDatabase();
});

describe("handleRepositoryEvent", () => {
  // breaks when: the `deleted` branch is removed, so both rows survive; it also breaks when the
  // deleteMany `where` loses `githubId`, so the other repository's row disappears too.
  it("deletes every workspace's repo row for the deleted github id, and only those", async () => {
    const githubId = 9101;
    const { alice, aliceRepo, bobRepo } = await seedRepoPair(githubId);
    const decoy = await prisma.repo.create({
      data: {
        ...BASELINE,
        createdByUserId: alice.user.id,
        githubId: githubId + 1,
        name: "decoy",
        owner: "decoy",
        url: "https://github.com/decoy/decoy",
        workspaceId: alice.workspace.id,
      },
    });

    await handleRepositoryEvent(payloadFor({ action: "deleted", githubId }));

    await expect(prisma.repo.findMany({ where: { githubId } })).resolves.toHaveLength(0);
    await expect(prisma.repo.findUnique({ where: { id: aliceRepo.id } })).resolves.toBeNull();
    await expect(prisma.repo.findUnique({ where: { id: bobRepo.id } })).resolves.toBeNull();
    await expect(prisma.repo.findUniqueOrThrow({ where: { id: decoy.id } })).resolves.toMatchObject(
      { githubId: githubId + 1 },
    );
  });

  // breaks when: "renamed" is removed from syncActions, so both rows keep the old name and url.
  it("rewrites both workspace rows from a renamed event", async () => {
    const githubId = 9102;
    const { aliceRepo, bobRepo } = await seedRepoPair(githubId);

    await handleRepositoryEvent(payloadFor({ action: "renamed", githubId }));

    const rows = await prisma.repo.findMany({ where: { githubId } });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.id))).toEqual(new Set([aliceRepo.id, bobRepo.id]));
    for (const row of rows) {
      expect(row).toMatchObject({
        defaultBranch: "trunk",
        description: "Docs generated from the source tree.",
        forks: 21,
        language: "Rust",
        license: "Apache-2.0",
        name: "doxynix-docs",
        openIssues: 9,
        owner: "acme-labs",
        ownerAvatarUrl: SYNCED_OWNER_AVATAR,
        pushedAt: SYNCED_PUSHED_AT,
        size: 98_765,
        stars: 432,
        topics: ["documentation", "static-analysis"],
        url: "https://github.com/acme-labs/doxynix-docs",
      });
    }
  });

  // breaks when: "archived" is removed from syncActions, so the rows keep the old metadata; it
  // also breaks when archiving starts deleting the rows instead of keeping them.
  it("keeps both workspace rows and syncs their metadata on an archived event", async () => {
    const githubId = 9103;
    const { aliceRepo, bobRepo } = await seedRepoPair(githubId);

    await handleRepositoryEvent(payloadFor({ action: "archived", githubId }));

    const rows = await prisma.repo.findMany({ where: { githubId } });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.id))).toEqual(new Set([aliceRepo.id, bobRepo.id]));
    for (const row of rows) {
      expect(row).toMatchObject({
        description: "Docs generated from the source tree.",
        name: "doxynix-docs",
        stars: 432,
        url: "https://github.com/acme-labs/doxynix-docs",
      });
    }
  });

  // breaks when: "created" is added to syncActions, so an event outside the sync list rewrites the
  // rows that it should leave alone.
  it("leaves both workspace rows untouched on a created event", async () => {
    const githubId = 9104;
    const { aliceRepo, bobRepo } = await seedRepoPair(githubId);

    await handleRepositoryEvent(payloadFor({ action: "created", githubId }));

    const rows = await prisma.repo.findMany({ where: { githubId } });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.id))).toEqual(new Set([aliceRepo.id, bobRepo.id]));
    for (const row of rows) {
      expect(row).toMatchObject(BASELINE);
    }
  });

  // breaks when: "transferred" is removed from syncActions, so the old owner and url stay.
  it("syncs the new owner onto both workspace rows on a transferred event", async () => {
    const githubId = 9105;
    const { aliceRepo, bobRepo } = await seedRepoPair(githubId);

    await handleRepositoryEvent(payloadFor({ action: "transferred", githubId }));

    const rows = await prisma.repo.findMany({ where: { githubId } });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.id))).toEqual(new Set([aliceRepo.id, bobRepo.id]));
    for (const row of rows) {
      expect(row).toMatchObject({
        name: "doxynix-docs",
        owner: "acme-labs",
        ownerAvatarUrl: SYNCED_OWNER_AVATAR,
        url: "https://github.com/acme-labs/doxynix-docs",
      });
    }
  });
});
