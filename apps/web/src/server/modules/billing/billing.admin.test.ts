import { readFileSync } from "node:fs";

import { join } from "pathe";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { appLogger } from "@/server/core/app-logger";
import type { DbClient } from "@/server/core/db";

import { listBillingIssues, replayBillingEvent, resolveBillingIssue } from "./billing.admin";
import { billingRouter } from "./billing.router";

const EVENT_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const ISSUE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";
const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5f";

const triggerMock = vi.hoisted(() => vi.fn());
const metricMock = vi.hoisted(() => vi.fn());
const alertMock = vi.hoisted(() => vi.fn());
const projectMock = vi.hoisted(() => vi.fn());
const stripeMock = vi.hoisted(() => ({ subscriptions: { retrieve: vi.fn() } }));

vi.mock("@trigger.dev/sdk", () => ({ tasks: { trigger: triggerMock } }));
vi.mock("./billing.subscriptions", () => ({ projectSubscription: projectMock }));
vi.mock("@/server/core/billing/stripe-client", () => ({
  getStripeClient: () => stripeMock,
}));
vi.mock("@/server/core/billing/metrics", () => ({
  captureBillingAlert: alertMock,
  recordBillingMetric: metricMock,
}));

function createDb() {
  const db = {
    $transaction: vi.fn(),
    billingCustomer: { findFirst: vi.fn().mockResolvedValue(null) },
    billingEvent: {
      findUnique: vi.fn().mockResolvedValue({
        externalEventId: "evt_1",
        payload: { data: { object: { customer: "cus_1" } } },
        replayCount: 2,
        status: "DEAD_LETTER",
      }),
      update: vi.fn().mockResolvedValue({}),
    },
    billingIssue: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue({ details: { type: "invoice.paid" }, status: "OPEN" }),
      update: vi.fn().mockResolvedValue({}),
    },
    billingSubscription: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };

  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));

  return db;
}

function stripeSubscription() {
  return {
    cancel_at: null,
    cancel_at_period_end: false,
    customer: "cus_1",
    id: "sub_1",
    items: {
      data: [
        {
          current_period_end: 1_800_000_000,
          current_period_start: 1_790_000_000,
          id: "si_1",
          price: { currency: "usd", id: "price_pro", recurring: { interval: "month" } },
          quantity: 1,
        },
      ],
    },
    latest_invoice: null,
    status: "active",
  };
}

function asDb(db: ReturnType<typeof createDb>): DbClient {
  return db as unknown as DbClient;
}

