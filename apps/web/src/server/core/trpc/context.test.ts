import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  prisma: { tag: "prisma" },
  redis: { tag: "redis" },
  verifyAndUseApiKey: vi.fn(),
}));

vi.mock("@/server/core/auth", () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock("@/server/core/auth/verify-api-key", () => ({
  verifyAndUseApiKey: mocks.verifyAndUseApiKey,
}));
vi.mock("../db", () => ({ prisma: mocks.prisma }));
vi.mock("../redis", () => ({ redisClient: mocks.redis }));

import { NextRequest } from "next/server";

import { buildRequestStore, requestContext } from "@/server/utils/request-context";

import { createContext } from "./context";

const USER_ID = "user-1";
const WORKSPACE_ID = "0199a4d2-1c3f-7a1b-9c8d-2f5e6a7b8c9d";

const createdAt = new Date("2026-01-02T03:04:05.000Z");

function apiKeyUser(overrides: Record<string, unknown> = {}) {
  return {
    banned: false,
    createdAt,
    email: "ada@example.com",
    emailVerified: true,
    id: USER_ID,
    image: "https://example.com/ada.png",
    name: "Ada Lovelace",
    role: "USER",
    twoFactorEnabled: false,
    updatedAt: createdAt,
    ...overrides,
  };
}

function apiKeyRecord(overrides: Record<string, unknown> = {}) {
  return {
    scopes: ["CLI"],
    user: apiKeyUser(),
    workspaceId: WORKSPACE_ID,
    ...overrides,
  };
}

function cookieSession() {
  return {
    session: {
      createdAt,
      expiresAt: new Date("2026-01-03T03:04:05.000Z"),
      id: "session-1",
      token: "cookie-token",
      updatedAt: createdAt,
      userId: USER_ID,
    },
    user: apiKeyUser(),
  };
}

function request(headers: Record<string, string> = {}, path = "/api/trpc/repo.list") {
  return new NextRequest(`https://doxynix.test${path}`, { headers });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSession.mockResolvedValue(null);
  mocks.verifyAndUseApiKey.mockResolvedValue(null);
});

describe("createContext without a credential", () => {
  it("returns the raw clients and a null session instead of inventing an identity", async () => {
    const req = request();

    const ctx = await createContext({ req });

    expect(ctx.session).toBeNull();
    expect(ctx.prisma).toBe(mocks.prisma);
    expect(ctx.redis).toBe(mocks.redis);
    expect(ctx.req).toBe(req);
    expect(ctx).not.toHaveProperty("apiKeyScopes");
    expect(ctx).not.toHaveProperty("apiKeyWorkspaceId");
  });

  it("carries the request method, path, anonymized ip and user agent into the request store", async () => {
    const req = request({
      "user-agent": "doxynix-vitest/1.0",
      "x-forwarded-for": "203.0.113.9, 70.41.3.18",
      "x-request-id": "trace-abc",
    });

    const ctx = await createContext({ req });

    expect(ctx.requestInfo.method).toBe("GET");
    expect(ctx.requestInfo.path).toBe("/api/trpc/repo.list");
    expect(ctx.requestInfo.ip).toBe("203.0.113.0");
    expect(ctx.requestInfo.userAgent).toBe("doxynix-vitest/1.0");
    expect(ctx.requestInfo.requestId).toBe("trace-abc");
  });

  it("queries the cookie session store with the incoming headers", async () => {
    const req = request({ cookie: "session=abc" });

    await createContext({ req });

    expect(mocks.verifyAndUseApiKey).not.toHaveBeenCalled();
    expect(mocks.getSession).toHaveBeenCalledWith({ headers: req.headers });
  });

  it("reuses the store the caller already opened instead of rebuilding it", async () => {
    const existing = buildRequestStore({
      method: "POST",
      path: "/api/trpc/batched",
      req: request(),
      requestId: "outer-trace",
    });

    const ctx = await requestContext.run(existing, () => createContext({ req: request() }));

    expect(ctx.requestInfo).toBe(existing);
    expect(ctx.requestInfo.requestId).toBe("outer-trace");
    expect(ctx.requestInfo.path).toBe("/api/trpc/batched");
  });
});

describe("createContext with a bearer token", () => {
  it("turns a valid api key into a synthetic session and exposes its scopes and workspace", async () => {
    mocks.verifyAndUseApiKey.mockResolvedValue(apiKeyRecord());
    const req = request({ authorization: "Bearer dxnx_live_key" });

    const ctx = await createContext({ req });

    expect(mocks.verifyAndUseApiKey).toHaveBeenCalledWith("dxnx_live_key");
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(ctx.session?.session).toMatchObject({
      id: "api-key",
      token: "api-key",
      userId: USER_ID,
    });
    expect(ctx.session?.user).toMatchObject({
      email: "ada@example.com",
      id: USER_ID,
      name: "Ada Lovelace",
      role: "USER",
    });
    expect(ctx.apiKeyScopes).toStrictEqual(["CLI"]);
    expect(ctx.apiKeyWorkspaceId).toBe(WORKSPACE_ID);
  });

  it("records the api key identity and scopes on the request store for logging and policies", async () => {
    mocks.verifyAndUseApiKey.mockResolvedValue(apiKeyRecord());

    const ctx = await createContext({ req: request({ authorization: "Bearer dxnx_live_key" }) });

    expect(ctx.requestInfo.userId).toBe(USER_ID);
    expect(ctx.requestInfo.userRole).toBe("USER");
    expect(ctx.requestInfo.apiKeyScopes).toStrictEqual(["CLI"]);
  });

  it("fills the nullable profile columns a key owner may have", async () => {
    mocks.verifyAndUseApiKey.mockResolvedValue(
      apiKeyRecord({ user: apiKeyUser({ email: null, image: null, name: null }) }),
    );

    const ctx = await createContext({ req: request({ authorization: "Bearer dxnx_live_key" }) });

    expect(ctx.session?.user.email).toBe("");
    expect(ctx.session?.user.image).toBe("");
    expect(ctx.session?.user.name).toBe("User");
  });

  it("falls back to the cookie session when the api key is rejected", async () => {
    const session = cookieSession();
    mocks.getSession.mockResolvedValue(session);

    const ctx = await createContext({ req: request({ authorization: "Bearer dxnx_revoked" }) });

    // The context brands the session user id, so the session is a copy rather than the same object.
    expect(ctx.session).toStrictEqual(session);
    expect(ctx).not.toHaveProperty("apiKeyScopes");
    expect(ctx.requestInfo.userId).toBe(USER_ID);
  });

  it("ignores an authorization header that is not the bearer scheme", async () => {
    await createContext({ req: request({ authorization: "Basic YWRhOnBhc3N3b3Jk" }) });

    expect(mocks.verifyAndUseApiKey).not.toHaveBeenCalled();
    expect(mocks.getSession).toHaveBeenCalledTimes(1);
  });

  it("propagates an api key store failure instead of degrading to an anonymous context", async () => {
    mocks.verifyAndUseApiKey.mockRejectedValue(new Error("api key store unavailable"));

    await expect(
      createContext({ req: request({ authorization: "Bearer dxnx_live_key" }) }),
    ).rejects.toThrow("api key store unavailable");
  });
});

describe("createContext failure handling", () => {
  it("propagates a cookie session lookup failure instead of serving an anonymous context", async () => {
    mocks.getSession.mockRejectedValue(new Error("session store unavailable"));

    await expect(createContext({ req: request({ cookie: "session=abc" }) })).rejects.toThrow(
      "session store unavailable",
    );
  });
});
