import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/server/core/db";
import type { InstallationPayload } from "@/server/core/github/github-webhook.types";
import { handleInstallationEvent } from "@/server/modules/webhooks/installation-webhook-handler";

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

type AccountFixture = { avatar_url: string; login: string };

const ACCOUNT: AccountFixture = {
  avatar_url: "https://avatars.githubusercontent.com/u/4242",
  login: "octo-org",
};

const SEEDED = {
  accountAvatar: "https://avatars.githubusercontent.com/u/1",
  accountLogin: "seeded-login",
  htmlUrl: "https://github.com/settings/installations/1",
  repositorySelection: "ALL",
} as const;

// The handler reads only these fields; the rest of the GitHub event is irrelevant here.
function payloadFor(input: {
  account: { avatar_url: string; login?: string } | null;
  action: InstallationPayload["action"];
  htmlUrl: string;
  id: number;
  repositorySelection: "all" | "selected";
}): InstallationPayload {
  return {
    action: input.action,
    installation: {
      account: input.account,
      html_url: input.htmlUrl,
      id: input.id,
      repository_selection: input.repositorySelection,
    },
  } as unknown as InstallationPayload;
}

async function seedInstallation(input: {
  id: bigint;
  isSuspended: boolean;
  repositorySelection?: "ALL" | "SELECTED";
  userId: string;
  workspaceId: string;
}) {
  await prisma.githubInstallation.create({
    data: {
      accountAvatar: SEEDED.accountAvatar,
      accountLogin: SEEDED.accountLogin,
      appId: 4711,
      htmlUrl: SEEDED.htmlUrl,
      id: input.id,
      isSuspended: input.isSuspended,
      repositorySelection: input.repositorySelection ?? SEEDED.repositorySelection,
      targetId: 1n,
      targetType: "USER",
      userId: input.userId,
      workspaceId: input.workspaceId,
    },
  });
}

let owner: Awaited<ReturnType<typeof createTestUser>>;

beforeEach(async () => {
  await cleanupDatabase();
  owner = await createTestUser("InstallationOwner");
});

