import type { NextRequest } from "next/server";
import { initTRPC } from "@trpc/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookieGet: vi.fn(),
  cookies: vi.fn(),
  createContext: vi.fn(),
  findUnique: vi.fn(),
  headers: vi.fn(),
  redis: { tag: "redis" },
}));

vi.mock("next/headers", () => ({ cookies: mocks.cookies, headers: mocks.headers }));
vi.mock("../db", () => ({ prisma: { user: { findUnique: mocks.findUnique } } }));
vi.mock("../redis", () => ({ redisClient: mocks.redis }));
vi.mock("./context", () => ({ createContext: mocks.createContext }));

import { TRPC_PREFIX } from "@/shared/config/env.client";
import { WS_COOKIE, WS_HEADER } from "@/shared/lib/workspace-cookie";

import { buildRequestStore, requestContext } from "@/server/utils/request-context";

type CallerContext = {
  apiKeyScopes?: string[];
  prisma: unknown;
  redis: unknown;
  req: Request;
  requestInfo: { userId?: string };
  session: { user: { id: string } } | null;
};

type Whoami = {
  apiKeyScopes: null | string[];
  requestUserId: null | string;
  sessionUserId: null | string;
  trpcSource: null | string;
  workspaceHeader: null | string;
};

const t = initTRPC.context<CallerContext>().create();
const testRouter = t.router({
  whoami: t.procedure.query(
    ({ ctx }): Whoami => ({
      apiKeyScopes: ctx.apiKeyScopes ?? null,
      requestUserId: ctx.requestInfo.userId ?? null,
      sessionUserId: ctx.session?.user.id ?? null,
      trpcSource: ctx.req.headers.get("x-trpc-source"),
      workspaceHeader: ctx.req.headers.get(WS_HEADER),
    }),
  ),
});

vi.mock("@/server/modules", () => ({ appRouter: testRouter }));

import { api, apiForUser, ctxForRequest, ctxForUser } from "./server";

const USER_ID = "user-1";
const WORKSPACE_ID = "0199a4d2-1c3f-7a1b-9c8d-2f5e6a7b8c9d";
const COOKIE_WORKSPACE_ID = "0199a4d2-2d4e-7b2c-8d9e-3f6a7b8c9d0e";

const createdAt = new Date("2025-12-01T10:00:00.000Z");

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    banned: false,
    createdAt,
    email: "ada@example.com",
    emailVerified: true,
    image: "https://example.com/ada.png",
    name: "Ada Lovelace",
    role: "USER",
    twoFactorEnabled: true,
    updatedAt: createdAt,
    ...overrides,
  };
}

function whoami(caller: unknown): Promise<Whoami> {
  return (caller as { whoami: () => Promise<Whoami> }).whoami();
}

function store(overrides: { apiKeyScopes?: string[]; userId?: string; workspaceId?: string }) {
  return buildRequestStore({
    method: "GET",
    path: "/rsc/page",
    req: new Request("https://doxynix.test/rsc/page"),
    ...overrides,
  });
}

