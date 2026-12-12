import { createHash } from "node:crypto";

import { BillingOperationStatus, MessageCode } from "@doxynix/shared";
import { Prisma } from "@prisma/client";

import { AppError } from "@/server/core/api-error";
import type { DbClient } from "@/server/core/db";

import { BillingCatalogError } from "./billing.catalog";
import { type BillingOperationRequest, BillingOperationRequestSchema } from "./billing.schemas";

// Keys whose values never belong in a stored result: links, personal data and money. Stripe
// amounts are the ledger's job, not an operation payload.
const SENSITIVE_KEY_PATTERN =
  /address|amount|card|cents|email|iban|price|secret|tax|token|total|url/i;
const EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const URL_PATTERN = /^[a-z][a-z\d+.-]*:\/\//i;
const REDACTED = "[redacted]";
const MAX_RESULT_DEPTH = 6;

const OPERATION_SELECT = {
  errorCode: true,
  externalObjectId: true,
  id: true,
  requestHash: true,
  resultJson: true,
  status: true,
} as const;

export type BillingOperationRow = {
  errorCode: null | string;
  id: string;
  requestHash: string;
  resultJson: unknown;
  status: string;
  externalObjectId: null | string;
};

export type BillingOperationStart =
  | { operation: BillingOperationRow; result: unknown; state: "completed" }
  | { operation: BillingOperationRow; state: "failed" }
  | { operation: BillingOperationRow; state: "in_progress" }
  | { operation: BillingOperationRow; state: "started" };

export type BeginBillingOperationInput = {
  actorUserId?: null | string;
  operation: string;
  requestBody: unknown;
  requestId: string;
  workspaceId: string;
};

export type BillingOperationExecution = {
  result?: unknown;
  externalObjectId?: null | string;
};

export type RunBillingOperationInput = BeginBillingOperationInput & {
  execute: () => Promise<BillingOperationExecution>;
};

export type BillingOperationRun = {
  operationId: string;
  replayed: boolean;
  result: unknown;
};

// Deterministic serialization: sorted keys, explicit number/Date handling, undefined dropped.
// Two bodies that differ only in key order must hash identically.
function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) {
    return "null";
  }

  if (typeof value === "string") {
    return JSON.stringify(value);
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? JSON.stringify(value) : "null";
  }

  if (typeof value === "bigint") {
    return JSON.stringify(value.toString());
  }

  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }

  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, nested]) => nested !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : 1))
      .map(([key, nested]) => `${JSON.stringify(key)}:${canonicalJson(nested)}`);

    return `{${entries.join(",")}}`;
  }

  return JSON.stringify(String(value));
}

export function canonicalRequestHash(requestBody: unknown): string {
  return createHash("sha256").update(canonicalJson(requestBody)).digest("hex");
}

// Deliberately separate from `sanitizePayload`: that one redacts secrets for logs, while an
// operation result must also drop money, URLs and tax ids, and stay JSON-safe for JSONB.
function sanitizeBillingValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return URL_PATTERN.test(value) || EMAIL_PATTERN.test(value) ? REDACTED : value;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value === "bigint") {
    return value.toString();
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (depth >= MAX_RESULT_DEPTH) {
    return REDACTED;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeBillingValue(item, depth + 1));
  }

  if (typeof value === "object") {
    const clean: Record<string, unknown> = {};

    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        continue;
      }

      clean[key] = sanitizeBillingValue(nested, depth + 1);
    }

    return clean;
  }

  return REDACTED;
}

// Safe to persist: no links, no personal data, no money.
export function sanitizeBillingResult(result: unknown): unknown {
  return sanitizeBillingValue(result, 0);
}

function idempotencyConflict(): AppError {
  return new AppError({
    code: "CONFLICT",
    messageCode: MessageCode.BILLING_IDEMPOTENCY_CONFLICT,
    publicMessage: "BILLING_IDEMPOTENCY_CONFLICT",
  });
}

function operationInProgress(): AppError {
  return new AppError({
    code: "CONFLICT",
    messageCode: MessageCode.BILLING_OPERATION_IN_PROGRESS,
    publicMessage: "BILLING_OPERATION_IN_PROGRESS",
  });
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function errorCodeFor(error: unknown): string {
  if (error instanceof AppError) {
    return error.messageCode ?? error.code;
  }

  if (error instanceof BillingCatalogError) {
    return error.code;
  }

  return "BILLING_OPERATION_FAILED";
}

function parseRequest(input: BeginBillingOperationInput): BillingOperationRequest {
  const parsed = BillingOperationRequestSchema.safeParse({
    operation: input.operation,
    requestId: input.requestId,
    workspaceId: input.workspaceId,
  });

  if (!parsed.success) {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.INVALID_BILLING_OPERATION_REQUEST,
      publicMessage: "INVALID_BILLING_OPERATION_REQUEST",
    });
  }

  return parsed.data;
}

