import { beforeEach, describe, expect, it, vi } from "vitest";

import { ACTOR_ID, ANALYSIS_ID, REPO_ID, WORKSPACE_ID } from "../wiring-test-context";
import { analysisRouter } from "./analysis.router";
import type * as Docs from "./services/docs.service";
import type * as FileActions from "./services/file-actions.service";

const AID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4d01";

const mocks = vi.hoisted(() => ({
  documentFile: vi.fn(),
  getAvailableDocs: vi.fn(),
  getDocumentContent: vi.fn(),
  getWorkspaceEntitlement: vi.fn(),
  resolveWorkspace: vi.fn(),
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
vi.mock("./services/file-actions.service", async (importOriginal) => {
  const actual = await importOriginal<typeof FileActions>();

  return {
    ...actual,
    fileActionsService: { ...actual.fileActionsService, documentFile: mocks.documentFile },
  };
});
vi.mock("./services/docs.service", async (importOriginal) => {
  const actual = await importOriginal<typeof Docs>();

  return {
    ...actual,
    docsService: {
      ...actual.docsService,
      getAvailableDocs: mocks.getAvailableDocs,
      getDocumentContent: mocks.getDocumentContent,
    },
  };
});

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
  mocks.documentFile.mockResolvedValue({ success: true });
  mocks.getAvailableDocs.mockResolvedValue({ docs: [] });
  mocks.getDocumentContent.mockResolvedValue({ content: "# Title" });
});

describe("analysis docs router wiring", () => {
  // breaks when: the acting user and the workspace are swapped, so the document is attributed to the
  // wrong tenant.
  it("documentFile passes the user id, the payload, then the workspace id", async () => {
    await caller().documentFile({
      branch: "main",
      content: "# Title",
      path: "docs/guide.md",
      repoId: REPO_ID,
    });

    expect(mocks.documentFile).toHaveBeenCalledWith(
      dbs.policy,
      ACTOR_ID,
      expect.any(Object),
      WORKSPACE_ID,
    );
  });

  // breaks when: the repo id and the workspace id are swapped on the docs lookup.
  it("getAvailableDocs passes the repo id, the workspace id, then the analysis id", async () => {
    await caller().getAvailableDocs({ aid: ANALYSIS_ID, repoId: REPO_ID });

    expect(mocks.getAvailableDocs).toHaveBeenCalledWith(
      dbs.policy,
      REPO_ID,
      WORKSPACE_ID,
      ANALYSIS_ID,
    );
  });

  // breaks when: the repo id and the workspace id trade places, or the optional id/path shift by one.
  it("getDocumentContent passes repo, type, workspace, aid and path in that order", async () => {
    await caller().getDocumentContent({
      aid: AID,
      path: "docs/guide.md",
      repoId: REPO_ID,
      type: "ARCHITECTURE",
    });

    expect(mocks.getDocumentContent).toHaveBeenCalledWith(
      dbs.policy,
      REPO_ID,
      "ARCHITECTURE",
      WORKSPACE_ID,
      AID,
      "docs/guide.md",
    );
  });
});
