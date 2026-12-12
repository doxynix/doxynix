import { createHmac } from "node:crypto";

import { BannedEmailReason } from "@doxynix/shared";
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getNormalizedHash } from "@/server/utils/hash";

const SVIX_ID = "msg_2abcDEF123";
const SVIX_TIMESTAMP = String(Math.floor(Date.now() / 1000));
const ROW_ID = "delivery-row-1";
const SECRET = "whsec_0123456789abcdef0123456789abcdef";

type VerifyCall = { headers: Record<string, string>; payload: string };

const mocks = vi.hoisted(() => ({
  appLogger: {
    debug: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
  headerStore: new Headers(),
  markWebhookDeliveryFailed: vi.fn(),
  prisma: {
    $transaction: vi.fn(),
    bannedEmail: { upsert: vi.fn() },
    webhookDelivery: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  },
  revokeAccessForEmail: vi.fn(),
  toInternalAppError: vi.fn<(error: unknown) => Error>(),
  verifyCalls: [] as VerifyCall[],
  webhookSecrets: [] as string[],
}));

// The route reads the signing secret at import time, so the boundary module is stubbed; the spread
// keeps the real exports that hash.ts and email-guard.ts read.
vi.mock("@/shared/config/env.server", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, RESEND_WEBHOOK_SECRET: "whsec_0123456789abcdef0123456789abcdef" };
});

// svix is the trust boundary: this fake runs the real Standard Webhooks HMAC over
// `${id}.${timestamp}.${rawBody}` and returns the parsed event, the contract the route relies on.
vi.mock("svix", async () => {
  const { createHmac } = await import("node:crypto");

  return {
    Webhook: class {
      private readonly key: Buffer;

      constructor(secret: string) {
        mocks.webhookSecrets.push(secret);
        this.key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
      }

      verify(payload: string, headers: Record<string, string>) {
        mocks.verifyCalls.push({ headers: { ...headers }, payload });

        const expected = `v1,${createHmac("sha256", this.key)
          .update(`${headers["svix-id"]}.${headers["svix-timestamp"]}.${payload}`)
          .digest("base64")}`;

        if (headers["svix-signature"] !== expected) {
          throw new Error("No matching signature found");
        }

        // svix 2.x verifies the signature but returns nothing; the route must parse the raw body.
        return undefined;
      }
    },
  };
});

vi.mock("next/headers", () => ({ headers: async () => mocks.headerStore }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/server/utils/access-revocation", () => ({
  revokeAccessForEmail: mocks.revokeAccessForEmail,
}));
vi.mock("@/server/modules/webhooks/webhook-delivery-failure", () => ({
  markWebhookDeliveryFailed: mocks.markWebhookDeliveryFailed,
  toInternalAppError: mocks.toInternalAppError,
}));

import { POST } from "./route";

function sign(id: string, timestamp: string, payload: string): string {
  const key = Buffer.from(SECRET.replace(/^whsec_/, ""), "base64");
  const digest = createHmac("sha256", key).update(`${id}.${timestamp}.${payload}`).digest("base64");

  return `v1,${digest}`;
}

type EventOptions = {
  data?: Record<string, unknown>;
  type?: string;
};

function eventBody(options: EventOptions = {}): string {
  const { data = { email_id: "em_1", to: ["user@example.com"] }, type = "email.delivered" } =
    options;

  return JSON.stringify({
    created_at: "2026-11-29T10:00:00.000Z",
    data,
    type,
  });
}

type RequestOptions = {
  body?: string;
  headers?: Record<string, null | string>;
};

function webhookRequest(options: RequestOptions = {}): Request {
  const body = options.body ?? eventBody();
  const headers: Record<string, null | string> = {
    "svix-id": SVIX_ID,
    "svix-signature": sign(SVIX_ID, SVIX_TIMESTAMP, body),
    "svix-timestamp": SVIX_TIMESTAMP,
    ...options.headers,
  };

  mocks.headerStore = new Headers();
  for (const [key, value] of Object.entries(headers)) {
    if (value != null) {
      mocks.headerStore.set(key, value);
    }
  }

  return new Request("http://localhost/api/webhooks/resend", { body, method: "POST" });
}

async function readErrorBody(response: Response) {
  return (await response.json()) as {
    error: {
      code: string;
      message: string;
      messageCode: null | string;
      params: unknown;
      requestId: string;
    };
  };
}