describe("handleInstallationEvent", () => {
  // breaks when: the created branch stops writing any of accountLogin/accountAvatar/htmlUrl/repositorySelection, or stops clearing isSuspended
  it("updates the stored installation from a created event and clears suspension", async () => {
    const id = 7201n;
    await seedInstallation({
      id,
      isSuspended: true,
      userId: owner.user.id,
      workspaceId: owner.workspace.id,
    });

    await handleInstallationEvent(
      payloadFor({
        account: ACCOUNT,
        action: "created",
        htmlUrl: "https://github.com/settings/installations/7201",
        id: Number(id),
        repositorySelection: "selected",
      }),
    );

    await expect(
      prisma.githubInstallation.findUniqueOrThrow({ where: { id } }),
    ).resolves.toMatchObject({
      accountAvatar: ACCOUNT.avatar_url,
      accountLogin: ACCOUNT.login,
      htmlUrl: "https://github.com/settings/installations/7201",
      isSuspended: false,
      repositorySelection: "SELECTED",
    });
  });

  // breaks when: the suspend branch is removed, so the flag stays false
  it("suspends the stored installation", async () => {
    const id = 7202n;
    await seedInstallation({
      id,
      isSuspended: false,
      userId: owner.user.id,
      workspaceId: owner.workspace.id,
    });

    await handleInstallationEvent(
      payloadFor({
        account: ACCOUNT,
        action: "suspend",
        htmlUrl: "https://github.com/settings/installations/7202",
        id: Number(id),
        repositorySelection: "all",
      }),
    );

    await expect(
      prisma.githubInstallation.findUniqueOrThrow({ where: { id } }),
    ).resolves.toMatchObject({ isSuspended: true });
  });

  // breaks when: the unsuspend branch is removed, so the flag stays true
  it("unsuspends the stored installation", async () => {
    const id = 7203n;
    await seedInstallation({
      id,
      isSuspended: true,
      userId: owner.user.id,
      workspaceId: owner.workspace.id,
    });

    await handleInstallationEvent(
      payloadFor({
        account: ACCOUNT,
        action: "unsuspend",
        htmlUrl: "https://github.com/settings/installations/7203",
        id: Number(id),
        repositorySelection: "all",
      }),
    );

    await expect(
      prisma.githubInstallation.findUniqueOrThrow({ where: { id } }),
    ).resolves.toMatchObject({ isSuspended: false });
  });

  // breaks when: the deleted branch is removed, so the row survives
  it("deletes the stored installation on a deleted event", async () => {
    const id = 7204n;
    await seedInstallation({
      id,
      isSuspended: false,
      userId: owner.user.id,
      workspaceId: owner.workspace.id,
    });

    await handleInstallationEvent(
      payloadFor({
        account: ACCOUNT,
        action: "deleted",
        htmlUrl: "https://github.com/settings/installations/7204",
        id: Number(id),
        repositorySelection: "all",
      }),
    );

    await expect(prisma.githubInstallation.findUnique({ where: { id } })).resolves.toBeNull();
  });

  // breaks when: the account === null guard is removed, so dereferencing account.login throws
  it("leaves the stored installation untouched when the installation has no account", async () => {
    const id = 7205n;
    await seedInstallation({
      id,
      isSuspended: true,
      userId: owner.user.id,
      workspaceId: owner.workspace.id,
    });

    await expect(
      handleInstallationEvent(
        payloadFor({
          account: null,
          action: "created",
          htmlUrl: "https://github.com/settings/installations/7205",
          id: Number(id),
          repositorySelection: "selected",
        }),
      ),
    ).resolves.toBeUndefined();

    await expect(
      prisma.githubInstallation.findUniqueOrThrow({ where: { id } }),
    ).resolves.toMatchObject({
      accountLogin: SEEDED.accountLogin,
      isSuspended: true,
    });
  });

  // breaks when: an unrecognised action starts writing to the row
  it("leaves the stored installation untouched for an unhandled action", async () => {
    const id = 7206n;
    await seedInstallation({
      id,
      isSuspended: true,
      userId: owner.user.id,
      workspaceId: owner.workspace.id,
    });

    await expect(
      handleInstallationEvent(
        payloadFor({
          account: ACCOUNT,
          action: "new_permissions_accepted",
          htmlUrl: "https://github.com/settings/installations/7206",
          id: Number(id),
          repositorySelection: "selected",
        }),
      ),
    ).resolves.toBeUndefined();

    await expect(
      prisma.githubInstallation.findUniqueOrThrow({ where: { id } }),
    ).resolves.toMatchObject({
      accountLogin: SEEDED.accountLogin,
      htmlUrl: SEEDED.htmlUrl,
      isSuspended: true,
      repositorySelection: SEEDED.repositorySelection,
    });
  });

  // breaks when: the handler starts creating a missing installation instead of only updating
  it("does not create an installation when a created event arrives for an unknown id", async () => {
    const id = 7207n;

    await expect(
      handleInstallationEvent(
        payloadFor({
          account: ACCOUNT,
          action: "created",
          htmlUrl: "https://github.com/settings/installations/7207",
          id: Number(id),
          repositorySelection: "selected",
        }),
      ),
    ).resolves.toBeUndefined();

    await expect(prisma.githubInstallation.findUnique({ where: { id } })).resolves.toBeNull();
  });

  // breaks when: the 39-character slice is removed, so the login is written at full length
  it("truncates an account login to the 39-character column limit", async () => {
    const id = 7208n;
    const longLogin = "abcdefghijklmnopqrstuvwxyz0123456789abcdef";
    await seedInstallation({
      id,
      isSuspended: false,
      userId: owner.user.id,
      workspaceId: owner.workspace.id,
    });

    await handleInstallationEvent(
      payloadFor({
        account: { avatar_url: ACCOUNT.avatar_url, login: longLogin },
        action: "created",
        htmlUrl: "https://github.com/settings/installations/7208",
        id: Number(id),
        repositorySelection: "selected",
      }),
    );

    const row = await prisma.githubInstallation.findUniqueOrThrow({ where: { id } });
    expect(row.accountLogin).toHaveLength(39);
    expect(row.accountLogin).toBe("abcdefghijklmnopqrstuvwxyz0123456789abc");
  });

  // breaks when: the repository-selection normalisation is removed, so "all" reaches the enum column
  it("normalises a lowercase repository selection to the enum value", async () => {
    const id = 7209n;
    await seedInstallation({
      id,
      isSuspended: false,
      repositorySelection: "SELECTED",
      userId: owner.user.id,
      workspaceId: owner.workspace.id,
    });

    await handleInstallationEvent(
      payloadFor({
        account: ACCOUNT,
        action: "created",
        htmlUrl: "https://github.com/settings/installations/7209",
        id: Number(id),
        repositorySelection: "all",
      }),
    );

    await expect(
      prisma.githubInstallation.findUniqueOrThrow({ where: { id } }),
    ).resolves.toMatchObject({ repositorySelection: "ALL" });
  });

  // breaks when: the !("login" in account) guard is removed, so account.login is undefined and .slice throws
  it("leaves the stored installation untouched when the account has no login", async () => {
    const id = 7210n;
    await seedInstallation({
      id,
      isSuspended: true,
      userId: owner.user.id,
      workspaceId: owner.workspace.id,
    });

    await expect(
      handleInstallationEvent(
        payloadFor({
          account: { avatar_url: "https://avatars.githubusercontent.com/u/777" },
          action: "created",
          htmlUrl: "https://github.com/settings/installations/7210",
          id: Number(id),
          repositorySelection: "selected",
        }),
      ),
    ).resolves.toBeUndefined();

    await expect(
      prisma.githubInstallation.findUniqueOrThrow({ where: { id } }),
    ).resolves.toMatchObject({
      accountLogin: SEEDED.accountLogin,
      isSuspended: true,
    });
  });
});