function existingOperationState(operation: BillingOperationRow): BillingOperationStart {
  if (operation.status === BillingOperationStatus.COMPLETED) {
    return { operation, result: operation.resultJson, state: "completed" };
  }

  if (operation.status === BillingOperationStatus.FAILED) {
    return { operation, state: "failed" };
  }

  // STARTED, or a status this code does not know: never re-run a command we cannot prove failed.
  return { operation, state: "in_progress" };
}

// Read-only: returns the existing operation for this request id, or null when there is none.
// Reusing a request id with a different body is a conflict here exactly as it is on insert.
export async function lookupBillingOperation(
  db: DbClient,
  input: BeginBillingOperationInput,
): Promise<BillingOperationStart | null> {
  const request = parseRequest(input);
  const requestHash = canonicalRequestHash(input.requestBody);

  const existing = await db.billingOperation.findUnique({
    select: OPERATION_SELECT,
    where: {
      workspaceId_requestId: {
        requestId: request.requestId,
        workspaceId: request.workspaceId,
      },
    },
  });

  if (existing == null) {
    return null;
  }

  if (existing.requestHash !== requestHash) {
    throw idempotencyConflict();
  }

  return existingOperationState(existing);
}

export async function beginBillingOperation(
  db: DbClient,
  input: BeginBillingOperationInput,
): Promise<BillingOperationStart> {
  const request = parseRequest(input);
  const requestHash = canonicalRequestHash(input.requestBody);

  try {
    const created = await db.billingOperation.create({
      data: {
        actorUserId: input.actorUserId ?? null,
        operation: request.operation,
        requestHash,
        requestId: request.requestId,
        status: BillingOperationStatus.STARTED,
        workspaceId: request.workspaceId,
      },
      select: OPERATION_SELECT,
    });

    return { operation: created, state: "started" };
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error;
    }

    // A concurrent caller won the insert; the unique constraint, not the queue, is the guarantee.
    const existing = await lookupBillingOperation(db, input);

    if (existing == null) {
      throw error;
    }

    return existing;
  }
}

export async function completeBillingOperation(
  db: DbClient,
  input: { operationId: string; result?: unknown; externalObjectId?: null | string },
): Promise<void> {
  const sanitized = sanitizeBillingResult(input.result);
  const resultJson: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput =
    sanitized === undefined ? Prisma.DbNull : (sanitized as Prisma.InputJsonValue);

  await db.billingOperation.update({
    data: {
      errorCode: null,
      externalObjectId: input.externalObjectId ?? null,
      resultJson,
      status: BillingOperationStatus.COMPLETED,
    },
    where: { id: input.operationId },
  });
}

export async function failBillingOperation(
  db: DbClient,
  input: { errorCode: string; operationId: string },
): Promise<void> {
  await db.billingOperation.update({
    data: { errorCode: input.errorCode.slice(0, 64), status: BillingOperationStatus.FAILED },
    where: { id: input.operationId },
  });
}

export async function runBillingOperation(
  db: DbClient,
  input: RunBillingOperationInput,
): Promise<BillingOperationRun> {
  const start = await beginBillingOperation(db, input);

  if (start.state === "completed") {
    return { operationId: start.operation.id, replayed: true, result: start.result };
  }

  if (start.state === "in_progress") {
    throw operationInProgress();
  }

  if (start.state === "failed") {
    // Retry after a failure is allowed, but only one retry may win the transition.
    const resumed = await db.billingOperation.updateMany({
      data: { errorCode: null, status: BillingOperationStatus.STARTED },
      where: { id: start.operation.id, status: BillingOperationStatus.FAILED },
    });

    if (resumed.count === 0) {
      throw operationInProgress();
    }
  }

  try {
    const execution = await input.execute();

    await completeBillingOperation(db, {
      externalObjectId: execution.externalObjectId,
      operationId: start.operation.id,
      result: execution.result,
    });

    return { operationId: start.operation.id, replayed: false, result: execution.result };
  } catch (error) {
    try {
      await failBillingOperation(db, {
        errorCode: errorCodeFor(error),
        operationId: start.operation.id,
      });
    } catch {
      // The operation stays STARTED; the caller still receives the original failure.
    }

    throw error;
  }
}