function duplicateDeliveryError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields", {
    clientVersion: Prisma.prismaVersion.client,
    code: "P2002",
  });
}

function writeConflictError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("Write conflict", {
    clientVersion: Prisma.prismaVersion.client,
    code: "P2034",
  });
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.verifyCalls.length = 0;
  mocks.webhookSecrets.length = 0;

  mocks.prisma.webhookDelivery.create.mockResolvedValue({ id: ROW_ID });
  mocks.prisma.webhookDelivery.update.mockResolvedValue({ id: ROW_ID });
  mocks.prisma.bannedEmail.upsert.mockResolvedValue({ id: "banned-1" });
  mocks.prisma.$transaction.mockResolvedValue([]);
  mocks.revokeAccessForEmail.mockResolvedValue(0);
  mocks.markWebhookDeliveryFailed.mockResolvedValue(undefined);
  mocks.toInternalAppError.mockImplementation(() => new Error("Internal Error"));
});

describe("POST /api/webhooks/resend — svix signature gate", () => {
  // breaks when: any operand of the `svix_id == null || svix_timestamp == null ||
  // svix_signature == null` guard is dropped, so a header-less request reaches the verifier.
  it.each([
    { header: "svix-id", options: { headers: { "svix-id": null } } },
    { header: "svix-timestamp", options: { headers: { "svix-timestamp": null } } },
    { header: "svix-signature", options: { headers: { "svix-signature": null } } },
  ])("rejects a request missing $header before verifying", async ({ options }) => {
    const response = await POST(webhookRequest(options as unknown as RequestOptions));

    expect(response.status).toBe(400);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("BAD_REQUEST");
    expect(body.error.message).toBe("Missing svix headers");
    expect(mocks.webhookSecrets).toEqual([]);
    expect(mocks.verifyCalls).toEqual([]);
    expect(mocks.prisma.webhookDelivery.create).not.toHaveBeenCalled();
  });

  // breaks when: the try/catch around `wh.verify` is removed, so a forged signature escapes as a
  // 500 from the shared error handler instead of a 400.
  it("rejects a forged signature without creating a delivery row", async () => {
    const response = await POST(
      webhookRequest({
        headers: { "svix-signature": "v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" },
      }),
    );

    expect(response.status).toBe(400);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("BAD_REQUEST");
    expect(body.error.message).toBe("Verify failed");
    expect(mocks.prisma.webhookDelivery.create).not.toHaveBeenCalled();
    expect(mocks.prisma.bannedEmail.upsert).not.toHaveBeenCalled();
    expect(mocks.revokeAccessForEmail).not.toHaveBeenCalled();
  });

  // breaks when: the handler verifies anything other than the exact raw body (e.g. `await
  // req.json()` then re-serializing), because the whitespace-preserving payload stops matching.
  it("rejects a body that changed after it was signed", async () => {
    const signed = eventBody();
    const tampered = eventBody({ type: "email.bounced" });

    const response = await POST(
      webhookRequest({
        body: tampered,
        headers: { "svix-signature": sign(SVIX_ID, SVIX_TIMESTAMP, signed) },
      }),
    );

    expect(response.status).toBe(400);
    const body = await readErrorBody(response);
    expect(body.error.message).toBe("Verify failed");
    expect(mocks.prisma.webhookDelivery.create).not.toHaveBeenCalled();
  });

  // breaks when: the verifier is built with a hardcoded/empty secret, the raw body is not forwarded,
  // or one of the three svix headers is dropped from the header object.
  it("rejects a correctly signed body that is not JSON", async () => {
    const response = await POST(webhookRequest({ body: "not-json" }));
    const body = await readErrorBody(response);

    expect(response.status).toBe(400);
    expect(body.error.message).toBe("Invalid payload structure");
    expect(mocks.prisma.webhookDelivery.create).not.toHaveBeenCalled();
  });

  it("verifies the raw body with all three svix headers and the configured secret", async () => {
    const body = `{
  "created_at": "2026-11-29T10:00:00.000Z",
  "data": { "email_id": "em_1", "to": ["user@example.com"] },
  "type": "email.delivered"
}`;

    const response = await POST(webhookRequest({ body }));

    expect(mocks.webhookSecrets).toEqual([SECRET]);
    expect(mocks.verifyCalls).toEqual([
      {
        headers: {
          "svix-id": SVIX_ID,
          "svix-signature": sign(SVIX_ID, SVIX_TIMESTAMP, body),
          "svix-timestamp": SVIX_TIMESTAMP,
        },
        payload: body,
      },
    ]);
    expect(response.status).toBe(200);
  });

  // breaks when: the failing request stops being logged under the route scope, so a forged delivery
  // cannot be traced back to this entry point.
  it("logs a rejected signature under the route scope", async () => {
    await POST(webhookRequest({ headers: { "svix-signature": "v1,forged" } }));

    expect(mocks.appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "BAD_REQUEST",
        msg: "API error in webhooks/resend",
        unexpected: false,
      }),
    );
  });
});

