import { beforeEach, describe, expect, it, vi } from "vitest";

import { adminReviewRouter } from "./analysis/admin-review.router";
import { analysisRouter } from "./analysis/analysis.router";
import { analyticsRouter } from "./analytics/analytics.router";
import { apiKeyRouter } from "./api-keys/api-key.router";
import { adminAuditRouter } from "./audit-logs/admin-audit.router";
import { auditRouter } from "./audit-logs/audit.router";
import { bannedEmailRouter } from "./banned-emails/banned-email.router";
import { notificationRouter } from "./notifications/notifications.router";
import { githubAppRouter } from "./repos/github-app.router";
import { githubBrowseRouter } from "./repos/github-browse.router";
import { repoRouter } from "./repos/repo.router";
import { healthRouter } from "./system/health.router";
import { adminUserRouter } from "./users/admin-user.router";
import { userRouter } from "./users/user.router";
import { workspaceRouter } from "./workspaces/workspace.router";

const mocks = vi.hoisted(() => ({
  previewInvite: vi.fn(() => ({ valid: false, workspaceName: null })),
  resolveWorkspace: vi.fn(),
}));

// Only the boundaries are stubbed: ZenStack's policy client, workspace resolution and the one
// public procedure that would otherwise open a real database connection.
vi.mock("@zenstackhq/runtime", () => ({ enhance: (db: unknown) => db }));
vi.mock("@/server/core/workspaces/resolve-workspace", () => ({
  resolveWorkspace: mocks.resolveWorkspace,
}));
vi.mock("@/server/modules/workspaces/workspace.service", () => ({
  workspaceService: { previewInvite: mocks.previewInvite },
}));

type Level = "admin" | "authenticated" | "entitled" | "owner" | "public" | "workspace";

type RouterLike = {
  _def: { procedures: Record<string, unknown> };
  createCaller: (ctx: unknown) => unknown;
};

type RouterSpec = {
  name: string;
  procedures: Record<string, Level>;
  router: RouterLike;
};

const asRouter = (router: unknown): RouterLike => router as RouterLike;

// `entitled` is `workspaceProcedure` plus the metered-access gate; it is strict enough that a member
// check would have to reach the entitlement reader, so it is verified structurally by the surface
// test rather than by a live member call.
const ROUTERS: RouterSpec[] = [
  {
    name: "users.adminUser",
    procedures: {
      deleteUser: "admin",
      getDetail: "admin",
      list: "admin",
      listSessions: "admin",
      revokeSession: "admin",
      setBanned: "admin",
      setRole: "admin",
    },
    router: asRouter(adminUserRouter),
  },
  {
    name: "users.user",
    procedures: {
      completeOnboarding: "authenticated",
      deleteAccount: "authenticated",
      disconnectAccount: "authenticated",
      getActiveSessions: "authenticated",
      getAppearance: "authenticated",
      getLinkedAccounts: "authenticated",
      getOnboardingState: "authenticated",
      me: "authenticated",
      removeAvatar: "authenticated",
      revokeOtherSessions: "authenticated",
      revokeSession: "authenticated",
      saveOnboardingIdentity: "authenticated",
      setOnboardingChecklistCollapsed: "authenticated",
      updateAppearance: "authenticated",
      updateUser: "authenticated",
    },
    router: asRouter(userRouter),
  },
  {
    name: "banned-emails.bannedEmail",
    procedures: {
      create: "admin",
      list: "admin",
      remove: "admin",
    },
    router: asRouter(bannedEmailRouter),
  },
  {
    name: "audit-logs.adminAudit",
    procedures: {
      detail: "admin",
      list: "admin",
      payloadHtml: "admin",
    },
    router: asRouter(adminAuditRouter),
  },
  {
    name: "audit-logs.audit",
    procedures: {
      getActivityLogs: "authenticated",
      getLogPayloadHtml: "authenticated",
    },
    router: asRouter(auditRouter),
  },
  {
    name: "workspaces.workspace",
    procedures: {
      acceptInvite: "authenticated",
      addMember: "owner",
      createInvite: "owner",
      members: "workspace",
      myWorkspaces: "authenticated",
      previewInvite: "public",
      removeMember: "owner",
      seatPreview: "owner",
      switchWorkspace: "authenticated",
    },
    router: asRouter(workspaceRouter),
  },
  {
    name: "repos.repo",
    procedures: {
      create: "workspace",
      delete: "workspace",
      deleteAll: "workspace",
      deleteByOwner: "workspace",
      getAll: "workspace",
      getByName: "workspace",
      getByOwner: "workspace",
      getSlim: "workspace",
    },
    router: asRouter(repoRouter),
  },
  {
    name: "repos.githubApp",
    procedures: {
      getGithubInstallUrl: "owner",
      getMyGithubRepos: "workspace",
      saveInstallation: "workspace",
    },
    router: asRouter(githubAppRouter),
  },
  {
    name: "repos.githubBrowse",
    procedures: {
      getBranches: "authenticated",
      getFileContent: "workspace",
      getRepoFiles: "authenticated",
      searchGithub: "authenticated",
    },
    router: asRouter(githubBrowseRouter),
  },
  {
    name: "notifications.notification",
    procedures: {
      deleteOne: "authenticated",
      deleteRead: "authenticated",
      getAll: "authenticated",
      getFeed: "authenticated",
      getStats: "authenticated",
      markAllAsRead: "authenticated",
      markAs: "authenticated",
    },
    router: asRouter(notificationRouter),
  },
  {
    name: "api-keys.apiKey",
    procedures: {
      create: "workspace",
      list: "workspace",
      listArchived: "workspace",
      revoke: "workspace",
      rotate: "workspace",
      touch: "workspace",
      update: "workspace",
    },
    router: asRouter(apiKeyRouter),
  },
  {
    name: "analytics.analytics",
    procedures: {
      getDashboardStats: "workspace",
      getTrends: "workspace",
    },
    router: asRouter(analyticsRouter),
  },
  {
    name: "system.health",
    procedures: {
      check: "public",
    },
    router: asRouter(healthRouter),
  },
  {
    name: "analysis.adminReview",
    procedures: {
      detail: "admin",
      list: "admin",
      listFixes: "admin",
    },
    router: asRouter(adminReviewRouter),
  },
  {
    name: "analysis",
    procedures: {
      analyze: "entitled",
      applyFix: "entitled",
      cancel: "workspace",
      clearStaging: "workspace",
      configureRepository: "workspace",
      createFix: "entitled",
      documentFile: "entitled",
      fixAllComments: "entitled",
      getAnalysis: "workspace",
      getAvailableDocs: "workspace",
      getById: "workspace",
      getByPRNumber: "workspace",
      getByRepository: "workspace",
      getComments: "workspace",
      getDetailedMetrics: "workspace",
      getDocumentContent: "workspace",
      getFileActionResult: "authenticated",
      getHistory: "workspace",
      getLatest: "workspace",
      getNodeContext: "workspace",
      getRepoConfig: "workspace",
      getStagedFiles: "workspace",
      getStructureMap: "workspace",
      getStructureNode: "workspace",
      getVersionRef: "workspace",
      getWithGraphLinks: "workspace",
      getWorkspace: "workspace",
      highlightFile: "authenticated",
      listByRepository: "workspace",
      listFixes: "workspace",
      openPullRequest: "workspace",
      pinAuditToDocs: "workspace",
      postCommentToPR: "workspace",
      quickFileAudit: "entitled",
      searchWorkspace: "workspace",
      stageFile: "workspace",
      stageGeneratedFix: "workspace",
      unstageFile: "workspace",
    },
    router: asRouter(analysisRouter),
  },
];

