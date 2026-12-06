import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as Portal from "./billing.portal";
import { portalReturnUrl } from "./billing.portal";
import { billingRouter } from "./billing.router";

const USER_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4d01";
const WORKSPACE_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4d02";
const REQUEST_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4d03";

const mocks = vi.hoisted(() => ({
  createCheckoutSession: vi.fn(),
  createPortalSession: vi.fn(),
  resolveWorkspace: vi.fn(),
}));

// Billing reads the raw client on purpose; the enhanced one is a different object so a resolver
// that starts using `ctx.db` fails the identity assertion.
const dbs = vi.hoisted(() => ({
  policy: { kind: "policy" },
  raw: { kind: "raw" },
}));

vi.mock("@zenstackhq/runtime", () => ({ enhance: () => dbs.policy }));
vi.mock("@/server/core/workspaces/resolve-workspace", () => ({
  resolveWorkspace: mocks.resolveWorkspace,
}));
vi.mock("./billing.checkout", () => ({
  createCheckoutSession: mocks.createCheckoutSession,
}));
vi.mock("./billing.portal", async (importOriginal) => ({
  ...(await importOriginal<typeof Portal>()),
  createPortalSession: mocks.createPortalSession,
}));

function caller() {
  return billingRouter.createCaller({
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
  mocks.createCheckoutSession.mockResolvedValue({
    sessionId: "cs_test_1",
    url: "https://checkout.stripe.test/cs_test_1",
  });
  mocks.createPortalSession.mockResolvedValue({ url: "https://billing.stripe.test/session" });
});

describe("billing router wiring", () => {
  it("createCheckout passes the actor user id, the workspace id and the request id", async () => {
    // breaks when: `actorUserId`, `workspaceId` or `requestId` is swapped for another id, or the
    // policy client is passed instead of the raw one.
    await caller().createCheckout({ requestId: REQUEST_ID });

    expect(mocks.createCheckoutSession).toHaveBeenCalledWith({
      actorUserId: USER_ID,
      db: dbs.raw,
      requestId: REQUEST_ID,
      workspaceId: WORKSPACE_ID,
    });
  });

  it("createPortalSession passes the workspace id and the request id, not one for the other", async () => {
    // breaks when: `workspaceId` and `requestId` are swapped, or the return path is built from the
    // workspace instead of the requested path.
    await caller().createPortalSession({
      requestId: REQUEST_ID,
      returnPath: "/dashboard/settings/billing",
    });

    expect(mocks.createPortalSession).toHaveBeenCalledWith({
      db: dbs.raw,
      requestId: REQUEST_ID,
      returnUrl: portalReturnUrl("/dashboard/settings/billing"),
      workspaceId: WORKSPACE_ID,
    });
  });

  it("createPortalSession defaults the return url to the members page", async () => {
    // breaks when: the default return path drifts from the members page.
    await caller().createPortalSession({ requestId: REQUEST_ID });

    expect(mocks.createPortalSession).toHaveBeenCalledWith(
      expect.objectContaining({
        returnUrl: portalReturnUrl("/dashboard/settings/members"),
      }),
    );
  });
});
