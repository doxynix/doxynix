import { MessageCode } from "@doxynix/shared";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import { AppError } from "@/server/core/api-error";
import { billingIdempotencyKey } from "@/server/core/billing/idempotency";
import type { DbClient } from "@/server/core/db";

import { BillingCatalogError } from "./billing.catalog";
import {
  beginBillingOperation,
  canonicalRequestHash,
  failBillingOperation,
  runBillingOperation,
  sanitizeBillingResult,
} from "./billing.operations";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const REQUEST_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";
const OPERATION_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a60";

type OperationRow = {
  errorCode: null | string;
  id: string;
  requestHash: string;
  resultJson: unknown;
  status: string;
  externalObjectId: null | string;
};

function row(overrides: Partial<OperationRow> = {}): OperationRow {
  return {
    errorCode: null,
    externalObjectId: null,
    id: OPERATION_ID,
    requestHash: "",
    resultJson: null,
    status: "STARTED",
    ...overrides,
  };
}

// The service only needs four delegate methods, but it is typed against Prisma's client so that
// BILL-06 can pass the real one; the fake is cast once, here, instead of at every call site.
function fakeDb(operations: {
  create?: unknown;
  findUnique?: unknown;
  update?: unknown;
  updateMany?: unknown;
}): DbClient {
  return { billingOperation: operations } as unknown as DbClient;
}

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields", {
    clientVersion: Prisma.prismaVersion.client,
    code: "P2002",
  });
}

function recordNotFound() {
  return new Prisma.PrismaClientKnownRequestError("Record not found", {
    clientVersion: Prisma.prismaVersion.client,
    code: "P2025",
  });
}

const OPERATION_SELECT = {
  errorCode: true,
  externalObjectId: true,
  id: true,
  requestHash: true,
  resultJson: true,
  status: true,
};

const baseInput = {
  actorUserId: null,
  operation: "CHECKOUT_CREATE",
  requestBody: { quantity: 2 },
  requestId: REQUEST_ID,
  workspaceId: WORKSPACE_ID,
};