describe("POST /api/webhooks/resend — payload validation", () => {
  // breaks when: `parseResult.success` is ignored (or the schema becomes permissive), so a payload
  // without `created_at`/`data` is treated as a delivery event.
  it("rejects a signed payload that fails the schema without touching the delivery row", async () => {
    const body = JSON.stringify({ type: "email.bounced" });

    const response = await POST(webhookRequest({ body }));

    expect(response.status).toBe(400);
    const body2 = await readErrorBody(response);
    expect(body2.error.code).toBe("BAD_REQUEST");
    expect(body2.error.message).toBe("Invalid payload structure");
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Invalid Resend webhook schema" }),
    );
    expect(mocks.prisma.webhookDelivery.create).not.toHaveBeenCalled();
    expect(mocks.prisma.bannedEmail.upsert).not.toHaveBeenCalled();
  });

  // breaks when: the zod error details are echoed to the client, leaking the internal schema shape.
  it("answers a schema failure with a generic message and no issue details", async () => {
    const response = await POST(webhookRequest({ body: "{}" }));

    const raw = await response.text();
    expect(raw).not.toContain("created_at");
    expect(raw).toContain("Invalid payload structure");
  });
});

describe("POST /api/webhooks/resend — bans and revocation", () => {
  const NORMALIZED = "alice@gmail.com";

  // breaks when: the reason map loses a type, the recipient is not normalized before the hash,
  // the ban is not upserted, the delivery is not flipped to SUCCESS, or revocation is skipped.
  it.each([
    { reason: BannedEmailReason.BOUNCED, type: "email.bounced" },
    { reason: BannedEmailReason.COMPLAINED, type: "email.complained" },
    { reason: BannedEmailReason.FAILED, type: "email.failed" },
    { reason: BannedEmailReason.SUPPRESSED, type: "email.suppressed" },
  ])(
    "bans the normalized recipient as $reason for $type and revokes access",
    async ({ reason, type }) => {
      const response = await POST(
        webhookRequest({
          body: eventBody({ data: { email_id: "em_1", to: ["  Alice+news@Gmail.com "] }, type }),
        }),
      );

      expect(mocks.prisma.bannedEmail.upsert).toHaveBeenCalledWith({
        create: { email: NORMALIZED, reason },
        update: { reason },
        where: { emailHash: getNormalizedHash(NORMALIZED) },
      });
      expect(mocks.prisma.$transaction).toHaveBeenCalledOnce();
      const batch = mocks.prisma.$transaction.mock.calls[0]?.[0] as unknown[];
      expect(batch).toHaveLength(2);
      expect(mocks.prisma.webhookDelivery.update).toHaveBeenCalledWith({
        data: { error: null, status: "SUCCESS" },
        where: { id: ROW_ID },
      });
      expect(mocks.revokeAccessForEmail).toHaveBeenCalledWith(mocks.prisma, NORMALIZED);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ ok: true });
    },
  );

  // breaks when: revocation runs before the ban transaction commits, so a failed ban still logs the
  // user out (and the ban is rolled back without them noticing).
  it("revokes access only after the ban transaction has been issued", async () => {
    await POST(webhookRequest({ body: eventBody({ type: "email.bounced" }) }));

    const transactionOrder = mocks.prisma.$transaction.mock.invocationCallOrder[0] ?? 0;
    const revokeOrder = mocks.revokeAccessForEmail.mock.invocationCallOrder[0] ?? 0;

    expect(transactionOrder).toBeGreaterThan(0);
    expect(revokeOrder).toBeGreaterThan(transactionOrder);
  });

  // breaks when: the raw address reaches the logs instead of the masked form (GDPR/PII), or the
  // normalizer stops collapsing the provider sub-address.
  it("never logs the raw recipient address", async () => {
    await POST(
      webhookRequest({
        body: eventBody({
          data: { email_id: "em_1", to: ["Alice+news@Gmail.com"] },
          type: "email.bounced",
        }),
      }),
    );

    const logged = JSON.stringify([
      mocks.appLogger.warn.mock.calls,
      mocks.appLogger.error.mock.calls,
    ]);
    expect(logged).not.toContain("Alice+news");
    expect(logged).not.toContain("alice+news");
  });

  // breaks when: a failing revocation is rethrown, so Resend sees a 500 for a delivery that was
  // already banned and retries the whole event.
  it("keeps the 200 and logs when revocation fails after the ban landed", async () => {
    const revokeError = new Error("session store unavailable");
    mocks.revokeAccessForEmail.mockRejectedValueOnce(revokeError);

    const response = await POST(webhookRequest({ body: eventBody({ type: "email.bounced" }) }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: revokeError, msg: "Ban landed, revocation failed" }),
    );
  });

  // breaks when: `data.to[0]` is used without the null guard, so a recipient-less event either
  // bans `undefined` or throws an unhelpful error.
  it("marks the delivery FAILED when the event carries no recipient", async () => {
    const response = await POST(
      webhookRequest({
        body: eventBody({ data: { email_id: "em_1", to: [] }, type: "email.bounced" }),
      }),
    );

    expect(mocks.prisma.webhookDelivery.update).toHaveBeenCalledWith({
      data: { error: "Webhook payload missing recipient email", status: "FAILED" },
      where: { id: ROW_ID },
    });
    expect(mocks.prisma.bannedEmail.upsert).not.toHaveBeenCalled();
    expect(mocks.revokeAccessForEmail).not.toHaveBeenCalled();
    expect(response.status).toBe(400);
    const body = await readErrorBody(response);
    expect(body.error.message).toBe("Invalid payload");
  });

  // breaks when: every webhook type is treated as a ban, so a plain `email.delivered` revokes a
  // healthy user's access.
  it("acknowledges an unrelated event without banning or revoking anyone", async () => {
    const response = await POST(webhookRequest());

    expect(mocks.prisma.webhookDelivery.create).toHaveBeenCalledWith({
      data: {
        deliveryId: SVIX_ID,
        event: "email.delivered",
        provider: "resend",
        status: "PROCESSING",
      },
    });
    expect(mocks.prisma.webhookDelivery.update).toHaveBeenCalledWith({
      data: { error: null, status: "SUCCESS" },
      where: { id: ROW_ID },
    });
    expect(mocks.prisma.bannedEmail.upsert).not.toHaveBeenCalled();
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
    expect(mocks.revokeAccessForEmail).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });
});

