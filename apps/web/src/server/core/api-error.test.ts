import { TRPCError } from "@trpc/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";

import type * as EnvFlagsModule from "@/shared/config/env.flags";

import {
  AppError,
  findAppError,
  isNextControlFlowError,
  normalizeError,
  statusForCode,
  toErrorResponse,
} from "@/server/core/api-error";
import { buildRequestStore, requestContext } from "@/server/utils/request-context";

type KnownErrorOptions = {
  clientVersion: string;
  code: string;
  meta?: { target?: string | string[] };
};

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

const prismaError = (code: string, meta?: KnownErrorOptions["meta"]) =>
  new MockPrismaClientKnownRequestError("db failed", {
    clientVersion: "test",
    code,
    meta,
  }) as unknown as Error;

describe("statusForCode", () => {
  it("delegates to tRPC's own status table", () => {
    expect(statusForCode("BAD_REQUEST")).toBe(400);
    expect(statusForCode("UNAUTHORIZED")).toBe(401);
    expect(statusForCode("NOT_FOUND")).toBe(404);
    expect(statusForCode("CONFLICT")).toBe(409);
    expect(statusForCode("TOO_MANY_REQUESTS")).toBe(429);
    expect(statusForCode("INTERNAL_SERVER_ERROR")).toBe(500);
  });

  it("covers codes that the old hand-rolled table in handle-error.ts omitted", () => {
    expect(statusForCode("BAD_GATEWAY")).toBe(502);
    expect(statusForCode("PAYLOAD_TOO_LARGE")).toBe(413);
    expect(statusForCode("PRECONDITION_REQUIRED")).toBe(428);
    expect(statusForCode("SERVICE_UNAVAILABLE")).toBe(503);
  });

  it("maps billing's 402, which tRPC's table does not carry", () => {
    expect(statusForCode("PAYMENT_REQUIRED")).toBe(402);
  });
});

describe("AppError", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("@/shared/config/env.flags");
  });

  // The module reads IS_PROD at import time, so a static import can never observe production
  // masking. Load a fresh copy against a production environment instead.
  async function loadProdAppError() {
    vi.resetModules();
    vi.doMock("@/shared/config/env.flags", async (importOriginal) => ({
      ...(await importOriginal<typeof EnvFlagsModule>()),
      IS_PROD: true,
    }));

    const mod = await import("@/server/core/api-error");

    return mod.AppError;
  }

  it("keeps an explicitly public message in production", async () => {
    const ProdAppError = await loadProdAppError();
    const error = new ProdAppError({ code: "NOT_FOUND", publicMessage: "Repository not found" });

    expect(error.status).toBe(404);
    expect(error.clientMessage()).toBe("Repository not found");
  });

  it("masks a non-public code's message in production", async () => {
    const ProdAppError = await loadProdAppError();
    const error = new ProdAppError({
      code: "INTERNAL_SERVER_ERROR",
      publicMessage: 'relation "User" does not exist',
    });

    expect(error.status).toBe(500);
    expect(error.publicMessage).toBe('relation "User" does not exist');
    expect(error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(error.clientMessage()).toBe("An unexpected error occurred, please try again later.");
    expect(error.clientMessage()).not.toContain("relation");
  });

  it("preserves the original error as `cause`", () => {
    const cause = new Error("root");
    const error = new AppError({ cause, code: "BAD_REQUEST", publicMessage: "nope" });

    expect(error.cause).toBe(cause);
  });

  it("keeps messageCode and params on the AppError", () => {
    const error = new AppError({
      code: "NOT_FOUND",
      messageCode: "REPO_NOT_FOUND",
      publicMessage: "Repository not found",
    });

    expect(error.messageCode).toBe("REPO_NOT_FOUND");
    expect(error.params).toBeUndefined();
  });

  it("survives normalization through a TRPCError cause chain", () => {
    const cause = new AppError({
      code: "PRECONDITION_FAILED",
      messageCode: "GITHUB_APP_NOT_INSTALLED_OWNER",
      params: { owner: "acme" },
      publicMessage: "GitHub App is not installed for acme. Please install it first.",
    });

    const result = normalizeError(new TRPCError({ cause, code: "PRECONDITION_FAILED" }));

    expect(result.messageCode).toBe("GITHUB_APP_NOT_INSTALLED_OWNER");
    expect(result.params).toEqual({ owner: "acme" });
  });

  it("falls back to the generic message when no public message is given", () => {
    const error = new AppError({ code: "CONFLICT" });

    expect(error.message).toBe("An unexpected error occurred, please try again later.");
    expect(error.publicMessage).toBe("An unexpected error occurred, please try again later.");
  });
});