describe("replayBillingEvent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    triggerMock.mockResolvedValue({ id: "run_2" });
  });

  it("re-enqueues a dead-lettered event with a replay suffix", async () => {
    const db = createDb();

    const result = await replayBillingEvent(asDb(db), {
      actorUserId: "admin_1",
      billingEventId: EVENT_ID,
    });

    expect(result).toEqual({ runId: "run_2" });
    expect(triggerMock).toHaveBeenCalledWith(
      "billing-process-stripe-event",
      { billingEventId: EVENT_ID },
      { concurrencyKey: "customer:cus_1", idempotencyKey: "evt_1:replay:3" },
    );
    expect(db.billingEvent.update).toHaveBeenCalledWith({
      data: { replayCount: { increment: 1 }, status: "ENQUEUED", triggerRunId: "run_2" },
      where: { id: EVENT_ID },
    });
    expect(metricMock).toHaveBeenCalledWith("billing_replay_total", 1, {});
  });

  it("reads only the event fields the replay decision needs, by id", async () => {
    const db = createDb();

    await replayBillingEvent(asDb(db), { actorUserId: "admin_1", billingEventId: EVENT_ID });

    expect(db.billingEvent.findUnique.mock.calls[0]?.[0]).toStrictEqual({
      select: { externalEventId: true, payload: true, replayCount: true, status: true },
      where: { id: EVENT_ID },
    });
  });

  it("records the replay as a structured audit line", async () => {
    const db = createDb();
    const info = vi.spyOn(appLogger, "info");

    await replayBillingEvent(asDb(db), { actorUserId: "admin_1", billingEventId: EVENT_ID });

    expect(info).toHaveBeenCalledWith({
      actorUserId: "admin_1",
      billingEventId: EVENT_ID,
      msg: "billing.event_replayed",
      runId: "run_2",
      type: "billing.audit",
    });
    info.mockRestore();
  });

  it.each(["ENQUEUED", "RECEIVED"])("replays an event that is still %s", async (status) => {
    const db = createDb();
    db.billingEvent.findUnique.mockResolvedValue({
      externalEventId: "evt_1",
      payload: {},
      replayCount: 0,
      status,
    });

    const result = await replayBillingEvent(asDb(db), {
      actorUserId: "admin_1",
      billingEventId: EVENT_ID,
    });

    expect(result).toEqual({ runId: "run_2" });
  });

  it("refuses a processed event", async () => {
    const db = createDb();
    db.billingEvent.findUnique.mockResolvedValue({
      externalEventId: "evt_1",
      replayCount: 0,
      status: "PROCESSED",
    });

    await expect(
      replayBillingEvent(asDb(db), { actorUserId: "admin_1", billingEventId: EVENT_ID }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "BILLING_EVENT_ALREADY_PROCESSED",
    });
    expect(triggerMock).not.toHaveBeenCalled();
  });

  it("refuses an event that is currently processing", async () => {
    const db = createDb();
    db.billingEvent.findUnique.mockResolvedValue({
      externalEventId: "evt_1",
      replayCount: 0,
      status: "PROCESSING",
    });

    await expect(
      replayBillingEvent(asDb(db), { actorUserId: "admin_1", billingEventId: EVENT_ID }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "BILLING_EVENT_NOT_REPLAYABLE",
    });
  });

  it("returns not found for an unknown event", async () => {
    const db = createDb();
    db.billingEvent.findUnique.mockResolvedValue(null);

    await expect(
      replayBillingEvent(asDb(db), { actorUserId: "admin_1", billingEventId: EVENT_ID }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "BILLING_EVENT_NOT_FOUND",
    });
  });
});

