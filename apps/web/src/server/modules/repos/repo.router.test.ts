import { beforeEach, describe, expect, it, vi } from "vitest";

import { repoRouter } from "./repo.router";

const USER_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4b01";
const WORKSPACE_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4b02";
const REPO_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4b03";

const mocks = vi.hoisted(() => ({
  delete: vi.fn(),
  deleteAll: vi.fn(),
  resolveWorkspace: vi.fn(),
}));

// Distinct sentinels so a resolver that reaches for `ctx.prisma` fails the identity assertion.
const dbs = vi.hoisted(() => ({
  policy: { kind: "policy" },
  raw: { kind: "raw" },
}));

vi.mock("@zenstackhq/runtime", () => ({ enhance: () => dbs.policy }));
vi.mock("@/server/core/workspaces/resolve-workspace", () => ({
  resolveWorkspace: mocks.resolveWorkspace,
}));
vi.mock("./repo.service", () => ({
  repoService: { delete: mocks.delete, deleteAll: mocks.deleteAll },
}));

function caller() {
  return repoRouter.createCaller({
    apiKeyScopes: undefined,
    db: {},
    prisma: dbs.raw,
    redis: {},
    req: new Request("https://doxynix.test/api/trpc"),
    requestInfo: { requestId: "req-wiring" },
    session: {
      session: { id: "session-1" },
      user: { banned: false, id: USER_ID, name: "Member", role: "USER" },
    },
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveWorkspace.mockResolvedValue({
    id: WORKSPACE_ID,
    reset: false,
    role: "MEMBER",
  });
  mocks.delete.mockResolvedValue({ success: true });
  mocks.deleteAll.mockResolvedValue({ success: true });
});

describe("repo router wiring", () => {
  it("delete passes the repo id, then the workspace id, then the user id", async () => {
    // breaks when: any two of the three same-typed ids in `repoService.delete` are swapped.
    await caller().delete({ id: REPO_ID });

    expect(mocks.delete).toHaveBeenCalledWith(dbs.policy, REPO_ID, WORKSPACE_ID, USER_ID);
  });

  it("deleteAll passes the workspace id before the user id", async () => {
    // breaks when: `repoService.deleteAll` swaps the workspace id with the acting user id.
    await caller().deleteAll({});

    expect(mocks.deleteAll).toHaveBeenCalledWith(dbs.policy, WORKSPACE_ID, USER_ID);
  });
});