describe("POST /api/webhooks/resend — delivery idempotency", () => {
  // breaks when: the `existing?.status === "SUCCESS"` early return is dropped, so a replayed event
  // re-runs the ban and the revocation.
  it("does not re-ban a delivery that already succeeded", async () => {
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(duplicateDeliveryError());
    mocks.prisma.webhookDelivery.findUnique.mockResolvedValueOnce({
      id: ROW_ID,
      status: "SUCCESS",
    });

    const response = await POST(webhookRequest({ body: eventBody({ type: "email.bounced" }) }));

    expect(mocks.prisma.webhookDelivery.findUnique).toHaveBeenCalledWith({
      where: { provider_deliveryId: { deliveryId: SVIX_ID, provider: "resend" } },
    });
    expect(mocks.prisma.bannedEmail.upsert).not.toHaveBeenCalled();
    expect(mocks.revokeAccessForEmail).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ msg: "Already processed", ok: true });
  });

  // breaks when: the PROCESSING branch is dropped or made unconditional, so a concurrent retry
  // either double-bans or is answered 200 while the first attempt is still in flight.
  it("answers 202 while the same delivery is still processing", async () => {
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(duplicateDeliveryError());
    mocks.prisma.webhookDelivery.findUnique.mockResolvedValueOnce({
      id: ROW_ID,
      status: "PROCESSING",
    });

    const response = await POST(webhookRequest({ body: eventBody({ type: "email.bounced" }) }));

    expect(response.status).toBe(202);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("CONFLICT");
    expect(body.error.message).toBe("Processing in progress");
    expect(body.error.requestId).toBe(SVIX_ID);
    expect(mocks.prisma.bannedEmail.upsert).not.toHaveBeenCalled();
    expect(mocks.prisma.webhookDelivery.update).not.toHaveBeenCalled();
  });

  // breaks when: the FAILED branch is dropped, so a delivery that failed the first time is reported
  // as already processed and never retried.
  it("reclaims a failed delivery and processes it again", async () => {
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(duplicateDeliveryError());
    mocks.prisma.webhookDelivery.findUnique.mockResolvedValueOnce({ id: ROW_ID, status: "FAILED" });

    const response = await POST(webhookRequest({ body: eventBody({ type: "email.bounced" }) }));

    expect(mocks.prisma.webhookDelivery.update.mock.calls).toEqual([
      [
        {
          data: { error: null, status: "PROCESSING" },
          select: { id: true },
          where: { id: ROW_ID },
        },
      ],
      [{ data: { error: null, status: "SUCCESS" }, where: { id: ROW_ID } }],
    ]);
    expect(mocks.prisma.bannedEmail.upsert).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
  });

  // breaks when: the `existing == null` / unknown-status fall-through stops throwing, so the handler
  // proceeds with a null delivery id and crashes on the ban.
  it("answers 500 rather than processing when the duplicate row cannot be resolved", async () => {
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(duplicateDeliveryError());
    mocks.prisma.webhookDelivery.findUnique.mockResolvedValueOnce({ id: ROW_ID, status: "QUEUED" });

    const response = await POST(webhookRequest({ body: eventBody({ type: "email.bounced" }) }));

    expect(response.status).toBe(500);
    const body = await readErrorBody(response);
    expect(body.error.message).toBe("Internal Error: Delivery not initialized");
    expect(mocks.prisma.bannedEmail.upsert).not.toHaveBeenCalled();
  });
});