describe("resolveBillingIssue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves an open issue with a sanitized note", async () => {
    const db = createDb();

    const result = await resolveBillingIssue(asDb(db), {
      actorUserId: "admin_1",
      issueId: ISSUE_ID,
      note: "fixed by hand",
    });

    expect(result).toEqual({ resolved: true });
    expect(db.billingIssue.update).toHaveBeenCalledWith({
      data: {
        details: { resolutionNote: "fixed by hand", type: "invoice.paid" },
        resolvedAt: expect.any(Date),
        status: "RESOLVED",
      },
      where: { id: ISSUE_ID },
    });
  });

  it("redacts a url from the note", async () => {
    const db = createDb();

    await resolveBillingIssue(asDb(db), {
      actorUserId: "admin_1",
      issueId: ISSUE_ID,
      note: "see https://example.com/secret",
    });

    const update = db.billingIssue.update.mock.calls[0]?.[0] as {
      data: { details: { resolutionNote: string } };
    };

    expect(update.data.details.resolutionNote).toBe("see [redacted]");
  });

  it("redacts plain-http links and email addresses from the note", async () => {
    const db = createDb();

    await resolveBillingIssue(asDb(db), {
      actorUserId: "admin_1",
      issueId: ISSUE_ID,
      note: "email admin@example.com or see http://example.com/a?b=1",
    });

    const update = db.billingIssue.update.mock.calls[0]?.[0] as {
      data: { details: { resolutionNote: string } };
    };

    expect(update.data.details.resolutionNote).toBe("email [redacted] or see [redacted]");
  });

  it("reads only the issue fields the resolution needs, by id", async () => {
    const db = createDb();

    await resolveBillingIssue(asDb(db), { actorUserId: "admin_1", issueId: ISSUE_ID });

    expect(db.billingIssue.findUnique.mock.calls[0]?.[0]).toStrictEqual({
      select: {
        details: true,
        externalObjectId: true,
        kind: true,
        status: true,
        workspaceId: true,
      },
      where: { id: ISSUE_ID },
    });
  });

  it("records the resolution as a structured audit line", async () => {
    const db = createDb();
    const info = vi.spyOn(appLogger, "info");

    await resolveBillingIssue(asDb(db), { actorUserId: "admin_1", issueId: ISSUE_ID });

    expect(info).toHaveBeenCalledWith({
      actorUserId: "admin_1",
      issueId: ISSUE_ID,
      msg: "billing.issue_resolved",
      type: "billing.audit",
    });
    info.mockRestore();
  });

  it("heals a reviewed subscription before marking the issue resolved", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: {},
      externalObjectId: "sub_1",
      kind: "SUBSCRIPTION_REVIEW",
      status: "OPEN",
      workspaceId: WORKSPACE_ID,
    });
    db.billingCustomer.findFirst.mockResolvedValue({
      externalCustomerId: "cus_1",
      id: "bc_1",
    });
    stripeMock.subscriptions.retrieve.mockResolvedValue(stripeSubscription());
    projectMock.mockResolvedValue({
      accessState: "ACTIVE",
      mirrorId: "bs_1",
      ownsAccess: true,
      reviewReason: null,
    });

    const result = await resolveBillingIssue(asDb(db), {
      actorUserId: "admin_1",
      issueId: ISSUE_ID,
    });

    expect(result).toEqual({ resolved: true });
    expect(db.billingSubscription.updateMany).toHaveBeenCalledWith({
      data: { needsReview: false, reviewReason: null },
      where: { externalSubscriptionId: "sub_1" },
    });
    expect(db.billingCustomer.findFirst).toHaveBeenCalledWith({
      select: { externalCustomerId: true, id: true },
      where: { provider: "stripe", workspaceId: WORKSPACE_ID },
    });
    expect(stripeMock.subscriptions.retrieve).toHaveBeenCalledWith("sub_1", {
      expand: ["latest_invoice"],
    });
    expect(projectMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        overrideRevivedTerminal: true,
        snapshot: expect.objectContaining({ externalSubscriptionId: "sub_1" }),
      }),
    );
    const [flagOrder] = db.billingSubscription.updateMany.mock.invocationCallOrder;
    const [resolveOrder] = db.billingIssue.update.mock.invocationCallOrder;

    expect(flagOrder).toBeLessThan(resolveOrder ?? 0);
  });

  it("leaves the issue open when Stripe cannot read the subscription", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: {},
      externalObjectId: "sub_1",
      kind: "SUBSCRIPTION_REVIEW",
      status: "OPEN",
      workspaceId: WORKSPACE_ID,
    });
    db.billingCustomer.findFirst.mockResolvedValue({
      externalCustomerId: "cus_1",
      id: "bc_1",
    });
    const stripeError = new Error("stripe down");
    const error = vi.spyOn(appLogger, "error");
    stripeMock.subscriptions.retrieve.mockRejectedValue(stripeError);

    await expect(
      resolveBillingIssue(asDb(db), { actorUserId: "admin_1", issueId: ISSUE_ID }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "BILLING_SUBSCRIPTION_UNREADABLE",
    });
    expect(error).toHaveBeenCalledWith({
      error: stripeError,
      msg: "billing.review_projection_failed",
    });
    error.mockRestore();
    expect(db.billingIssue.update).not.toHaveBeenCalled();
    expect(projectMock).not.toHaveBeenCalled();
  });

  it("does not warn when the healed subscription owns access", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: {},
      externalObjectId: "sub_1",
      kind: "SUBSCRIPTION_REVIEW",
      status: "OPEN",
      workspaceId: WORKSPACE_ID,
    });
    db.billingCustomer.findFirst.mockResolvedValue({
      externalCustomerId: "cus_1",
      id: "bc_1",
    });
    stripeMock.subscriptions.retrieve.mockResolvedValue(stripeSubscription());
    projectMock.mockResolvedValue({
      accessState: "ACTIVE",
      mirrorId: "bs_1",
      ownsAccess: true,
      reviewReason: null,
    });
    const warn = vi.spyOn(appLogger, "warn");

    await resolveBillingIssue(asDb(db), { actorUserId: "admin_1", issueId: ISSUE_ID });

    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("leaves the issue open when the projection fails", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: {},
      externalObjectId: "sub_1",
      kind: "SUBSCRIPTION_REVIEW",
      status: "OPEN",
      workspaceId: WORKSPACE_ID,
    });
    db.billingCustomer.findFirst.mockResolvedValue({
      externalCustomerId: "cus_1",
      id: "bc_1",
    });
    stripeMock.subscriptions.retrieve.mockResolvedValue(stripeSubscription());
    projectMock.mockRejectedValue(new Error("projection failed"));

    await expect(
      resolveBillingIssue(asDb(db), { actorUserId: "admin_1", issueId: ISSUE_ID }),
    ).rejects.toThrow("projection failed");
    expect(db.billingIssue.update).not.toHaveBeenCalled();
  });

  it("refuses to heal without a billing customer mapping", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: {},
      externalObjectId: "sub_1",
      kind: "SUBSCRIPTION_REVIEW",
      status: "OPEN",
      workspaceId: WORKSPACE_ID,
    });

    await expect(
      resolveBillingIssue(asDb(db), { actorUserId: "admin_1", issueId: ISSUE_ID }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "BILLING_CUSTOMER_MISSING",
    });
    expect(db.billingIssue.update).not.toHaveBeenCalled();
  });

  it("is idempotent for an already resolved issue", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({ details: {}, status: "RESOLVED" });

    const result = await resolveBillingIssue(asDb(db), {
      actorUserId: "admin_1",
      issueId: ISSUE_ID,
    });

    expect(result).toEqual({ resolved: false });
    expect(db.billingIssue.update).not.toHaveBeenCalled();
  });

  it("closes a review issue without an external subscription and leaves Stripe alone", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: {},
      externalObjectId: null,
      kind: "SUBSCRIPTION_REVIEW",
      status: "OPEN",
      workspaceId: null,
    });

    const result = await resolveBillingIssue(asDb(db), {
      actorUserId: "admin_1",
      issueId: ISSUE_ID,
    });

    expect(result).toEqual({ resolved: true });
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(db.billingSubscription.updateMany).not.toHaveBeenCalled();
    expect(db.billingIssue.update).toHaveBeenCalledWith({
      data: { details: {}, resolvedAt: expect.any(Date), status: "RESOLVED" },
      where: { id: ISSUE_ID },
    });
  });

  // breaks when: a half-identified review is closed as if it were healed, telling the operator
  // that access was restored while nothing was recomputed.
  it("refuses a review issue with a subscription but no workspace", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: {},
      externalObjectId: "sub_1",
      kind: "SUBSCRIPTION_REVIEW",
      status: "OPEN",
      workspaceId: null,
    });

    await expect(
      resolveBillingIssue(asDb(db), { actorUserId: "admin_1", issueId: ISSUE_ID }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "BILLING_SUBSCRIPTION_UNREADABLE",
    });
    expect(db.billingCustomer.findFirst).not.toHaveBeenCalled();
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(db.billingIssue.update).not.toHaveBeenCalled();
  });

  it("refuses a review issue with a workspace but no subscription", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: {},
      externalObjectId: null,
      kind: "SUBSCRIPTION_REVIEW",
      status: "OPEN",
      workspaceId: WORKSPACE_ID,
    });

    await expect(
      resolveBillingIssue(asDb(db), { actorUserId: "admin_1", issueId: ISSUE_ID }),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "BILLING_SUBSCRIPTION_UNREADABLE",
    });
    expect(db.billingCustomer.findFirst).not.toHaveBeenCalled();
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(db.billingIssue.update).not.toHaveBeenCalled();
  });

  it("does not project a non-review issue that carries subscription identifiers", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: {},
      externalObjectId: "sub_1",
      kind: "TAX_LOCATION",
      status: "OPEN",
      workspaceId: WORKSPACE_ID,
    });

    const result = await resolveBillingIssue(asDb(db), {
      actorUserId: "admin_1",
      issueId: ISSUE_ID,
    });

    expect(result).toEqual({ resolved: true });
    expect(db.billingCustomer.findFirst).not.toHaveBeenCalled();
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("returns not found for an unknown issue", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue(null);

    await expect(
      resolveBillingIssue(asDb(db), { actorUserId: "admin_1", issueId: ISSUE_ID }),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "BILLING_ISSUE_NOT_FOUND",
    });
    expect(db.billingIssue.update).not.toHaveBeenCalled();
  });

  it("warns when the healed subscription still does not own access", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: {},
      externalObjectId: "sub_1",
      kind: "SUBSCRIPTION_REVIEW",
      status: "OPEN",
      workspaceId: WORKSPACE_ID,
    });
    db.billingCustomer.findFirst.mockResolvedValue({
      externalCustomerId: "cus_1",
      id: "bc_1",
    });
    stripeMock.subscriptions.retrieve.mockResolvedValue(stripeSubscription());
    projectMock.mockResolvedValue({
      accessState: "CANCELED",
      mirrorId: "bs_1",
      ownsAccess: false,
      reviewReason: null,
    });
    const warn = vi.spyOn(appLogger, "warn");

    const result = await resolveBillingIssue(asDb(db), {
      actorUserId: "admin_1",
      issueId: ISSUE_ID,
    });

    expect(result).toEqual({ resolved: true });
    expect(warn).toHaveBeenCalledWith({
      externalObjectId: "sub_1",
      msg: "billing.review_projection_skipped_historical",
      type: "billing.audit",
      workspaceId: WORKSPACE_ID,
    });
    warn.mockRestore();
  });

  it("drops a non-object details payload when a note is added", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: ["stale"],
      kind: "EVENT_DEAD_LETTER",
      status: "OPEN",
    });

    await resolveBillingIssue(asDb(db), {
      actorUserId: "admin_1",
      issueId: ISSUE_ID,
      note: "operator follow-up",
    });

    const update = db.billingIssue.update.mock.calls[0]?.[0] as {
      data: { details: Record<string, unknown> };
    };

    expect(update.data.details).toEqual({ resolutionNote: "operator follow-up" });
  });

  it("drops a scalar details payload when a note is added", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: "stale",
      kind: "EVENT_DEAD_LETTER",
      status: "OPEN",
    });

    await resolveBillingIssue(asDb(db), {
      actorUserId: "admin_1",
      issueId: ISSUE_ID,
      note: "operator follow-up",
    });

    const update = db.billingIssue.update.mock.calls[0]?.[0] as {
      data: { details: Record<string, unknown> };
    };

    expect(update.data.details).toStrictEqual({ resolutionNote: "operator follow-up" });
  });

  it("leaves stored details alone when no note is supplied", async () => {
    const db = createDb();
    db.billingIssue.findUnique.mockResolvedValue({
      details: null,
      kind: "TAX_LOCATION",
      status: "OPEN",
    });

    await resolveBillingIssue(asDb(db), { actorUserId: "admin_1", issueId: ISSUE_ID });

    const update = db.billingIssue.update.mock.calls[0]?.[0] as {
      data: { details?: unknown; status: string };
    };

    expect(update.data.details).toBeUndefined();
    expect(update.data.status).toBe("RESOLVED");
  });
});

