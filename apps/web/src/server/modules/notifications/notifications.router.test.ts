import { beforeEach, describe, expect, it, vi } from "vitest";

import { ACTOR_ID, NOTIFICATION_ID } from "../wiring-test-context";
import { notificationRouter } from "./notifications.router";

const mocks = vi.hoisted(() => ({
  deleteOne: vi.fn(),
  markAllAsRead: vi.fn(),
  markAs: vi.fn(),
}));

const dbs = vi.hoisted(() => ({
  policy: { kind: "policy" },
  raw: { kind: "raw" },
}));

vi.mock("@zenstackhq/runtime", () => ({ enhance: () => dbs.policy }));
vi.mock("./notifications.service", () => ({
  notificationsService: {
    deleteOne: mocks.deleteOne,
    markAllAsRead: mocks.markAllAsRead,
    markAs: mocks.markAs,
  },
}));

function caller() {
  return notificationRouter.createCaller({
    apiKeyScopes: undefined,
    db: {},
    prisma: dbs.raw,
    redis: {},
    req: new Request("https://doxynix.test/api/trpc"),
    requestInfo: { requestId: "req-wiring" },
    session: {
      session: { id: "session-1" },
      user: { banned: false, id: ACTOR_ID, name: "Actor", role: "USER" },
    },
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.deleteOne.mockResolvedValue({ success: true });
  mocks.markAllAsRead.mockResolvedValue({ success: true, updatedCount: 2 });
  mocks.markAs.mockResolvedValue({ success: true });
});

describe("notification router wiring", () => {
  // breaks when: the notification id and the acting user id are swapped, which would delete by the
  // wrong key.
  it("deleteOne passes the notification id before the user id", async () => {
    await caller().deleteOne({ id: NOTIFICATION_ID });

    expect(mocks.deleteOne).toHaveBeenCalledWith(dbs.policy, NOTIFICATION_ID, ACTOR_ID);
  });

  // breaks when: the read flag and the user id trade places.
  it("markAs passes the id, the flag, then the user id", async () => {
    await caller().markAs({ id: NOTIFICATION_ID, isRead: true });

    expect(mocks.markAs).toHaveBeenCalledWith(dbs.policy, NOTIFICATION_ID, true, ACTOR_ID);
  });

  it("markAllAsRead passes the filter through and scopes it to the caller", async () => {
    await caller().markAllAsRead({});

    expect(mocks.markAllAsRead).toHaveBeenCalledWith(dbs.policy, expect.any(Object), ACTOR_ID);
  });
});
