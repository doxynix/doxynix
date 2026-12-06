import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as RateLimit from "@/server/core/ratelimit";

import { workspaceRouter } from "./workspace.router";

const USER_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4a01";
const WORKSPACE_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4a02";
const TARGET_USER_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4a03";
const MEMBER_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4a04";

const mocks = vi.hoisted(() => ({
  acceptInvite: vi.fn(),
  addMember: vi.fn(),
  createInvite: vi.fn(),
  limit: vi.fn(),
  removeMember: vi.fn(),
  resolveWorkspace: vi.fn(),
}));

// `enhance` must hand back a different object than `ctx.prisma`, otherwise the tests cannot tell
// the policy client from the raw client.
const dbs = vi.hoisted(() => ({
  policy: { kind: "policy" },
  raw: { kind: "raw" },
}));

vi.mock("@zenstackhq/runtime", () => ({ enhance: () => dbs.policy }));
vi.mock("@/server/core/workspaces/resolve-workspace", () => ({
  resolveWorkspace: mocks.resolveWorkspace,
}));
vi.mock("@/server/core/ratelimit", async (importOriginal) => ({
  ...(await importOriginal<typeof RateLimit>()),
  memberAddLimiter: { limit: mocks.limit },
}));
vi.mock("./workspace.service", () => ({
  workspaceService: {
    acceptInvite: mocks.acceptInvite,
    addMember: mocks.addMember,
    createInvite: mocks.createInvite,
    removeMember: mocks.removeMember,
  },
}));

function caller() {
  return workspaceRouter.createCaller({
    apiKeyScopes: undefined,
    db: {},
    prisma: dbs.raw,
    redis: {},
    req: new Request("https://doxynix.test/api/trpc"),
    requestInfo: { requestId: "req-wiring" },
    session: {
      session: { id: "session-1" },
      user: { banned: false, id: USER_ID, name: "Owner", role: "USER" },
    },
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveWorkspace.mockResolvedValue({
    id: WORKSPACE_ID,
    reset: false,
    role: "OWNER",
  });
  mocks.limit.mockResolvedValue({ success: true });
  mocks.acceptInvite.mockResolvedValue({ workspaceId: WORKSPACE_ID });
  mocks.addMember.mockResolvedValue({
    id: MEMBER_ID,
    role: "MEMBER",
    user: { id: TARGET_USER_ID, image: null, name: "Teammate" },
    userId: TARGET_USER_ID,
  });
  mocks.createInvite.mockResolvedValue({
    emailSent: true,
    expiresAt: new Date("2027-01-01T00:00:00Z"),
    token: "invite-token",
  });
  mocks.removeMember.mockResolvedValue(undefined);
});

describe("workspace router wiring", () => {
  it("passes the invite token before the user id to acceptInvite", async () => {
    // breaks when: `acceptInvite` swaps its two string arguments.
    await caller().acceptInvite({ token: "invite-token-abc" });

    expect(mocks.acceptInvite).toHaveBeenCalledWith("invite-token-abc", USER_ID);
  });

  it("addMember calls the service with the policy client and the active workspace id", async () => {
    // breaks when: the resolver passes `ctx.prisma` or `ctx.session.user.id` instead of `ctx.db`
    // / `ctx.workspace.id`.
    await caller().addMember({ email: "teammate@example.com" });

    expect(mocks.addMember).toHaveBeenCalledWith(dbs.policy, WORKSPACE_ID, "teammate@example.com");
    expect(mocks.limit).toHaveBeenCalledWith(`user:${USER_ID}`);
  });

  it("passes the workspace id before the user id to createInvite", async () => {
    // breaks when: `createInvite` swaps its two leading string arguments.
    await caller().createInvite({ email: "invitee@example.com" });

    expect(mocks.createInvite).toHaveBeenCalledWith(WORKSPACE_ID, USER_ID, {
      email: "invitee@example.com",
      inviterName: "Owner",
    });
    expect(mocks.limit).toHaveBeenCalledWith(`user:${USER_ID}`);
  });

  it("passes the workspace id before the target user id to removeMember", async () => {
    // breaks when: `removeMember` swaps the workspace id with the target member's user id.
    await caller().removeMember({ userId: TARGET_USER_ID });

    expect(mocks.removeMember).toHaveBeenCalledWith(dbs.policy, WORKSPACE_ID, TARGET_USER_ID);
  });

  it("addMember rejects with TOO_MANY_REQUESTS and never reaches the service when the limit denies", async () => {
    // breaks when: the limiter's `success` flag is ignored or the service call is not gated on it.
    mocks.limit.mockResolvedValue({ success: false });

    await expect(caller().addMember({ email: "teammate@example.com" })).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    expect(mocks.addMember).not.toHaveBeenCalled();
  });

  it("createInvite rejects with TOO_MANY_REQUESTS and never reaches the service when the limit denies", async () => {
    // breaks when: the limiter's `success` flag is ignored or the service call is not gated on it.
    mocks.limit.mockResolvedValue({ success: false });

    await expect(caller().createInvite({ email: "invitee@example.com" })).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    expect(mocks.createInvite).not.toHaveBeenCalled();
  });
});

describe("workspace router surface", () => {
  it("exposes no local upgrade procedure", () => {
    // breaks when: an `upgradeToPro`-style procedure is added to the router.
    const names = Object.keys(workspaceRouter._def.procedures);

    // Positive control: an empty or broken `_def` would satisfy the ban below.
    expect(names).toContain("members");
    expect(names.filter((name) => /upgrade/i.test(name))).toStrictEqual([]);
  });
});