function consultedContext() {
  expect(mocks.createContext).toHaveBeenCalledTimes(1);

  const [args] = mocks.createContext.mock.calls[0] as [{ req: NextRequest }];

  return args.req;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  mocks.findUnique.mockResolvedValue(userRow());
  mocks.cookies.mockResolvedValue({ get: mocks.cookieGet });
  mocks.headers.mockResolvedValue(new Headers({ host: "localhost:3000" }));
  mocks.createContext.mockImplementation(async ({ req }: { req: NextRequest }) => ({
    req,
    requestInfo: {},
  }));
  mocks.cookieGet.mockReturnValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ctxForUser", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-05-01T00:00:00.000Z"));
  });

  it("builds a task session from the user row so a background run acts as that user", async () => {
    const ctx = await ctxForUser(USER_ID);

    expect(ctx.session?.session).toStrictEqual({
      createdAt: new Date("2026-05-01T00:00:00.000Z"),
      expiresAt: new Date("2026-05-02T00:00:00.000Z"),
      id: "task-session",
      token: "task-token",
      updatedAt: new Date("2026-05-01T00:00:00.000Z"),
      userId: USER_ID,
    });
    expect(ctx.session?.user).toMatchObject({
      email: "ada@example.com",
      emailVerified: true,
      id: USER_ID,
      name: "Ada Lovelace",
      role: "USER",
    });
  });

  it("labels the request store as a system task run", async () => {
    const ctx = await ctxForUser(USER_ID);

    expect(ctx.requestInfo.method).toBe("TASK");
    expect(ctx.requestInfo.path).toBe("/task");
    expect(ctx.requestInfo.ip).toBe("127.0.0.1");
    expect(ctx.requestInfo.country).toBe("SYSTEM");
    expect(ctx.requestInfo.userAgent).toBe("Doxynix-Task-Runner");
    expect(ctx.requestInfo.userId).toBe(USER_ID);
    expect(ctx.requestInfo.userRole).toBe("USER");
    expect(ctx.requestInfo.requestId).toMatch(/^task-[\w-]{36}$/);
    expect("workspaceId" in ctx.requestInfo).toBe(false);
  });

  it("marks the synthetic request as a task with the current protocol and host", async () => {
    const ctx = await ctxForUser(USER_ID);

    expect(ctx.req.headers.get("x-trpc-source")).toBe("task");
    expect(new URL(ctx.req.url).host).toBe("localhost:3000");
    expect(new URL(ctx.req.url).protocol).toBe("https:");
  });

  it("selects only the profile columns a session needs, never the whole user row", async () => {
    await ctxForUser(USER_ID);

    expect(mocks.findUnique).toHaveBeenCalledWith({
      select: expect.objectContaining({
        banned: true,
        twoFactorEnabled: true,
        updatedAt: true,
      }),
      where: { id: USER_ID },
    });
  });

  it("returns a null session for a user id that no longer exists", async () => {
    mocks.findUnique.mockResolvedValue(null);

    const ctx = await ctxForUser(USER_ID);

    expect(ctx.session).toBeNull();
    expect(ctx.requestInfo.userRole).toBeUndefined();
  });

  it("fills the nullable profile columns a user may have", async () => {
    mocks.findUnique.mockResolvedValue(userRow({ email: null, image: null, name: null }));

    const ctx = await ctxForUser(USER_ID);

    expect(ctx.session?.user.email).toBe("");
    expect(ctx.session?.user.image).toBe("");
    expect(ctx.session?.user.name).toBe("User");
  });

  it("carries api key scopes and the workspace header only when the caller supplies them", async () => {
    const withKey = await ctxForUser(USER_ID, ["CLI"], WORKSPACE_ID);
    const withoutKey = await ctxForUser(USER_ID);

    expect(withKey.apiKeyScopes).toStrictEqual(["CLI"]);
    expect(withKey.req.headers.get(WS_HEADER)).toBe(WORKSPACE_ID);
    expect(withKey.req.headers.get("x-trpc-source")).toBe("task");
    expect(withoutKey).not.toHaveProperty("apiKeyScopes");
    expect(withoutKey.req.headers.get(WS_HEADER)).toBeNull();
    expect(withKey.redis).toBe(mocks.redis);
  });

  it("propagates a user lookup failure instead of returning an anonymous caller", async () => {
    mocks.findUnique.mockRejectedValue(new Error("user table unavailable"));

    await expect(ctxForUser(USER_ID)).rejects.toThrow("user table unavailable");
  });
});

describe("apiForUser", () => {
  it("returns a caller that acts as the given user inside the given workspace", async () => {
    const caller = await apiForUser(USER_ID, WORKSPACE_ID);

    await expect(whoami(caller)).resolves.toStrictEqual({
      apiKeyScopes: null,
      requestUserId: USER_ID,
      sessionUserId: USER_ID,
      trpcSource: "task",
      workspaceHeader: WORKSPACE_ID,
    });
    expect(mocks.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: USER_ID } }),
    );
  });

  it("returns an unauthenticated caller when the user id is unknown", async () => {
    mocks.findUnique.mockResolvedValue(null);

    const caller = await apiForUser("user-deleted");

    await expect(whoami(caller)).resolves.toMatchObject({ sessionUserId: null });
  });
});