describe("normalizeError", () => {
  it("passes an AppError through by identity", () => {
    const input = new AppError({ code: "FORBIDDEN", publicMessage: "nope" });

    expect(normalizeError(input)).toBe(input);
  });

  it("maps a TRPCError onto its own code and message", () => {
    const result = normalizeError(new TRPCError({ code: "FORBIDDEN", message: "Admin only" }));

    expect(result.code).toBe("FORBIDDEN");
    expect(result.kind).toBe("trpc");
    expect(result.publicMessage).toBe("Admin only");
  });

  it("exposes Zod issues on a BAD_REQUEST TRPCError, the way tRPC stores them", () => {
    // core/trpc/init.ts publishes `error.cause` as `zodError` for BAD_REQUEST, and tRPC only puts a real ZodError there.
    const parsed = z.object({ name: z.string() }).safeParse({});
    const zodError = parsed.success ? undefined : parsed.error;

    expect(zodError).toBeDefined();

    const result = normalizeError(
      new TRPCError({ cause: zodError, code: "BAD_REQUEST", message: "bad" }),
    );

    expect(result.zodIssues).toBe(zodError);
  });

  it("maps an unmapped Prisma code to an unexpected INTERNAL_SERVER_ERROR", () => {
    const result = normalizeError(prismaError("P2999"));

    expect(result.kind).toBe("prisma");
    expect(result.code).toBe("INTERNAL_SERVER_ERROR");
    expect(result.isUnexpected).toBe(true);
    expect(result.source).toBe("P2999");
  });

  it("maps Prisma codes the previous table did not cover", () => {
    expect(normalizeError(prismaError("P2011")).code).toBe("BAD_REQUEST");
    expect(normalizeError(prismaError("P2014")).code).toBe("CONFLICT");
    expect(normalizeError(prismaError("P2018")).code).toBe("NOT_FOUND");
    expect(normalizeError(prismaError("P2027")).code).toBe("CONFLICT");
    expect(normalizeError(prismaError("P2024")).code).toBe("TIMEOUT");
    expect(normalizeError(prismaError("P1010")).code).toBe("FORBIDDEN");
  });

  it("applies the caller's notFound copy to P2025", () => {
    const result = normalizeError(prismaError("P2025"), { notFound: "Repository not found" });

    expect(result.code).toBe("NOT_FOUND");
    expect(result.publicMessage).toBe("Repository not found");
  });

  it("applies per-column copy for a unique constraint", () => {
    const result = normalizeError(prismaError("P2002", { target: ["githubId"] }), {
      uniqueConstraint: { githubId: "This repository is already added" },
    });

    expect(result.code).toBe("CONFLICT");
    expect(result.publicMessage).toBe("This repository is already added");
  });

  it("falls back to defaultConflict when the violated column has no copy", () => {
    const result = normalizeError(prismaError("P2002", { target: ["url"] }), {
      defaultConflict: "Already added",
      uniqueConstraint: { githubId: "This repository is already added" },
    });

    expect(result.publicMessage).toBe("Already added");
  });

  it("falls back to defaultConflict when no per-column copy is supplied at all", () => {
    const withDefault = normalizeError(prismaError("P2002", { target: ["githubId"] }), {
      defaultConflict: "Already added",
    });
    const withoutDefault = normalizeError(prismaError("P2002", { target: ["githubId"] }));

    expect(withDefault.publicMessage).toBe("Already added");
    expect(withoutDefault.publicMessage).toBe("Record with this data already exists");
  });

  it("accepts Prisma's string form of a unique-constraint target", () => {
    const result = normalizeError(prismaError("P2002", { target: "githubId" }), {
      uniqueConstraint: { githubId: "This repository is already added" },
    });

    expect(result.publicMessage).toBe("This repository is already added");
  });

  it("uses the default conflict copy when no target matches and no default is set", () => {
    const result = normalizeError(prismaError("P2002", { target: ["url"] }), {
      uniqueConstraint: { githubId: "This repository is already added" },
    });

    expect(result.publicMessage).toBe("Record with this data already exists");
  });

  it("uses defaultConflict when the caller supplies a map with no per-column entry", () => {
    const result = normalizeError(prismaError("P2002"), { notFound: "unrelated" });

    expect(result.code).toBe("CONFLICT");
    expect(result.publicMessage).toBe("Record with this data already exists");
  });

  it("treats a missing or non-array target as no column", () => {
    const missing = normalizeError(prismaError("P2002"), {
      uniqueConstraint: { githubId: "This repository is already added" },
    });
    const numeric = normalizeError(prismaError("P2002", { target: 123 as unknown as string }), {
      uniqueConstraint: { githubId: "This repository is already added" },
    });

    expect(missing.publicMessage).toBe("Record with this data already exists");
    expect(numeric.publicMessage).toBe("Record with this data already exists");
  });

  it("applies a custom copy keyed by the Prisma code's mapKey", () => {
    const overridden = normalizeError(prismaError("P2034"), { custom: "Retry the transaction" });
    const empty = normalizeError(prismaError("P2034"), { custom: "" });

    expect(overridden.code).toBe("BAD_REQUEST");
    expect(overridden.publicMessage).toBe("Retry the transaction");
    expect(empty.publicMessage).toBe("Conflicting concurrent update, please retry");
  });

  it("does not leak a notFound copy onto an unrelated code", () => {
    const result = normalizeError(prismaError("P2010"), { notFound: "Repository not found" });

    expect(result.code).toBe("INTERNAL_SERVER_ERROR");
    expect(result.publicMessage).toBe("Database query failed");
  });

  it("maps an Octokit status the app has copy for", () => {
    const result = normalizeError({ message: "Bad credentials", status: 401 });

    expect(result.kind).toBe("octokit");
    expect(result.code).toBe("UNAUTHORIZED");
    expect(result.publicMessage).toBe("GitHub token expired");
    expect(result.isUnexpected).toBe(false);
  });

  it("treats an unmapped Octokit status as an unexpected upstream fault", () => {
    const result = normalizeError({ message: "Server Error", status: 500 });

    expect(result.kind).toBe("octokit");
    expect(result.code).toBe("INTERNAL_SERVER_ERROR");
    expect(result.isUnexpected).toBe(true);
  });

  it("maps a ZodError to BAD_REQUEST with its issues", () => {
    const zod = Object.assign(new Error("invalid"), {
      issues: [{ message: "Invalid email", path: ["email"] }],
      name: "ZodError",
    });

    const result = normalizeError(zod);

    expect(result.kind).toBe("zod");
    expect(result.code).toBe("BAD_REQUEST");
    expect(result.zodIssues).toEqual([{ message: "Invalid email", path: ["email"] }]);
  });

  it("marks an unrecognized value unexpected and keeps its text for the logs", () => {
    const result = normalizeError("something odd");

    expect(result.kind).toBe("unknown");
    expect(result.code).toBe("INTERNAL_SERVER_ERROR");
    expect(result.isUnexpected).toBe(true);
  });

  it("never throws, whatever it is given", () => {
    for (const input of [null, undefined, 0, "", [], {}, Symbol("x"), new Error("e")]) {
      expect(() => normalizeError(input)).not.toThrow();
    }
  });
});

