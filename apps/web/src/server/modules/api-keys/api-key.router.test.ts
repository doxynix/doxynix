import type { CreateApiKeyInput } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiKeyRouter } from "./api-key.router";

const USER_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4c01";
const WORKSPACE_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4c02";
const API_KEY_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4c03";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  resolveWorkspace: vi.fn(),
  revoke: vi.fn(),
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
vi.mock("./api-key.service", () => ({
  apiKeyService: { create: mocks.create, revoke: mocks.revoke },
}));

function caller() {
  return apiKeyRouter.createCaller({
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
  mocks.create.mockResolvedValue({ key: "dxnx_test_key" });
  mocks.revoke.mockResolvedValue({ success: true });
});

describe("api-key router wiring", () => {
  it("create passes the user id before the workspace id, then the validated input", async () => {
    // breaks when: `apiKeyService.create` swaps the user id with the workspace id, or passes
    // `ctx.db` where the raw client is expected.
    const input: CreateApiKeyInput = { name: "CI", scopes: ["CLI"] };

    await caller().create(input);

    expect(mocks.create).toHaveBeenCalledWith(dbs.policy, USER_ID, WORKSPACE_ID, input);
  });

  it("revoke passes the key id, then the user id, then the workspace id", async () => {
    // breaks when: any two of the three same-typed ids in `apiKeyService.revoke` are swapped.
    await caller().revoke({ id: API_KEY_ID });

    expect(mocks.revoke).toHaveBeenCalledWith(dbs.policy, API_KEY_ID, USER_ID, WORKSPACE_ID);
  });
});
