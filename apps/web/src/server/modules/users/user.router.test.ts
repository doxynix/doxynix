import { beforeEach, describe, expect, it, vi } from "vitest";

import { ACTOR_ID, SESSION_ID as ACTOR_SESSION_ID } from "../wiring-test-context";
import { userRouter } from "./user.router";

const USER_ID = ACTOR_ID;
const SESSION_ID = ACTOR_SESSION_ID;
const OTHER_SESSION_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4b03";

const mocks = vi.hoisted(() => ({
  completeOnboarding: vi.fn(),
  deleteAccount: vi.fn(),
  getActiveSessions: vi.fn(),
  removeAvatar: vi.fn(),
  revokeOtherSessions: vi.fn(),
  revokeSession: vi.fn(),
  saveOnboardingIdentity: vi.fn(),
  setOnboardingChecklistCollapsed: vi.fn(),
}));

const dbs = vi.hoisted(() => ({
  policy: { kind: "policy" },
  raw: { kind: "raw" },
}));

vi.mock("@zenstackhq/runtime", () => ({ enhance: () => dbs.policy }));
vi.mock("./user.service", () => ({
  userService: {
    deleteAccount: mocks.deleteAccount,
    getActiveSessions: mocks.getActiveSessions,
    removeAvatar: mocks.removeAvatar,
    revokeOtherSessions: mocks.revokeOtherSessions,
    revokeSession: mocks.revokeSession,
  },
}));
vi.mock("./onboarding.service", () => ({
  onboardingService: {
    completeOnboarding: mocks.completeOnboarding,
    saveOnboardingIdentity: mocks.saveOnboardingIdentity,
    setOnboardingChecklistCollapsed: mocks.setOnboardingChecklistCollapsed,
  },
}));

function caller(sessionId = SESSION_ID) {
  return userRouter.createCaller({
    apiKeyScopes: undefined,
    db: {},
    prisma: dbs.raw,
    redis: {},
    req: new Request("https://doxynix.test/api/trpc"),
    requestInfo: { requestId: "req-wiring" },
    session: {
      session: { id: sessionId },
      user: { banned: false, id: USER_ID, name: "Actor", role: "USER" },
    },
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.completeOnboarding.mockResolvedValue({ success: true });
  mocks.deleteAccount.mockResolvedValue({ success: true });
  mocks.getActiveSessions.mockResolvedValue({ items: [], meta: { hasNextPage: false } });
  mocks.removeAvatar.mockResolvedValue({ success: true });
  mocks.revokeOtherSessions.mockResolvedValue({ success: true });
  mocks.revokeSession.mockResolvedValue({ success: true });
  mocks.saveOnboardingIdentity.mockResolvedValue({ success: true });
  mocks.setOnboardingChecklistCollapsed.mockResolvedValue({ success: true });
});

describe("user router wiring", () => {
  // breaks when: the actor user id and the actor session id are swapped, which would revoke the
  // wrong scope for every caller.
  it("revokeOtherSessions passes the user id before the session id", async () => {
    await caller().revokeOtherSessions();

    expect(mocks.revokeOtherSessions).toHaveBeenCalledWith(USER_ID, SESSION_ID);
  });

  // breaks when: the target session id and the actor user id are swapped.
  it("revokeSession passes the user id before the requested session id", async () => {
    await caller().revokeSession({ sessionId: OTHER_SESSION_ID });

    expect(mocks.revokeSession).toHaveBeenCalledWith(USER_ID, OTHER_SESSION_ID);
  });

  // breaks when: the actor id replaces the requested id, or the boolean is dropped.
  it("completeOnboarding passes the user id and the skipped flag", async () => {
    await caller().completeOnboarding({ skipped: true });

    expect(mocks.completeOnboarding).toHaveBeenCalledWith(dbs.policy, USER_ID, true);
  });

  it("setOnboardingChecklistCollapsed passes the user id and the collapsed flag", async () => {
    await caller().setOnboardingChecklistCollapsed({ collapsed: false });

    expect(mocks.setOnboardingChecklistCollapsed).toHaveBeenCalledWith(dbs.policy, USER_ID, false);
  });

  it("deleteAccount acts on the caller's own account only", async () => {
    await caller().deleteAccount({});

    expect(mocks.deleteAccount).toHaveBeenCalledWith(dbs.policy, USER_ID);
  });

  it("removeAvatar acts on the caller's own account only", async () => {
    await caller().removeAvatar();

    expect(mocks.removeAvatar).toHaveBeenCalledWith(dbs.policy, USER_ID);
  });

  // breaks when: the api-key session flag is always false, so an API-key caller is treated as a
  // browser session when listing active sessions.
  it("getActiveSessions tells the service whether the caller is an api-key session", async () => {
    await caller("api-key").getActiveSessions({});

    expect(mocks.getActiveSessions).toHaveBeenCalledWith(
      dbs.policy,
      USER_ID,
      true,
      expect.any(Object),
    );

    vi.clearAllMocks();
    mocks.getActiveSessions.mockResolvedValue({ items: [], meta: { hasNextPage: false } });
    await caller().getActiveSessions({});

    expect(mocks.getActiveSessions).toHaveBeenCalledWith(
      dbs.policy,
      USER_ID,
      false,
      expect.any(Object),
    );
  });

  it("saveOnboardingIdentity passes the caller's id and the payload unchanged", async () => {
    const input = { intent: "ARCHITECTURE" as const, name: "Actor" };

    await caller().saveOnboardingIdentity(input);

    expect(mocks.saveOnboardingIdentity).toHaveBeenCalledWith(dbs.policy, USER_ID, input);
  });
});
