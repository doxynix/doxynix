import { NextRequest } from "next/server";
import { ApiKeyScope, MessageCode } from "@doxynix/shared";
import { getErrorShape, TRPCError } from "@trpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type KnownErrorOptions = {
  clientVersion: string;
  code: string;
  meta?: { target?: string | string[] };
};

// `api-error.ts` narrows with `instanceof Prisma.PrismaClientKnownRequestError`, so these tests must throw an instance of the very class that module sees.
const MockPrismaClientKnownRequestError = vi.hoisted(
  () =>
    class PrismaClientKnownRequestError extends Error {
      public code: string;
      public meta: KnownErrorOptions["meta"];

      public constructor(message: string, options: KnownErrorOptions) {
        super(message);
        this.code = options.code;
        this.meta = options.meta;
      }
    },
);

vi.mock("@prisma/client/runtime/library", () => ({
  PrismaClientKnownRequestError: MockPrismaClientKnownRequestError,
}));

vi.mock("@prisma/client", () => ({
  Prisma: { PrismaClientKnownRequestError: MockPrismaClientKnownRequestError },
}));
// This suite only exercises error formatting; the module graph reaches `core/db.ts` and must not
// build a real client on top of the partial `@prisma/client` mock above.
vi.mock("@/server/core/db", () => ({
  prisma: { user: { findUnique: mocks.prismaUserFindUnique } },
}));

const prismaError = (code: string) =>
  new MockPrismaClientKnownRequestError("db failed", { clientVersion: "test", code });

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  appLogger: { error: vi.fn(), flush: vi.fn(), info: vi.fn(), warn: vi.fn() },
  buildRequestStore: vi.fn(() => ({ requestId: "req-built" })),
  getWorkspaceEntitlement: vi.fn(),
  isProd: false,
  prismaUserFindUnique: vi.fn(),
  resolveWorkspace: vi.fn(),
  store: null as null | { requestId: string },
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  after: mocks.after,
}));
vi.mock("@zenstackhq/runtime", () => ({ enhance: (db: any) => db }));
vi.mock("@/shared/config/env.flags", () => ({
  IS_DEV: false,
  get IS_PROD() {
    return mocks.isProd;
  },
  IS_TEST: true,
}));
vi.mock("@/server/core/entitlements", () => ({
  getWorkspaceEntitlement: mocks.getWorkspaceEntitlement,
}));
vi.mock("@/server/core/workspaces/resolve-workspace", () => ({
  resolveWorkspace: mocks.resolveWorkspace,
}));
// `resolveRequestId` stays real: the request-id fallback is one of the branches under test.
vi.mock("@/server/utils/request-context", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  buildRequestStore: mocks.buildRequestStore,
  requestContext: { getStore: () => mocks.store, run: (_s: any, fn: any) => fn() },
  withProcedureContext: (_parent: any, _overrides: any, fn: any) => fn(),
}));
vi.mock("../app-logger", () => ({ appLogger: mocks.appLogger }));

import { AppError } from "@/server/core/api-error";

import type { Context } from "./context";
import {
  adminProcedure,
  createCallerFactory,
  createTRPCRouter,
  entitlementProcedure,
  ownerProcedure,
  protectedProcedure,
  publicProcedure,
  workspaceProcedure,
} from "./init";

function buildConfig() {
  const router = createTRPCRouter({ test: publicProcedure.query(() => "ok") });
  return router._def["_config"];
}

function formatError(code: TRPCError["code"], message: string) {
  return getErrorShape({
    config: buildConfig(),
    ctx: undefined,
    error: new TRPCError({ code, message }),
    input: undefined,
    path: "test",
    type: "query",
  });
}

// Mirrors tRPC: `getTRPCErrorFromUnknown` builds an INTERNAL_SERVER_ERROR `TRPCError` whose `cause` is the original.
function formatCause(cause: unknown) {
  return getErrorShape({
    config: buildConfig(),
    ctx: undefined,
    error: new TRPCError({ cause, code: "INTERNAL_SERVER_ERROR" }),
    input: undefined,
    path: "test",
    type: "query",
  });
}