describe("POST /api/webhooks/resend — failure handling", () => {
  // breaks when: the P2002 narrowing becomes unconditional, so a write conflict is looked up as a
  // duplicate instead of surfacing as a DB error.
  it("surfaces a non-duplicate Prisma failure as a DB error", async () => {
    mocks.prisma.webhookDelivery.create.mockRejectedValueOnce(writeConflictError());

    const response = await POST(webhookRequest());

    expect(response.status).toBe(500);
    const body = await readErrorBody(response);
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error.message).toBe("DB Error");
    expect(mocks.prisma.webhookDelivery.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.bannedEmail.upsert).not.toHaveBeenCalled();
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "INTERNAL_SERVER_ERROR",
        msg: "Unhandled API error in webhooks/resend",
        unexpected: true,
      }),
    );
  });

  // breaks when: the ban transaction failure stops marking the delivery FAILED, so the row stays
  // PROCESSING and every retry is answered 202.
  it("marks the delivery failed and hides internals when the ban transaction fails", async () => {
    const leaky = new Error("connect ECONNREFUSED postgres://user:secret@db:5432/prod");
    mocks.prisma.$transaction.mockRejectedValueOnce(leaky);

    const response = await POST(webhookRequest({ body: eventBody({ type: "email.bounced" }) }));

    expect(mocks.markWebhookDeliveryFailed).toHaveBeenCalledWith(ROW_ID, leaky);
    expect(mocks.toInternalAppError).toHaveBeenCalledWith(leaky);
    expect(mocks.revokeAccessForEmail).not.toHaveBeenCalled();

    const raw = await response.text();
    expect(raw).not.toContain("postgres://");
    expect(raw).not.toContain("ECONNREFUSED");
    expect(response.status).toBe(500);
    expect((JSON.parse(raw) as { error: { message: string } }).error.message).toBe(
      "Internal Error",
    );
  });

  // breaks when: a thrown ban error is reported as a client error, so Resend stops retrying a
  // delivery that never landed.
  it("reports a ban failure as unexpected so the 500 is not masked as a client error", async () => {
    mocks.prisma.$transaction.mockRejectedValueOnce(new Error("deadlock detected"));

    await POST(webhookRequest({ body: eventBody({ type: "email.bounced" }) }));

    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Failed to process transaction" }),
    );
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "Unhandled API error in webhooks/resend",
        unexpected: true,
      }),
    );
  });
});