describe("listBillingIssues", () => {
  it("returns a cursor when there is another page", async () => {
    const db = createDb();
    const rows = Array.from({ length: 51 }, (_, index) => ({
      details: {},
      externalObjectId: null,
      firstSeenAt: new Date(),
      id: `issue_${index}`,
      kind: "TEST",
      lastSeenAt: new Date(),
      resolvedAt: null,
      severity: "CRITICAL",
      source: "test",
      status: "OPEN",
      workspaceId: null,
    }));
    db.billingIssue.findMany.mockResolvedValue(rows);

    const result = await listBillingIssues(asDb(db), { status: "OPEN" });

    expect(result.items).toHaveLength(50);
    expect(result.nextCursor).toBe("issue_49");
  });

  it("lists every issue when no filter is supplied", async () => {
    const db = createDb();

    const result = await listBillingIssues(asDb(db), {});

    expect(result).toEqual({ items: [], nextCursor: null });
    expect(db.billingIssue.findMany).toHaveBeenCalledWith({
      orderBy: [{ lastSeenAt: "desc" }, { id: "desc" }],
      take: 51,
      where: {},
    });
    // Strict: `toEqual` ignores undefined values, so only this pins that no filter key is added.
    expect(db.billingIssue.findMany.mock.calls[0]?.[0]).toStrictEqual({
      orderBy: [{ lastSeenAt: "desc" }, { id: "desc" }],
      take: 51,
      where: {},
    });
  });

  it("does not page past an exactly full final page", async () => {
    const db = createDb();
    const rows = Array.from({ length: 50 }, (_, index) => ({
      details: {},
      externalObjectId: null,
      firstSeenAt: new Date(),
      id: `issue_${index}`,
      kind: "TEST",
      lastSeenAt: new Date(),
      resolvedAt: null,
      severity: "CRITICAL",
      source: "test",
      status: "OPEN",
      workspaceId: null,
    }));
    db.billingIssue.findMany.mockResolvedValue(rows);

    const result = await listBillingIssues(asDb(db), {});

    expect(result.items).toHaveLength(50);
    expect(result.nextCursor).toBeNull();
  });

  it("scopes the page to the requested cursor, severity and status", async () => {
    const db = createDb();

    const result = await listBillingIssues(asDb(db), {
      cursor: "issue_49",
      severity: "CRITICAL",
      status: "OPEN",
    });

    expect(result).toEqual({ items: [], nextCursor: null });
    expect(db.billingIssue.findMany).toHaveBeenCalledWith({
      cursor: { id: "issue_49" },
      orderBy: [{ lastSeenAt: "desc" }, { id: "desc" }],
      skip: 1,
      take: 51,
      where: { severity: "CRITICAL", status: "OPEN" },
    });
  });
});