// Mirrors formatCause, but reaches the formatter itself instead of tRPC's shape builder.
function runErrorFormatter(cause: unknown) {
  const config = buildConfig();
  const error = new TRPCError({ cause, code: "INTERNAL_SERVER_ERROR" });

  return config.errorFormatter({
    ctx: undefined,
    error,
    input: undefined,
    path: "test",
    shape: getErrorShape({
      config,
      ctx: undefined,
      error,
      input: undefined,
      path: "test",
      type: "query",
    }),
    type: "query",
  });
}

function buildShape(error: unknown) {
  return runErrorFormatter(error);
}

// Same formatter, but with the request visible, which is what the request-id fallback reads.
function shapeForRequest(context: unknown) {
  const config = buildConfig();
  const ctx = context as Context;
  const error = new TRPCError({ cause: new Error("boom"), code: "INTERNAL_SERVER_ERROR" });

  return config.errorFormatter({
    ctx,
    error,
    input: undefined,
    path: "test",
    shape: getErrorShape({
      config,
      ctx,
      error,
      input: undefined,
      path: "test",
      type: "query",
    }),
    type: "query",
  });
}

describe("tRPC Error Formatting & Security Boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isProd = false;
    mocks.store = { requestId: "req-123" };
    mocks.resolveWorkspace.mockResolvedValue({ id: "workspace-1", reset: false, role: "OWNER" });
    mocks.getWorkspaceEntitlement.mockResolvedValue(null);
  });

  it("masks internal database errors and credentials in PROD mode to prevent data leaks", () => {
    mocks.isProd = true;
    const shape = formatError(
      "INTERNAL_SERVER_ERROR",
      "FATAL: password authentication failed for user postgres",
    );

    expect(shape.message).toBe("An unexpected error occurred, please try again later.");
    expect(shape.data.stack).toBeUndefined();
    expect(shape.data.requestId).toBe("req-123");
  });

  it("preserves public client-facing errors in PROD mode (BAD_REQUEST, NOT_FOUND)", () => {
    mocks.isProd = true;
    const shape = formatError("BAD_REQUEST", "Invalid UUID supplied");

    expect(shape.message).toBe("Invalid UUID supplied");
  });

  it("preserves the actionable copy of PRECONDITION_FAILED, which the old list omitted", () => {
    mocks.isProd = true;
    const shape = formatError("PRECONDITION_FAILED", "GitHub App is not installed for this repo.");

    expect(shape.message).toBe("GitHub App is not installed for this repo.");
    expect(shape.data.code).toBe("PRECONDITION_FAILED");
  });

  it("re-maps a raw Prisma cause that a service never wrapped in handlePrismaError", () => {
    // The formatter must recover NOT_FOUND from `cause`, otherwise every unprotected Prisma call site answers 500.
    const shape = formatCause(prismaError("P2025"));

    expect(shape.data.code).toBe("NOT_FOUND");
    expect(shape.data.httpStatus).toBe(404);
    expect(shape.message).toBe("Record not found");
  });

  it("writes the re-mapped status into data.httpStatus so tRPC honours it", () => {
    // `getHTTPStatusCode` prefers `error.data.httpStatus` over deriving a status from the code; without this the wire would still say 500.
    const shape = formatCause(prismaError("P2002"));

    expect(shape.data.code).toBe("CONFLICT");
    expect(shape.data.httpStatus).toBe(409);
  });

  it("keeps an unexpected cause masked in PROD while still reporting a requestId", () => {
    mocks.isProd = true;
    const shape = formatCause(prismaError("P2999"));

    expect(shape.message).toBe("An unexpected error occurred, please try again later.");
    expect(shape.data.requestId).toBe("req-123");
  });

  it("forwards the normalized error kind to the client so the CLI can route GitHub failures", () => {
    // `kind` is what separates an expired GitHub App token from a missing platform login, both
    // of which arrive as UNAUTHORIZED.
    expect(runErrorFormatter(prismaError("P2025")).data.kind).toBe("prisma");
  });

  it("exposes messageCode and params for a public code", () => {
    const shape = buildShape(
      new AppError({
        code: "NOT_FOUND",
        messageCode: "REPO_NOT_FOUND",
        publicMessage: "Repository not found",
      }),
    );

    expect(shape.data.messageCode).toBe("REPO_NOT_FOUND");
    expect(shape.data.params).toBeNull();
  });

  it("masks messageCode for a non-public code", () => {
    const shape = buildShape(
      new AppError({
        code: "INTERNAL_SERVER_ERROR",
        messageCode: "ANALYSIS_FAILED",
        publicMessage: "Analysis failed",
        unexpected: true,
      }),
    );

    expect(shape.data.messageCode).toBeNull();
    expect(shape.data.params).toBeNull();
  });

  it("blocks unauthenticated callers on protectedProcedure with UNAUTHORIZED", async () => {
    const router = createTRPCRouter({ ping: protectedProcedure.query(() => "pong") });
    const caller = createCallerFactory(router)({
      prisma: {},
      req: {} as any,
      session: null,
    } as any);

    await expect(caller.ping()).rejects.toMatchObject({
      cause: { code: "UNAUTHORIZED", message: "You are not logged in" },
    });
  });

  it("blocks a banned account on an API-key session, which never reaches better-auth", async () => {
    const router = createTRPCRouter({ ping: protectedProcedure.query(() => "pong") });
    const caller = createCallerFactory(router)(ctxFor({ banned: true }));

    await expect(caller.ping()).rejects.toMatchObject({
      cause: { code: "FORBIDDEN", message: "This account is banned and cannot use the API." },
    });
  });

  it("lets a banned account through once the ban has expired", async () => {
    const router = createTRPCRouter({ ping: protectedProcedure.query(() => "pong") });
    const caller = createCallerFactory(router)(
      ctxFor({ banExpires: new Date(Date.now() - 60_000), banned: true }),
    );

    await expect(caller.ping()).resolves.toBe("pong");
  });

  it("still lets an unbanned API-key caller through", async () => {
    const router = createTRPCRouter({ ping: protectedProcedure.query(() => "pong") });
    const caller = createCallerFactory(router)(ctxFor({ banned: false }));

    await expect(caller.ping()).resolves.toBe("pong");
  });

  describe("api key scopes", () => {
    const pingRouter = () => createTRPCRouter({ ping: protectedProcedure.query(() => "pong") });

    it("blocks a key scoped MCP-only from tRPC", async () => {
      const caller = createCallerFactory(pingRouter())(
        ctxFor({ banned: false }, [ApiKeyScope.MCP]),
      );

      await expect(caller.ping()).rejects.toMatchObject({
        cause: { code: "FORBIDDEN", message: "This API key lacks the required scope" },
      });
    });

    it("lets a CLI-scoped key through", async () => {
      const caller = createCallerFactory(pingRouter())(
        ctxFor({ banned: false }, [ApiKeyScope.CLI]),
      );

      await expect(caller.ping()).resolves.toBe("pong");
    });

    it("lets a full-scoped key through", async () => {
      const caller = createCallerFactory(pingRouter())(
        ctxFor({ banned: false }, [ApiKeyScope.FULL]),
      );

      await expect(caller.ping()).resolves.toBe("pong");
    });

    it("grandfathers a key with no scopes as full access", async () => {
      const caller = createCallerFactory(pingRouter())(ctxFor({ banned: false }, []));

      await expect(caller.ping()).resolves.toBe("pong");
    });

    it("does not apply scope checks to a cookie session", async () => {
      const caller = createCallerFactory(pingRouter())({ ...ctxFor({ banned: false }) });

      await expect(caller.ping()).resolves.toBe("pong");
    });
  });

  describe("domain errors at the tRPC boundary", () => {
    const boomRouter = () =>
      createTRPCRouter({
        boom: publicProcedure.query(() => {
          throw new AppError({
            code: "FORBIDDEN",
            messageCode: MessageCode.WORKSPACE_ACCESS_DENIED,
            publicMessage: "Workspace access denied",
          });
        }),
      });

    it("keeps the AppError code for callers, which never see the HTTP formatter", async () => {
      const caller = createCallerFactory(boomRouter())(ctxFor({ banned: false }));

      await expect(caller.boom()).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Workspace access denied",
      });
    });

    it("keeps the AppError on cause so the formatter still finds the message code", async () => {
      const caller = createCallerFactory(boomRouter())(ctxFor({ banned: false }));

      const error = await caller.boom().catch((error: unknown) => error);

      expect(error).toBeInstanceOf(TRPCError);
      expect((error as TRPCError).cause).toBeInstanceOf(AppError);
      expect(buildShape(error).data.messageCode).toBe("WORKSPACE_ACCESS_DENIED");
    });
  });
});

