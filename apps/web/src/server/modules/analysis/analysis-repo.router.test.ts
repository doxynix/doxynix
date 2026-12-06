import { beforeEach, describe, expect, it, vi } from "vitest";

import { ACTOR_ID, ANALYSIS_ID, REPO_ID, WORKSPACE_ID } from "../wiring-test-context";
import { analysisRouter } from "./analysis.router";

const NODE_ID = "group:src/features";
const AID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4c01";

const mocks = vi.hoisted(() => ({
  getAnalysis: vi.fn(),
  getStructureMap: vi.fn(),
  getStructureNode: vi.fn(),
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
vi.mock("./services/pr-impact.service", () => ({
  prImpactService: { getAnalysis: mocks.getAnalysis },
}));
vi.mock("./services/workspace.service", () => ({
  workspaceService: {
    getStructureMap: mocks.getStructureMap,
    getStructureNode: mocks.getStructureNode,
  },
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
  mocks.getAnalysis.mockResolvedValue({ analysisId: ANALYSIS_ID });
  mocks.getStructureMap.mockResolvedValue({ groups: [] });
  mocks.getStructureNode.mockResolvedValue({ node: null });
});

describe("analysis repo router wiring", () => {
  // breaks when: the analysis id and the workspace id are swapped.
  it("getAnalysis passes the analysis id before the workspace id", async () => {
    await caller().getAnalysis({ analysisId: ANALYSIS_ID });

    expect(mocks.getAnalysis).toHaveBeenCalledWith(dbs.policy, ANALYSIS_ID, WORKSPACE_ID);
  });

  // breaks when: the repo id and the workspace id are swapped on the structure map call.
  it("getStructureMap passes the repo id before the workspace id and the aid", async () => {
    await caller().getStructureMap({ aid: AID, repoId: REPO_ID });

    expect(mocks.getStructureMap).toHaveBeenCalledWith(dbs.policy, REPO_ID, WORKSPACE_ID, AID);
  });

  // breaks when: any of the four same-typed ids in getStructureNode trade places.
  it("getStructureNode passes repo, node, workspace and aid in that order", async () => {
    await caller().getStructureNode({ aid: AID, nodeId: NODE_ID, repoId: REPO_ID });

    expect(mocks.getStructureNode).toHaveBeenCalledWith(
      dbs.policy,
      REPO_ID,
      NODE_ID,
      WORKSPACE_ID,
      AID,
    );
  });
});