function contextFor(session: "anonymous" | "member") {
  return {
    db: {},
    prisma: { $queryRawTyped: vi.fn().mockResolvedValue([{ ok: 1 }]) },
    redis: {},
    req: new Request("https://doxynix.test/api/trpc"),
    requestInfo: { requestId: "req-authz" },
    session:
      session === "anonymous"
        ? null
        : {
            session: { id: "session-1" },
            user: { banned: false, id: "user-1", name: "Member", role: "USER" },
          },
  } as never;
}

function call(spec: RouterSpec, session: "anonymous" | "member", name: string) {
  const caller = spec.router.createCaller(contextFor(session)) as Record<
    string,
    (input?: unknown) => Promise<unknown>
  >;
  const procedure = caller[name];

  if (procedure == null) {
    throw new Error(`${spec.name}.${name} is missing from the caller`);
  }

  return procedure({});
}

async function outcomeOf(spec: RouterSpec, name: string): Promise<string> {
  return call(spec, "anonymous", name).then(
    () => "resolved",
    (error: unknown) => (error as { code?: string }).code ?? "UNKNOWN",
  );
}

describe("router authorization table", () => {
  beforeEach(() => {
    mocks.resolveWorkspace.mockReturnValue({ id: "ws-1", reset: false, role: "MEMBER" });
  });

  it("covers every router the table names", () => {
    expect(ROUTERS.map((spec) => spec.name)).toEqual([
      "users.adminUser",
      "users.user",
      "banned-emails.bannedEmail",
      "audit-logs.adminAudit",
      "audit-logs.audit",
      "workspaces.workspace",
      "repos.repo",
      "repos.githubApp",
      "repos.githubBrowse",
      "notifications.notification",
      "api-keys.apiKey",
      "analytics.analytics",
      "system.health",
      "analysis.adminReview",
      "analysis",
    ]);
  });

  for (const spec of ROUTERS) {
    const entries = Object.entries(spec.procedures);
    const publicCases = entries.filter(([, level]) => level === "public");
    const gatedCases = entries.filter(([, level]) => level !== "public");
    const ownerCases = entries.filter(([, level]) => level === "owner");
    const adminCases = entries.filter(([, level]) => level === "admin");

    it(`${spec.name} exposes exactly the procedures declared in the table`, () => {
      // breaks when: a procedure is added, removed or renamed without updating the table.
      expect(Object.keys(spec.router._def.procedures).sort()).toStrictEqual(
        Object.keys(spec.procedures).sort(),
      );
    });

    for (const [procedure] of publicCases) {
      it(`${spec.name}.${procedure} is reachable without a session`, async () => {
        const code = await outcomeOf(spec, procedure);

        expect(code).not.toBe("UNAUTHORIZED");
        expect(code).not.toBe("FORBIDDEN");
      });
    }

    for (const [procedure] of gatedCases) {
      it(`${spec.name}.${procedure} rejects an anonymous caller with UNAUTHORIZED`, async () => {
        await expect(call(spec, "anonymous", procedure)).rejects.toMatchObject({
          code: "UNAUTHORIZED",
        });
      });
    }

    for (const [procedure] of ownerCases) {
      it(`${spec.name}.${procedure} rejects a MEMBER with the owner gate`, async () => {
        await expect(call(spec, "member", procedure)).rejects.toMatchObject({
          code: "FORBIDDEN",
          message: "Owner rights required",
        });
      });
    }

    for (const [procedure] of adminCases) {
      it(`${spec.name}.${procedure} rejects a non-admin MEMBER with the admin gate`, async () => {
        await expect(call(spec, "member", procedure)).rejects.toMatchObject({
          code: "FORBIDDEN",
          message: "Admin rights required",
        });
      });
    }
  }
});