describe("procedure tiers", () => {
  it("serves a public procedure to an anonymous caller with a policy client attached", async () => {
    const prisma = { user: { findUnique: mocks.prismaUserFindUnique } };
    const router = createTRPCRouter({
      probe: publicProcedure.query(({ ctx }) => ({ db: ctx.db, session: ctx.session })),
    });
    const caller = createCallerFactory(router)(
      ctxFor({ banned: false }, undefined, { prisma, session: null }),
    );

    await expect(caller.probe()).resolves.toStrictEqual({ db: prisma, session: null });
  });

  it("opens its own request store when the caller did not provide one", async () => {
    mocks.store = null;
    const router = createTRPCRouter({ ping: publicProcedure.query(() => "pong") });
    const caller = createCallerFactory(router)(ctxFor({ banned: false }));

    await expect(caller.ping()).resolves.toBe("pong");
    expect(mocks.buildRequestStore).toHaveBeenCalledWith(
      expect.objectContaining({ method: "query", path: "ping", userId: "user-1" }),
    );
  });

  describe("workspaceProcedure", () => {
    const currentRouter = () =>
      createTRPCRouter({ current: workspaceProcedure.query(({ ctx }) => ctx.workspace) });

    it("resolves the workspace from the request header and hands it to the procedure", async () => {
      const caller = createCallerFactory(currentRouter())(
        ctxFor({ banned: false, name: "Ada" }, undefined, {
          req: new Request("https://doxynix.test/api/trpc", {
            headers: { "x-workspace-id": "ws-header" },
          }),
        }),
      );

      await expect(caller.current()).resolves.toStrictEqual({
        id: "workspace-1",
        reset: false,
        role: "OWNER",
      });
      expect(mocks.resolveWorkspace).toHaveBeenCalledWith({
        headerWorkspaceId: "ws-header",
        name: "Ada",
        strict: true,
        userId: "user-1",
      });
    });

    it("prefers the workspace the api key pins over the request header", async () => {
      const caller = createCallerFactory(currentRouter())(
        ctxFor({ banned: false }, undefined, {
          apiKeyWorkspaceId: "ws-key",
          req: new Request("https://doxynix.test/api/trpc", {
            headers: { "x-workspace-id": "ws-header" },
          }),
        }),
      );

      await caller.current();

      expect(mocks.resolveWorkspace).toHaveBeenCalledWith(
        expect.objectContaining({ headerWorkspaceId: "ws-key" }),
      );
    });

    it("rejects an anonymous caller before any workspace is resolved", async () => {
      const caller = createCallerFactory(currentRouter())(
        ctxFor({ banned: false }, undefined, { session: null }),
      );

      await expect(caller.current()).rejects.toMatchObject({
        cause: { code: "UNAUTHORIZED", message: "You are not logged in" },
      });
      expect(mocks.resolveWorkspace).not.toHaveBeenCalled();
    });
  });

  describe("entitlementProcedure", () => {
    const tierRouter = () =>
      createTRPCRouter({ plan: entitlementProcedure.query(({ ctx }) => ctx.entitlement.planCode) });

    const tierCaller = () => createCallerFactory(tierRouter())(ctxFor({ banned: false }));

    it("hands the workspace entitlement to a paid, in-quota procedure", async () => {
      const prisma = { user: { findUnique: mocks.prismaUserFindUnique } };
      mocks.getWorkspaceEntitlement.mockResolvedValue(
        entitlement({ planCode: "PRO", usedTokens: 999 }),
      );

      const caller = createCallerFactory(tierRouter())(
        ctxFor({ banned: false }, undefined, { prisma }),
      );

      await expect(caller.plan()).resolves.toBe("PRO");
      expect(mocks.getWorkspaceEntitlement).toHaveBeenCalledWith(prisma, "workspace-1");
    });

    it("answers PAYMENT_REQUIRED when the workspace has no subscription row", async () => {
      mocks.getWorkspaceEntitlement.mockResolvedValue(null);

      await expect(tierCaller().plan()).rejects.toMatchObject({
        cause: { code: "PAYMENT_REQUIRED", message: "PAYMENT_REQUIRED" },
      });
    });

    it("answers PAYMENT_REQUIRED when the subscription is suspended", async () => {
      mocks.getWorkspaceEntitlement.mockResolvedValue(entitlement({ hasAccess: false }));

      await expect(tierCaller().plan()).rejects.toMatchObject({
        cause: { code: "PAYMENT_REQUIRED", message: "PAYMENT_REQUIRED" },
      });
    });

    it("stops metered work at the monthly token ceiling", async () => {
      mocks.getWorkspaceEntitlement.mockResolvedValue(
        entitlement({ aiTokensPerMonth: 5000, usedTokens: 5000 }),
      );

      await expect(tierCaller().plan()).rejects.toMatchObject({
        cause: { code: "FORBIDDEN", message: "LIMIT_EXCEEDED" },
      });
    });

    it("lets an uncapped plan through no matter how many tokens were spent", async () => {
      mocks.getWorkspaceEntitlement.mockResolvedValue(
        entitlement({ aiTokensPerMonth: null, planCode: "ENTERPRISE", usedTokens: 9_000_000 }),
      );

      await expect(tierCaller().plan()).resolves.toBe("ENTERPRISE");
    });
  });

  describe("ownerProcedure", () => {
    const pingRouter = () => createTRPCRouter({ ping: ownerProcedure.query(() => "pong") });

    it("lets the workspace owner through", async () => {
      const caller = createCallerFactory(pingRouter())(ctxFor({ banned: false }));

      await expect(caller.ping()).resolves.toBe("pong");
    });

    it("rejects a resolved member who is not the owner", async () => {
      mocks.resolveWorkspace.mockResolvedValue({ id: "workspace-1", reset: false, role: "ADMIN" });
      const caller = createCallerFactory(pingRouter())(ctxFor({ banned: false }));

      await expect(caller.ping()).rejects.toMatchObject({
        cause: { code: "FORBIDDEN", message: "Owner rights required" },
      });
    });
  });

  describe("adminProcedure", () => {
    const pingRouter = () => createTRPCRouter({ ping: adminProcedure.query(() => "pong") });

    it("rejects a non-admin before reading the second-factor row", async () => {
      const caller = createCallerFactory(pingRouter())(ctxFor({ banned: false, role: "USER" }));

      await expect(caller.ping()).rejects.toMatchObject({
        cause: { code: "FORBIDDEN", message: "Admin rights required" },
      });
      expect(mocks.prismaUserFindUnique).not.toHaveBeenCalled();
    });

    it("lets an admin with two-factor enabled through", async () => {
      mocks.prismaUserFindUnique.mockResolvedValue({
        _count: { passkeys: 0 },
        twoFactorEnabled: true,
      });
      const caller = createCallerFactory(pingRouter())(ctxFor({ banned: false, role: "ADMIN" }));

      await expect(caller.ping()).resolves.toBe("pong");
      expect(mocks.prismaUserFindUnique).toHaveBeenCalledWith({
        select: { _count: { select: { passkeys: true } }, twoFactorEnabled: true },
        where: { id: "user-1" },
      });
    });

    it("lets an admin who registered a passkey through without TOTP", async () => {
      mocks.prismaUserFindUnique.mockResolvedValue({
        _count: { passkeys: 1 },
        twoFactorEnabled: false,
      });
      const caller = createCallerFactory(pingRouter())(ctxFor({ banned: false, role: "ADMIN" }));

      await expect(caller.ping()).resolves.toBe("pong");
    });

    it("blocks an admin who has neither TOTP nor a passkey", async () => {
      mocks.prismaUserFindUnique.mockResolvedValue({
        _count: { passkeys: 0 },
        twoFactorEnabled: false,
      });
      const caller = createCallerFactory(pingRouter())(ctxFor({ banned: false, role: "ADMIN" }));

      await expect(caller.ping()).rejects.toMatchObject({
        cause: { code: "FORBIDDEN", message: expect.stringContaining("two-factor") },
      });
    });

    it("blocks an admin whose user row disappeared", async () => {
      mocks.prismaUserFindUnique.mockResolvedValue(null);
      const caller = createCallerFactory(pingRouter())(ctxFor({ banned: false, role: "ADMIN" }));

      await expect(caller.ping()).rejects.toMatchObject({
        cause: { code: "FORBIDDEN", message: expect.stringContaining("two-factor") },
      });
    });
  });
});