describe("admin exposure and log hygiene", () => {
  const ADMIN_PROCEDURES = ["listIssues", "replayEvent", "resolveIssue"];

  function callerWithSession(session: unknown) {
    return billingRouter.createCaller({
      db: {},
      prisma: {},
      redis: {},
      req: { headers: new Headers() } as never,
      requestInfo: { requestId: "req-test" },
      session,
    } as never);
  }

  function invoke(caller: ReturnType<typeof callerWithSession>, name: string) {
    const procedure = (caller as unknown as Record<string, (input: unknown) => Promise<unknown>>)[
      name
    ];

    if (procedure == null) {
      throw new Error(`No procedure named ${name}`);
    }

    return procedure({});
  }

  it("requires an authenticated caller for every exposed procedure", async () => {
    const names = Object.keys(billingRouter._def.procedures).sort();

    expect(names).toStrictEqual([
      "createCheckout",
      "createPortalSession",
      "getState",
      "listIssues",
      "replayEvent",
      "resolveIssue",
    ]);

    // A procedure moved to `publicProcedure` would reach its resolver with an anonymous ctx instead
    // of failing the auth middleware, so the code here is the contract, not the source text.
    for (const name of names) {
      await expect(invoke(callerWithSession(null), name)).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    }
  });

  it("keeps the admin procedures on adminProcedure, not merely on protectedProcedure", async () => {
    const caller = callerWithSession({
      session: { id: "session-1" },
      user: { banned: false, id: "user-1", role: "USER" },
    });

    for (const name of ADMIN_PROCEDURES) {
      await expect(invoke(caller, name)).rejects.toMatchObject({
        code: "FORBIDDEN",
        message: "Admin rights required",
      });
    }
  });

  it("never puts payloads or amounts into metric labels", () => {
    const source = readFileSync(join(import.meta.dirname, "../../core/billing/metrics.ts"), "utf8");

    // The only logged object is the metric envelope: no request data can slip into it.
    expect(source).toContain(
      'appLogger.info({ labels, metric, msg: "billing.metric", type: "billing.metric", value });',
    );
  });
});