describe("findAppError", () => {
  it("finds an AppError nested in a cause chain", () => {
    const appError = new AppError({ code: "FORBIDDEN", publicMessage: "ssrf" });
    const wrapped = new TypeError("fetch failed", { cause: appError });

    expect(findAppError(wrapped)).toBe(appError);
  });

  it("finds one buried several levels deep", () => {
    const appError = new AppError({ code: "FORBIDDEN", publicMessage: "deep" });
    let error: Error = appError;
    for (let i = 0; i < 3; i++) {
      error = new Error("layer", { cause: error });
    }

    expect(findAppError(error)).toBe(appError);
  });

  it("stops at the depth bound instead of following a cycle forever", () => {
    const a = new Error("a") as Error & { cause?: unknown };
    const b = new Error("b") as Error & { cause?: unknown };
    a.cause = b;
    b.cause = a;

    expect(findAppError(a)).toBeUndefined();
  });

  it("returns undefined when there is no AppError", () => {
    expect(findAppError(new Error("plain"))).toBeUndefined();
    expect(findAppError(null)).toBeUndefined();
  });
});

describe("isNextControlFlowError", () => {
  it("recognizes the digest prefixes next/navigation throws", () => {
    expect(isNextControlFlowError({ digest: "NEXT_REDIRECT;replace;/dashboard;307;" })).toBe(true);
    expect(isNextControlFlowError({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" })).toBe(true);
    expect(isNextControlFlowError({ digest: "NEXT_NOT_FOUND" })).toBe(true);
  });

  it("ignores ordinary errors and lookalike digests", () => {
    expect(isNextControlFlowError(new Error("boom"))).toBe(false);
    expect(isNextControlFlowError({ digest: "SOMETHING_ELSE;1" })).toBe(false);
    expect(isNextControlFlowError(null)).toBe(false);
    expect(isNextControlFlowError("NEXT_REDIRECT")).toBe(false);
  });
});

type ErrorBody = {
  error: {
    code: string;
    message: string;
    messageCode: null | string;
    params: null | Record<string, string>;
    requestId: string;
  };
};

function storeWithRequest() {
  return buildRequestStore({
    method: "GET",
    path: "/api/example",
    req: new Request("http://localhost/api/example"),
  });
}

describe("toErrorResponse", () => {
  it("keeps messageCode and params for a public code and stamps the request id", async () => {
    const store = storeWithRequest();
    const error = new AppError({
      code: "NOT_FOUND",
      messageCode: "REPO_NOT_FOUND",
      params: { name: "acme" },
      publicMessage: "Repository not found",
    });

    const response = await requestContext.run(store, async () => toErrorResponse(error));
    const body = (await response.json()) as ErrorBody;

    expect(response.status).toBe(404);
    expect(body.error).toEqual({
      code: "NOT_FOUND",
      message: "Repository not found",
      messageCode: "REPO_NOT_FOUND",
      params: { name: "acme" },
      requestId: store.requestId,
    });
  });

  it("nulls the machine fields for a private code but keeps the request id", async () => {
    const store = storeWithRequest();
    const error = new AppError({
      code: "INTERNAL_SERVER_ERROR",
      messageCode: "REPO_NOT_FOUND",
      params: { name: "acme" },
      publicMessage: "relation does not exist",
    });

    const response = await requestContext.run(store, async () => toErrorResponse(error));
    const body = (await response.json()) as ErrorBody;

    expect(response.status).toBe(500);
    expect(body.error.message).toBe("relation does not exist");
    expect(body.error.messageCode).toBeNull();
    expect(body.error.params).toBeNull();
    expect(body.error.requestId).toBe(store.requestId);
  });

  it("falls back to null machine fields and an unknown request id outside a request", async () => {
    const error = new AppError({ code: "FORBIDDEN", publicMessage: "nope" });

    const response = toErrorResponse(error);
    const body = (await response.json()) as ErrorBody;

    expect(body.error.messageCode).toBeNull();
    expect(body.error.params).toBeNull();
    expect(body.error.requestId).toBe("unknown");
  });
});