describe("billing operation idempotency", () => {
  it("runs the action once and replays the stored result for the same request", async () => {
    const requestHash = canonicalRequestHash(baseInput.requestBody);
    const execute = vi.fn(async () => ({
      externalObjectId: "cs_1",
      result: { sessionId: "cs_1" },
    }));
    const create = vi
      .fn()
      .mockResolvedValueOnce(row({ requestHash }))
      .mockRejectedValueOnce(uniqueViolation());
    const findUnique = vi
      .fn()
      .mockResolvedValue(
        row({ requestHash, resultJson: { sessionId: "cs_1" }, status: "COMPLETED" }),
      );
    const update = vi.fn().mockResolvedValue(row({ requestHash, status: "COMPLETED" }));
    const db = fakeDb({ create, findUnique, update, updateMany: vi.fn() });

    const first = await runBillingOperation(db, { ...baseInput, execute });
    const second = await runBillingOperation(db, { ...baseInput, execute });

    expect(execute).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(first).toEqual({
      operationId: OPERATION_ID,
      replayed: false,
      result: { sessionId: "cs_1" },
    });
    expect(second).toEqual({
      operationId: OPERATION_ID,
      replayed: true,
      result: { sessionId: "cs_1" },
    });
    expect(findUnique).toHaveBeenCalledWith({
      select: OPERATION_SELECT,
      where: {
        workspaceId_requestId: { requestId: REQUEST_ID, workspaceId: WORKSPACE_ID },
      },
    });
  });

  it("rejects the same request id with a different body as a conflict", async () => {
    const execute = vi.fn();
    const create = vi.fn().mockRejectedValue(uniqueViolation());
    const findUnique = vi
      .fn()
      .mockResolvedValue(row({ requestHash: canonicalRequestHash({ quantity: 1 }) }));
    const db = fakeDb({ create, findUnique, update: vi.fn(), updateMany: vi.fn() });

    await expect(
      runBillingOperation(db, { ...baseInput, execute, requestBody: { quantity: 3 } }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "BILLING_IDEMPOTENCY_CONFLICT",
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it("lets only one of two concurrent calls run the action", async () => {
    const requestHash = canonicalRequestHash(baseInput.requestBody);
    const execute = vi.fn(async () => {
      await Promise.resolve();

      return { result: { sessionId: "cs_1" } };
    });
    const create = vi
      .fn()
      .mockResolvedValueOnce(row({ requestHash }))
      .mockRejectedValueOnce(uniqueViolation());
    const findUnique = vi.fn().mockResolvedValue(row({ requestHash }));
    const update = vi.fn().mockResolvedValue(row({ requestHash, status: "COMPLETED" }));
    const db = fakeDb({ create, findUnique, update, updateMany: vi.fn() });

    const results = await Promise.allSettled([
      runBillingOperation(db, { ...baseInput, execute }),
      runBillingOperation(db, { ...baseInput, execute }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({
      code: "CONFLICT",
      message: "BILLING_OPERATION_IN_PROGRESS",
    });
    expect(execute).toHaveBeenCalledTimes(1);
    // Two insert attempts, one accepted by the unique constraint: a single operation row.
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("stores a result without URLs, emails or amounts", async () => {
    const requestHash = canonicalRequestHash(baseInput.requestBody);
    const execute = vi.fn(async () => ({
      result: {
        amountTotal: 1900,
        checkoutUrl: "https://checkout.stripe.com/c/pay/cs_1",
        customerEmail: "alice@example.com",
        link: "https://checkout.stripe.com/c/pay/cs_1",
        note: "write to alice@example.com",
        scheme: "h2c://internal",
        sessionId: "cs_1",
      },
    }));
    let stored: unknown;
    const create = vi.fn().mockResolvedValue(row({ requestHash }));
    const update = vi.fn(async (args: { data: { resultJson: unknown } }) => {
      stored = args.data.resultJson;

      return row({ requestHash, status: "COMPLETED" });
    });
    const db = fakeDb({ create, findUnique: vi.fn(), update, updateMany: vi.fn() });

    await runBillingOperation(db, { ...baseInput, execute });

    expect(stored).toEqual({
      link: "[redacted]",
      note: "[redacted]",
      scheme: "[redacted]",
      sessionId: "cs_1",
    });
    expect(JSON.stringify(stored)).not.toContain("https://");
    expect(JSON.stringify(stored)).not.toContain("@");
  });

  it("allows one retry after a failure", async () => {
    const requestHash = canonicalRequestHash(baseInput.requestBody);
    const execute = vi.fn(async () => ({ result: { sessionId: "cs_2" } }));
    const create = vi.fn().mockRejectedValue(uniqueViolation());
    const findUnique = vi
      .fn()
      .mockResolvedValue(
        row({ errorCode: "BILLING_OPERATION_FAILED", requestHash, status: "FAILED" }),
      );
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const update = vi.fn().mockResolvedValue(row({ requestHash, status: "COMPLETED" }));
    const db = fakeDb({ create, findUnique, update, updateMany });

    const run = await runBillingOperation(db, { ...baseInput, execute });

    expect(run.replayed).toBe(false);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith({
      data: { errorCode: null, status: "STARTED" },
      where: { id: OPERATION_ID, status: "FAILED" },
    });
  });

  it("does not retry when another caller already resumed the failed operation", async () => {
    const requestHash = canonicalRequestHash(baseInput.requestBody);
    const execute = vi.fn();
    const create = vi.fn().mockRejectedValue(uniqueViolation());
    const findUnique = vi.fn().mockResolvedValue(row({ requestHash, status: "FAILED" }));
    const db = fakeDb({
      create,
      findUnique,
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    });

    await expect(runBillingOperation(db, { ...baseInput, execute })).rejects.toMatchObject({
      code: "CONFLICT",
      message: "BILLING_OPERATION_IN_PROGRESS",
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it("rejects a request id that is not a UUID", async () => {
    const db = fakeDb({});

    await expect(
      runBillingOperation(db, { ...baseInput, execute: vi.fn(), requestId: "not-a-uuid" }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "INVALID_BILLING_OPERATION_REQUEST",
    });
  });
});

describe("canonicalRequestHash", () => {
  it("ignores object key order across nesting", () => {
    const ordered = { a: 1, b: { c: 2, d: 3 } };
    const reversed = Object.fromEntries(
      Object.entries(ordered)
        .reverse()
        .map(([key, value]) => [
          key,
          typeof value === "object" ? Object.fromEntries(Object.entries(value).reverse()) : value,
        ]),
    );

    expect(canonicalRequestHash(reversed)).toBe(canonicalRequestHash(ordered));
  });

  it("changes when a value changes", () => {
    expect(canonicalRequestHash({ quantity: 1 })).not.toBe(canonicalRequestHash({ quantity: 2 }));
  });

  it("hashes each value type into its canonical byte form", () => {
    // SHA-256 of the canonical strings: "null", '"a"', "true", "1.5", '"10"',
    // '"1970-01-01T00:00:00.000Z"', '[1,null,"x"]', '{"a":1,"b":2}'.
    expect(canonicalRequestHash(null)).toBe(
      "74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b",
    );
    expect(canonicalRequestHash(undefined)).toBe(
      "74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b",
    );
    expect(canonicalRequestHash("a")).toBe(
      "ac8d8342bbb2362d13f0a559a3621bb407011368895164b628a54f7fc33fc43c",
    );
    expect(canonicalRequestHash(true)).toBe(
      "b5bea41b6c623f7c09f1bf24dcae58ebab3c0cdd90ad966bc43a45b44867e12b",
    );
    expect(canonicalRequestHash(false)).toBe(
      "fcbcf165908dd18a9e49f7ff27810176db8e9f63b4352213741664245224f8aa",
    );
    expect(canonicalRequestHash(1.5)).toBe(
      "9f29a130438b81170b92a42650f9a94291ecad60bd47af2a3886e75f7f728725",
    );
    expect(canonicalRequestHash(Number.NaN)).toBe(
      "74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b",
    );
    expect(canonicalRequestHash(10n)).toBe(
      "536549599ec6c3b859cd3970025779a13d061783c73e663fea7f963e98379aa8",
    );
    expect(canonicalRequestHash(new Date("1970-01-01T00:00:00.000Z"))).toBe(
      "f5a340121e9b8aeb98b099357bf182e888ad06b759a1c9dec682f7b34030b84b",
    );
    expect(canonicalRequestHash([1, undefined, "x"])).toBe(
      "821ba201c1e4a0feca08ca4924d37d121602845264030a58dae84a446d9cedb2",
    );
    expect(canonicalRequestHash({ a: 1, b: 2, skip: undefined })).toBe(
      "43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777",
    );
  });
});

describe("sanitizeBillingResult", () => {
  it("keeps scalars, dates and arrays JSON-safe without dropping them", () => {
    expect(sanitizeBillingResult(null)).toBeNull();
    expect(sanitizeBillingResult(undefined)).toBeUndefined();
    expect(sanitizeBillingResult("plain")).toBe("plain");
    expect(sanitizeBillingResult("a@b")).toBe("a@b");
    expect(sanitizeBillingResult("see https://example.test later")).toBe(
      "see https://example.test later",
    );
    expect(sanitizeBillingResult("a@b.co")).toBe("[redacted]");
    expect(sanitizeBillingResult("https://example.test")).toBe("[redacted]");
    expect(sanitizeBillingResult(42)).toBe(42);
    expect(sanitizeBillingResult(Number.NaN)).toBeNull();
    expect(sanitizeBillingResult(true)).toBe(true);
    expect(sanitizeBillingResult(10n)).toBe("10");
    expect(sanitizeBillingResult(new Date("2020-01-02T03:04:05.000Z"))).toBe(
      "2020-01-02T03:04:05.000Z",
    );
    expect(sanitizeBillingResult([1, "a", null])).toStrictEqual([1, "a", null]);
  });

  it("redacts nested objects at the depth limit", () => {
    const object = { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } };

    expect(sanitizeBillingResult(object)).toStrictEqual({
      a: { b: { c: { d: { e: { f: "[redacted]" } } } } },
    });
    expect(sanitizeBillingResult([[[[[[[1]]]]]]])).toStrictEqual([[[[[["[redacted]"]]]]]]);
  });
});

describe("billingIdempotencyKey", () => {
  it("builds a namespaced key from workspace and request ids", () => {
    const key = billingIdempotencyKey({
      environment: "sandbox",
      operation: "checkout",
      requestId: REQUEST_ID,
      workspaceId: WORKSPACE_ID,
    });

    expect(key).toBe(`doxynix:sandbox:checkout:${WORKSPACE_ID}:${REQUEST_ID}`);
    expect(key.length).toBeLessThanOrEqual(255);
  });

  it("refuses a key longer than Stripe accepts", () => {
    expect(() =>
      billingIdempotencyKey({
        environment: "x".repeat(300),
        operation: "checkout",
        requestId: REQUEST_ID,
        workspaceId: WORKSPACE_ID,
      }),
    ).toThrow(/255/);
  });

  it("refuses a key that contains an email address", () => {
    expect(() =>
      billingIdempotencyKey({
        environment: "ops@example.com",
        operation: "checkout",
        requestId: REQUEST_ID,
        workspaceId: WORKSPACE_ID,
      }),
    ).toThrow(/email/i);
  });
});

describe("billing operation bookkeeping", () => {
  it("persists the STARTED row with the actor and the projection", async () => {
    const create = vi.fn().mockResolvedValue(row());
    const db = fakeDb({ create });

    const start = await beginBillingOperation(db, { ...baseInput, actorUserId: "user-1" });

    expect(start).toStrictEqual({ operation: row(), state: "started" });
    expect(create).toHaveBeenCalledWith({
      data: {
        actorUserId: "user-1",
        operation: "CHECKOUT_CREATE",
        requestHash: canonicalRequestHash(baseInput.requestBody),
        requestId: REQUEST_ID,
        status: "STARTED",
        workspaceId: WORKSPACE_ID,
      },
      select: OPERATION_SELECT,
    });
  });

  it("rethrows a non-P2002 insert failure without a second lookup", async () => {
    const error = recordNotFound();
    const findUnique = vi.fn();
    const db = fakeDb({ create: vi.fn().mockRejectedValue(error), findUnique });

    await expect(beginBillingOperation(db, baseInput)).rejects.toBe(error);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("rethrows a non-Prisma insert failure", async () => {
    const error = new Error("connection reset");
    const findUnique = vi.fn();
    const db = fakeDb({ create: vi.fn().mockRejectedValue(error), findUnique });

    await expect(beginBillingOperation(db, baseInput)).rejects.toBe(error);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("rethrows the original violation when the winning row cannot be read", async () => {
    const error = uniqueViolation();
    const db = fakeDb({
      create: vi.fn().mockRejectedValue(error),
      findUnique: vi.fn().mockResolvedValue(null),
    });

    await expect(beginBillingOperation(db, baseInput)).rejects.toBe(error);
  });

  it("stores DbNull when the action produces no result", async () => {
    const requestHash = canonicalRequestHash(baseInput.requestBody);
    const create = vi.fn().mockResolvedValue(row({ requestHash }));
    const update = vi.fn().mockResolvedValue(row({ requestHash, status: "COMPLETED" }));
    const db = fakeDb({ create, findUnique: vi.fn(), update, updateMany: vi.fn() });

    await runBillingOperation(db, { ...baseInput, execute: vi.fn(async () => ({})) });

    expect(update).toHaveBeenCalledWith({
      data: {
        errorCode: null,
        externalObjectId: null,
        resultJson: Prisma.DbNull,
        status: "COMPLETED",
      },
      where: { id: OPERATION_ID },
    });
  });

  it("stores the AppError message code and rethrows the failure", async () => {
    const requestHash = canonicalRequestHash(baseInput.requestBody);
    const create = vi.fn().mockResolvedValue(row({ requestHash }));
    const update = vi.fn().mockResolvedValue(row({ status: "FAILED" }));
    const db = fakeDb({ create, findUnique: vi.fn(), update, updateMany: vi.fn() });
    const error = new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.BILLING_IDEMPOTENCY_CONFLICT,
      publicMessage: "conflict",
    });

    await expect(
      runBillingOperation(db, { ...baseInput, execute: vi.fn().mockRejectedValue(error) }),
    ).rejects.toBe(error);
    expect(update).toHaveBeenCalledWith({
      data: { errorCode: MessageCode.BILLING_IDEMPOTENCY_CONFLICT, status: "FAILED" },
      where: { id: OPERATION_ID },
    });
  });

  it("falls back to the AppError code when it has no message code", async () => {
    const requestHash = canonicalRequestHash(baseInput.requestBody);
    const create = vi.fn().mockResolvedValue(row({ requestHash }));
    const update = vi.fn().mockResolvedValue(row({ status: "FAILED" }));
    const db = fakeDb({ create, findUnique: vi.fn(), update, updateMany: vi.fn() });

    await expect(
      runBillingOperation(db, {
        ...baseInput,
        execute: vi
          .fn()
          .mockRejectedValue(
            new AppError({ code: "PRECONDITION_FAILED", publicMessage: "precondition" }),
          ),
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(update).toHaveBeenCalledWith({
      data: { errorCode: "PRECONDITION_FAILED", status: "FAILED" },
      where: { id: OPERATION_ID },
    });
  });

  it("stores a catalog error code", async () => {
    const requestHash = canonicalRequestHash(baseInput.requestBody);
    const create = vi.fn().mockResolvedValue(row({ requestHash }));
    const update = vi.fn().mockResolvedValue(row({ status: "FAILED" }));
    const db = fakeDb({ create, findUnique: vi.fn(), update, updateMany: vi.fn() });

    await expect(
      runBillingOperation(db, {
        ...baseInput,
        execute: vi.fn().mockRejectedValue(new BillingCatalogError("UNKNOWN_PRICE", "unknown")),
      }),
    ).rejects.toBeInstanceOf(BillingCatalogError);
    expect(update).toHaveBeenCalledWith({
      data: { errorCode: "UNKNOWN_PRICE", status: "FAILED" },
      where: { id: OPERATION_ID },
    });
  });

  it("stores the generic code for an unexpected failure", async () => {
    const requestHash = canonicalRequestHash(baseInput.requestBody);
    const create = vi.fn().mockResolvedValue(row({ requestHash }));
    const update = vi.fn().mockResolvedValue(row({ status: "FAILED" }));
    const db = fakeDb({ create, findUnique: vi.fn(), update, updateMany: vi.fn() });

    await expect(
      runBillingOperation(db, {
        ...baseInput,
        execute: vi.fn().mockRejectedValue(new Error("boom")),
      }),
    ).rejects.toThrow("boom");
    expect(update).toHaveBeenCalledWith({
      data: { errorCode: "BILLING_OPERATION_FAILED", status: "FAILED" },
      where: { id: OPERATION_ID },
    });
  });

  it("truncates an externally supplied error code to the column width", async () => {
    const update = vi.fn().mockResolvedValue(row());
    const db = fakeDb({ update });

    await failBillingOperation(db, { errorCode: "E".repeat(80), operationId: OPERATION_ID });

    expect(update).toHaveBeenCalledWith({
      data: { errorCode: "E".repeat(64), status: "FAILED" },
      where: { id: OPERATION_ID },
    });
  });

  it("keeps the original failure when marking the operation failed also fails", async () => {
    const requestHash = canonicalRequestHash(baseInput.requestBody);
    const create = vi.fn().mockResolvedValue(row({ requestHash }));
    const update = vi.fn().mockRejectedValue(new Error("db down"));
    const db = fakeDb({ create, findUnique: vi.fn(), update, updateMany: vi.fn() });
    const error = new Error("execute failed");

    await expect(
      runBillingOperation(db, { ...baseInput, execute: vi.fn().mockRejectedValue(error) }),
    ).rejects.toBe(error);
    expect(update).toHaveBeenCalledOnce();
  });
});
