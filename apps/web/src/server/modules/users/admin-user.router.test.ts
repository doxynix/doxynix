import { beforeEach, describe, expect, it, vi } from "vitest";

import { ACTOR_ID, TARGET_USER_ID } from "../wiring-test-context";
import { adminUserRouter } from "./admin-user.router";

const SESSION_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4e01";

const mocks = vi.hoisted(() => ({
  deleteUser: vi.fn(),
  getSessions: vi.fn(),
  revokeSession: vi.fn(),
  setBanned: vi.fn(),
  setRole: vi.fn(),
}));

const dbs = vi.hoisted(() => ({
  policy: { kind: "policy" },
  raw: {
    user: {
      // `adminProcedure` re-reads the admin's second factor from the database before it runs.
      findUnique: vi.fn(async () => ({
        _count: { passkeys: 0 },
        twoFactorEnabled: true,
      })),
    },
  },
}));

vi.mock("@zenstackhq/runtime", () => ({ enhance: () => dbs.policy }));
vi.mock("./admin-user.service", () => ({
  adminUserService: {
    deleteUser: mocks.deleteUser,
    getSessions: mocks.getSessions,
    revokeSession: mocks.revokeSession,
    setBanned: mocks.setBanned,
    setRole: mocks.setRole,
  },
}));

function summary() {
  return {
    banExpires: null,
    banned: false,
    banReason: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    email: "target@example.com",
    emailVerified: true,
    id: TARGET_USER_ID,
    image: null,
    lastLoginMethod: null,
    name: "Target",
    role: "USER" as const,
    twoFactorEnabled: false,
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

function caller() {
  return adminUserRouter.createCaller({
    apiKeyScopes: undefined,
    db: {},
    prisma: dbs.raw,
    redis: {},
    req: new Request("https://doxynix.test/api/trpc", {
      headers: { "x-reauth": "step-up" },
    }),
    requestInfo: { requestId: "req-wiring" },
    session: {
      session: { id: "session-1" },
      user: {
        banned: false,
        id: ACTOR_ID,
        name: "Admin",
        role: "ADMIN",
        twoFactorEnabled: true,
      },
    },
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.deleteUser.mockResolvedValue({ success: true });
  mocks.getSessions.mockResolvedValue({ items: [], meta: { hasNextPage: false } });
  mocks.revokeSession.mockResolvedValue({ success: true });
  mocks.setBanned.mockResolvedValue({ user: summary() });
  mocks.setRole.mockResolvedValue({ user: summary() });
});

describe("admin user router wiring", () => {
  // breaks when: the target id replaces the actor id, so the audit trail and the ownership guard
  // attribute the deletion to the user being deleted.
  it("deleteUser passes the acting admin, not the target", async () => {
    await caller().deleteUser({ id: TARGET_USER_ID });

    expect(mocks.deleteUser).toHaveBeenCalledWith(
      dbs.policy,
      ACTOR_ID,
      expect.objectContaining({ id: TARGET_USER_ID }),
      expect.objectContaining({ twoFactorEnabled: true }),
    );
  });

  // breaks when: the input id is dropped or renamed, so the list shows another user's sessions.
  it("listSessions maps the target id into the service's userId field", async () => {
    await caller().listSessions({ id: TARGET_USER_ID });

    expect(mocks.getSessions).toHaveBeenCalledWith(
      dbs.policy,
      expect.objectContaining({ userId: TARGET_USER_ID }),
    );
  });

  // breaks when: the requested session id and the admin's own id trade places.
  it("revokeSession passes the session id it was asked for", async () => {
    await caller().revokeSession({ sessionId: SESSION_ID });

    expect(mocks.revokeSession).toHaveBeenCalledWith(dbs.policy, SESSION_ID);
  });

  // breaks when: the role change is attributed to the target rather than the acting admin.
  it("setRole passes the acting admin id and the target payload separately", async () => {
    await caller().setRole({ id: TARGET_USER_ID, role: "ADMIN" });

    expect(mocks.setRole).toHaveBeenCalledWith(
      dbs.policy,
      ACTOR_ID,
      expect.objectContaining({ id: TARGET_USER_ID, role: "ADMIN" }),
    );
  });

  // breaks when: the ban is attributed to the target, or the reauth context is lost.
  it("setBanned keeps the acting admin and the reauth context apart from the payload", async () => {
    await caller().setBanned({ banned: true, code: "123456", id: TARGET_USER_ID });

    expect(mocks.setBanned).toHaveBeenCalledWith(
      dbs.policy,
      ACTOR_ID,
      expect.objectContaining({ banned: true, id: TARGET_USER_ID }),
      expect.objectContaining({ twoFactorEnabled: true }),
    );
    expect(mocks.setBanned).not.toHaveBeenCalledWith(
      expect.anything(),
      TARGET_USER_ID,
      expect.anything(),
      expect.anything(),
    );
  });
});