describe("ctxForRequest without a request store", () => {
  it("forwards the incoming headers and the request host to the context builder", async () => {
    mocks.headers.mockResolvedValue(
      new Headers({ cookie: "session=abc", host: "app.doxynix.test", "x-custom": "kept" }),
    );

    await ctxForRequest();

    const req = consultedContext();
    const url = new URL(req.url);

    expect(req.headers.get("x-custom")).toBe("kept");
    expect(req.headers.get("cookie")).toBe("session=abc");
    expect(url.host).toBe("app.doxynix.test");
    expect(url.protocol).toBe("https:");
    expect(url.pathname).toBe(TRPC_PREFIX);
  });

  it("falls back to an rsc marker and the default host when Next headers are unavailable", async () => {
    mocks.headers.mockRejectedValue(new Error("outside a request scope"));

    await ctxForRequest();

    const req = consultedContext();
    expect(req.headers.get("x-trpc-source")).toBe("rsc");
    expect(new URL(req.url).host).toBe("localhost:3000");
  });

  it("resolves the workspace from the cookie when neither the store nor the caller names one", async () => {
    mocks.cookieGet.mockReturnValue({ value: COOKIE_WORKSPACE_ID });
    mocks.headers.mockRejectedValue(new Error("outside a request scope"));

    await ctxForRequest();

    expect(mocks.cookies).toHaveBeenCalledTimes(1);
    expect(mocks.cookieGet).toHaveBeenCalledWith(WS_COOKIE);
    expect(consultedContext().headers.get(WS_HEADER)).toBe(COOKIE_WORKSPACE_ID);
  });

  it("keeps working when the cookie store itself is unavailable", async () => {
    mocks.cookies.mockRejectedValue(new Error("no cookie store"));
    mocks.headers.mockRejectedValue(new Error("outside a request scope"));

    await ctxForRequest();

    expect(consultedContext().headers.get(WS_HEADER)).toBeNull();
  });
});

describe("ctxForRequest inside an opened request store", () => {
  it("reuses the store identity and scopes to build the caller context", async () => {
    const ctx = await requestContext.run(store({ apiKeyScopes: ["CLI"], userId: USER_ID }), () =>
      ctxForRequest(),
    );

    expect(ctx.session?.user.id).toBe(USER_ID);
    expect(ctx.apiKeyScopes).toStrictEqual(["CLI"]);
    expect(mocks.createContext).not.toHaveBeenCalled();
  });

  it("prefers the workspace the store resolved over the browser cookie", async () => {
    mocks.cookieGet.mockReturnValue(COOKIE_WORKSPACE_ID);

    const ctx = await requestContext.run(
      store({ userId: USER_ID, workspaceId: WORKSPACE_ID }),
      () => ctxForRequest(),
    );

    expect(ctx.req.headers.get(WS_HEADER)).toBe(WORKSPACE_ID);
    expect(mocks.cookies).not.toHaveBeenCalled();
  });

  it("falls back to the cookie workspace when the store has only a user", async () => {
    mocks.cookieGet.mockReturnValue({ value: COOKIE_WORKSPACE_ID });

    const ctx = await requestContext.run(store({ userId: USER_ID }), () => ctxForRequest());

    expect(ctx.req.headers.get(WS_HEADER)).toBe(COOKIE_WORKSPACE_ID);
  });
});

describe("api", () => {
  it("returns a caller for the open request, or an anonymous one when there is none", async () => {
    mocks.headers.mockRejectedValue(new Error("outside a request scope"));

    const caller = await api();

    await expect(whoami(caller)).resolves.toStrictEqual({
      apiKeyScopes: null,
      requestUserId: null,
      sessionUserId: null,
      trpcSource: "rsc",
      workspaceHeader: null,
    });
  });
});