describe("logger middleware channels", () => {
  it("reports an unexpected failure on the error channel and still fails the caller", async () => {
    const router = createTRPCRouter({
      boom: publicProcedure.query(() => {
        throw new Error("socket hang up");
      }),
    });
    const caller = createCallerFactory(router)(ctxFor({ banned: false }));

    await expect(caller.boom()).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    expect(mocks.appLogger.error).toHaveBeenCalledTimes(1);
    expect(mocks.appLogger.warn).not.toHaveBeenCalled();
    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("reports an expected rejection on the warning channel, not as an incident", async () => {
    const router = createTRPCRouter({
      missing: publicProcedure.query(() => {
        throw new AppError({
          code: "NOT_FOUND",
          messageCode: MessageCode.REPO_NOT_FOUND,
          publicMessage: "Repository not found",
        });
      }),
    });
    const caller = createCallerFactory(router)(ctxFor({ banned: false }));

    await expect(caller.missing()).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mocks.appLogger.warn).toHaveBeenCalledTimes(1);
    expect(mocks.appLogger.error).not.toHaveBeenCalled();
  });

  it("logs a legacy TRPCError thrown without a cause on the warning channel", async () => {
    const router = createTRPCRouter({
      stale: publicProcedure.query(() => {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid cursor" });
      }),
    });
    const caller = createCallerFactory(router)(ctxFor({ banned: false }));

    await expect(caller.stale()).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(mocks.appLogger.warn).toHaveBeenCalledTimes(1);
    expect(mocks.appLogger.error).not.toHaveBeenCalled();
  });

  it("flushes the logger after an unexpected failure in production", async () => {
    mocks.isProd = true;
    const router = createTRPCRouter({
      boom: publicProcedure.query(() => {
        throw new Error("socket hang up");
      }),
    });
    const caller = createCallerFactory(router)(ctxFor({ banned: false }));

    await expect(caller.boom()).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    expect(mocks.after).toHaveBeenCalledTimes(1);

    const [flush] = mocks.after.mock.calls[0] as [() => Promise<void>];
    await flush();

    expect(mocks.appLogger.flush).toHaveBeenCalledTimes(1);
  });
});

describe("errorFormatter request id", () => {
  it("falls back to the incoming request header when no store is open", () => {
    mocks.store = null;

    const shape = shapeForRequest({
      req: new NextRequest("https://doxynix.test/api/trpc", {
        headers: { "x-request-id": "edge-trace-1" },
      }),
    });

    expect(shape.data.requestId).toBe("edge-trace-1");
  });

  it("reports unknown when neither a store nor a usable header exists", () => {
    mocks.store = null;

    const shape = shapeForRequest({
      req: new NextRequest("https://doxynix.test/api/trpc", {
        headers: { "x-request-id": "not a valid id" },
      }),
    });

    expect(shape.data.requestId).toBe("unknown");
  });
});

function entitlement(overrides: Record<string, unknown> = {}) {
  return {
    accessState: "ACTIVE",
    aiTokensPerMonth: 100_000,
    analysesPerMonth: null,
    autoResync: false,
    graceEndsAt: null,
    hasAccess: true,
    planCode: "PRO",
    privateReposAllowed: true,
    prReviews: true,
    reposLimit: null,
    revision: 1n,
    seatLimit: 3,
    usedAnalyses: 0,
    usedTokens: 0,
    ...overrides,
  };
}

function ctxFor(
  user: {
    banExpires?: Date;
    banned: boolean;
    id?: string;
    name?: string;
    role?: string;
  },
  apiKeyScopes?: string[],
  extra: Record<string, unknown> = {},
) {
  return {
    ...(apiKeyScopes != null && { apiKeyScopes }),
    prisma: { user: { findUnique: mocks.prismaUserFindUnique } },
    req: new Request("https://doxynix.test/api/trpc"),
    session: {
      session: { id: "api-key" },
      user: { id: "user-1", name: "Ada", ...user },
    },
    ...extra,
  } as any;
}
