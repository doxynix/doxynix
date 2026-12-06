import { beforeEach, describe, expect, it, vi } from "vitest";

import { ACTOR_ID } from "../wiring-test-context";
import { auditRouter } from "./audit.router";

const LOG_ID = "0195b1b2-c3d4-7e5f-8a9b-0c1d2e3f4f01";

const mocks = vi.hoisted(() => ({
  getActivityLogs: vi.fn(),
  getLogPayloadHtml: vi.fn(),
}));

const dbs = vi.hoisted(() => ({
  policy: { kind: "policy" },
  raw: { kind: "raw" },
}));

vi.mock("@zenstackhq/runtime", () => ({ enhance: () => dbs.policy }));
vi.mock("./audit.service", () => ({
  auditService: {
    getActivityLogs: mocks.getActivityLogs,
    getLogPayloadHtml: mocks.getLogPayloadHtml,
  },
}));

function caller() {
  return auditRouter.createCaller({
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
  mocks.getActivityLogs.mockResolvedValue({ items: [], meta: { hasNextPage: false } });
  mocks.getLogPayloadHtml.mockResolvedValue("<pre>payload</pre>");
});

describe("audit router wiring", () => {
  // breaks when: the caller's id and the filter object are swapped or the id is dropped, which would
  // let a user read another account's activity.
  it("getActivityLogs scopes the query to the caller", async () => {
    await caller().getActivityLogs({ limit: 10 });

    expect(mocks.getActivityLogs).toHaveBeenCalledWith(
      dbs.policy,
      ACTOR_ID,
      expect.objectContaining({ limit: 10 }),
    );
  });

  // breaks when: the log id replaces the caller id, so the scope check reads the wrong key.
  it("getLogPayloadHtml passes the caller id before the log id", async () => {
    await caller().getLogPayloadHtml({ logId: LOG_ID });

    expect(mocks.getLogPayloadHtml).toHaveBeenCalledWith(dbs.policy, ACTOR_ID, LOG_ID);
  });
});
