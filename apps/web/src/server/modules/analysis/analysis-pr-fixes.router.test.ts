import { beforeEach, describe, expect, it, vi } from "vitest";

import { ACTOR_ID, FIX_ID, REPO_ID, WORKSPACE_ID } from "../wiring-test-context";
import { analysisRouter } from "./analysis.router";

const mocks = vi.hoisted(() => ({
  applyFix: vi.fn(),
  clearStaging: vi.fn(),
  getConfig: vi.fn(),
  getStagedFiles: vi.fn(),
  getWorkspaceEntitlement: vi.fn(),
  resolveWorkspace: vi.fn(),
  stageFile: vi.fn(),
  unstageFile: vi.fn(),
}));

const dbs = vi.hoisted(() => ({
  policy: { kind: "policy" },
  raw: { kind: "raw" },
}));

vi.mock("@zenstackhq/runtime", () => ({ enhance: () => dbs.policy }));
vi.mock("@/server/core/workspaces/resolve-workspace", () => ({
  resolveWorkspace: mocks.resolveWorkspace,
}));
vi.mock("@/server/core/entitlements", () => ({
  getWorkspaceEntitlement: mocks.getWorkspaceEntitlement,
}));
vi.mock("./services/fixes.service", () => ({
  fixesService: { applyFix: mocks.applyFix },
}));
vi.mock("./services/staging.service", () => ({
  stagingService: {
    clearStaging: mocks.clearStaging,
    getStagedFiles: mocks.getStagedFiles,
    stageFile: mocks.stageFile,
    unstageFile: mocks.unstageFile,
  },
}));
vi.mock("./logic/pr-config", () => ({
  PRConfigService: { getConfig: mocks.getConfig },
}));

function caller() {
  return analysisRouter.createCaller({
    apiKeyScopes: undefined,
    db: {},
    prisma: dbs.raw,
    redis: {},
    req: new Request("https://doxynix.test/api/trpc"),
    requestInfo: { requestId: "req-wiring" },
    session: {
      session: { id: "session-1" },
      user: { banned: false, id: ACTOR_ID, name: "Member", role: "USER" },
    },
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveWorkspace.mockResolvedValue({ id: WORKSPACE_ID, reset: false, role: "MEMBER" });
  mocks.getWorkspaceEntitlement.mockResolvedValue({ hasAccess: true });
  mocks.applyFix.mockResolvedValue({ success: true });
  mocks.clearStaging.mockResolvedValue({ success: true });
  mocks.getStagedFiles.mockResolvedValue({ files: [] });
  mocks.stageFile.mockResolvedValue({ stagedCount: 1, success: true });
  mocks.unstageFile.mockResolvedValue({ stagedCount: 0, success: true });
  mocks.getConfig.mockResolvedValue({ repoId: REPO_ID });
});

describe("analysis pr-fixes router wiring", () => {
  // breaks when: the workspace id, the acting user and the repository id are reordered, which would
  // clear or read another repository's staging area.
  it.each([
    ["clearStaging", "clearStaging"],
    ["getStagedFiles", "getStagedFiles"],
  ] as const)("%s passes workspace, then actor, then repo", async (procedure, service) => {
    await caller()[procedure]({ repoId: REPO_ID });

    expect(mocks[service]).toHaveBeenCalledWith(dbs.policy, WORKSPACE_ID, ACTOR_ID, REPO_ID);
  });

  // breaks when: the repo id and the path/content trade places, staging content under another path.
  it("stageFile passes workspace, actor, repo, path and content in order", async () => {
    await caller().stageFile({ content: "const a = 1;", filePath: "src/a.ts", repoId: REPO_ID });

    expect(mocks.stageFile).toHaveBeenCalledWith(
      dbs.policy,
      WORKSPACE_ID,
      ACTOR_ID,
      REPO_ID,
      "src/a.ts",
      "const a = 1;",
    );
  });

  // breaks when: the path and the repo id trade places, removing the wrong staged key.
  it("unstageFile passes workspace, actor, repo and path in order", async () => {
    await caller().unstageFile({ filePath: "src/a.ts", repoId: REPO_ID });

    expect(mocks.unstageFile).toHaveBeenCalledWith(
      dbs.policy,
      WORKSPACE_ID,
      ACTOR_ID,
      REPO_ID,
      "src/a.ts",
    );
  });

  // breaks when: the repo id and the workspace id are swapped on the config read.
  it("getRepoConfig passes the repo id, the workspace id, then the client", async () => {
    await caller().getRepoConfig({ repoId: REPO_ID });

    expect(mocks.getConfig).toHaveBeenCalledWith(REPO_ID, WORKSPACE_ID, dbs.policy);
  });

  // breaks when: the actor user id and the workspace id trade places in the fix call.
  it("applyFix passes the user id before the input and the workspace id after it", async () => {
    await caller().applyFix({
      branch: "main",
      fixedFiles: [{ filePath: "src/a.ts", newContent: "const a = 1;" }],
      fixId: FIX_ID,
      repoId: REPO_ID,
      title: "Fix the null path",
    });

    expect(mocks.applyFix).toHaveBeenCalledWith(
      dbs.policy,
      expect.anything(),
      ACTOR_ID,
      expect.any(Object),
      WORKSPACE_ID,
    );
  });
});
