import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { purgeBillingEventPayloads } from "@/server/core/billing/purge";
import { STRIPE_API_VERSION } from "@/server/core/billing/stripe-version";

import { proPlan } from "./billing.catalog";
import { markEventDeadLetter, processStripeEvent, sweepStaleStripeEvents } from "./billing.events";
import { sweepStripeEventsTask } from "./tasks/sweep-stripe-events.task";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const OTHER_WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";

const stripeMock = vi.hoisted(() => ({
  charges: { retrieve: vi.fn() },
  checkout: { sessions: { retrieve: vi.fn() } },
  disputes: { retrieve: vi.fn() },
  invoicePayments: { retrieve: vi.fn() },
  invoices: { retrieve: vi.fn() },
  radar: { earlyFraudWarnings: { retrieve: vi.fn() } },
  refunds: { retrieve: vi.fn() },
  subscriptions: { retrieve: vi.fn() },
}));

const dbMock = vi.hoisted(() => ({
  $queryRawTyped: vi.fn(),
  $transaction: vi.fn(),
  billingCheckoutSession: { findFirst: vi.fn(), upsert: vi.fn() },
  billingCustomer: { findFirst: vi.fn() },
  billingEvent: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  billingIssue: {
    createMany: vi.fn().mockResolvedValue({ count: 1 }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  },
  billingLedgerEntry: { create: vi.fn(), createMany: vi.fn().mockResolvedValue({ count: 1 }) },
  billingSubscription: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    upsert: vi.fn(),
  },
  workspaceEntitlement: { findUnique: vi.fn(), upsert: vi.fn() },
  workspaceMember: { count: vi.fn() },
}));

const batchTriggerMock = vi.hoisted(() => vi.fn());
const logMock = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
const metricsMock = vi.hoisted(() => ({
  captureBillingAlert: vi.fn(),
  recordBillingMetric: vi.fn(),
}));

vi.mock("@/server/core/db", () => ({ prisma: dbMock }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: logMock }));
vi.mock("@/server/core/billing/metrics", () => metricsMock);
vi.mock("@trigger.dev/sdk", () => ({
  schedules: { task: (config: unknown) => config },
  tasks: { batchTrigger: batchTriggerMock },
}));
vi.mock("@/server/utils/task-config", () => ({ TASK_CONFIGS: { sweepStripeEvents: {} } }));
vi.mock("@/server/core/billing/stripe-client", () => ({ getStripeClient: () => stripeMock }));

function storedEvent(overrides: Record<string, unknown> = {}) {
  return {
    api_version: STRIPE_API_VERSION,
    data: { object: { id: "sub_1", object: "subscription", status: "active" } },
    id: "evt_1",
    type: "customer.subscription.updated",
    ...overrides,
  };
}

function eventRow(overrides: Record<string, unknown> = {}) {
  return { id: "be_1", payload: storedEvent(), status: "ENQUEUED", ...overrides };
}

function subscription(overrides: Record<string, unknown> = {}) {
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
          price: {
            currency: "usd",
            id: proPlan().priceId,
            recurring: { interval: "month" },
          },
          quantity: 2,
        },
      ],
    },
    latest_invoice: "in_1",
    status: "active",
    ...overrides,
  };
}

function callArg(mock: ReturnType<typeof vi.fn>, index = 0): Record<string, unknown> {
  const call = mock.mock.calls[index]?.[0] as Record<string, unknown> | undefined;

  expect(call).toBeDefined();

  return call as Record<string, unknown>;
}

function invoice(overrides: Record<string, unknown> = {}) {
  return {
    amount_paid: 1900,
    automatic_tax: { status: "not_collected" },
    currency: "usd",
    customer: "cus_1",
    id: "in_1",
    parent: { subscription_details: { subscription: "sub_1" }, type: "subscription_details" },
    status_transitions: { paid_at: 1_795_000_000 },
    total: 1900,
    total_taxes: null,
    ...overrides,
  };
}

describe("stripe event worker", () => {
  beforeEach(() => {
    dbMock.$queryRawTyped.mockReset().mockResolvedValue([]);
    dbMock.$transaction
      .mockReset()
      .mockImplementation(async (fn: (tx: unknown) => unknown) => fn(dbMock));
    dbMock.billingCheckoutSession.findFirst.mockReset().mockResolvedValue(null);
    dbMock.billingCheckoutSession.upsert.mockReset().mockResolvedValue({});
    dbMock.billingCustomer.findFirst
      .mockReset()
      .mockResolvedValue({ id: "bc_1", workspaceId: WORKSPACE_ID });
    dbMock.billingEvent.findMany.mockReset().mockResolvedValue([]);
    dbMock.billingEvent.findUnique.mockReset().mockResolvedValue(eventRow());
    dbMock.billingEvent.update.mockReset().mockResolvedValue({});
    dbMock.billingEvent.updateMany.mockReset().mockResolvedValue({ count: 0 });
    dbMock.billingIssue.createMany.mockReset().mockResolvedValue({ count: 1 });
    dbMock.billingIssue.updateMany.mockReset().mockResolvedValue({ count: 1 });
    dbMock.billingLedgerEntry.create.mockReset();
    dbMock.billingLedgerEntry.createMany.mockReset().mockResolvedValue({ count: 1 });
    dbMock.billingSubscription.findFirst.mockReset().mockResolvedValue(null);
    dbMock.billingSubscription.findUnique.mockReset().mockResolvedValue(null);
    dbMock.billingSubscription.updateMany.mockReset().mockResolvedValue({ count: 0 });
    dbMock.billingSubscription.upsert.mockReset().mockResolvedValue({ id: "bs_1" });
    dbMock.workspaceEntitlement.findUnique
      .mockReset()
      .mockResolvedValue({ accessState: "ACTIVE", sourceSubscriptionId: "bs_old" });
    dbMock.workspaceEntitlement.upsert.mockReset().mockResolvedValue({});
    dbMock.workspaceMember.count.mockReset().mockResolvedValue(0);
    logMock.error.mockReset();
    logMock.info.mockReset();
    logMock.warn.mockReset();
    batchTriggerMock.mockReset().mockResolvedValue({
      batchId: "batch_1",
      publicAccessToken: "token_1",
      runCount: 1,
    });
    metricsMock.captureBillingAlert.mockReset();
    metricsMock.recordBillingMetric.mockReset();
    stripeMock.charges.retrieve.mockReset().mockResolvedValue({
      customer: "cus_1",
      id: "ch_1",
      payment_intent: null,
    });
    stripeMock.invoices.retrieve.mockReset().mockResolvedValue(invoice());
    stripeMock.subscriptions.retrieve.mockReset().mockResolvedValue(subscription());
  });

  it("projects the canonical object, not the event snapshot", async () => {
    dbMock.billingSubscription.findUnique.mockResolvedValue({
      activatedAt: new Date("2026-09-01T00:00:00.000Z"),
      externalStatus: "active",
      graceEndsAt: null,
      workspaceId: WORKSPACE_ID,
    });
    stripeMock.subscriptions.retrieve.mockResolvedValue(subscription({ status: "past_due" }));

    const outcome = await processStripeEvent("be_1");

    const mirror = callArg(dbMock.billingSubscription.upsert);

    expect(outcome).toEqual({ status: "processed" });
    expect(dbMock.billingEvent.findUnique).toHaveBeenCalledWith({
      select: { id: true, payload: true, status: true },
      where: { id: "be_1" },
    });
    expect(dbMock.billingEvent.update).toHaveBeenNthCalledWith(1, {
      data: { attempts: { increment: 1 }, status: "PROCESSING" },
      where: { id: "be_1" },
    });
    expect(dbMock.billingEvent.update).toHaveBeenLastCalledWith({
      data: { lastError: null, processedAt: expect.any(Date), status: "PROCESSED" },
      where: { id: "be_1" },
    });
    expect(stripeMock.subscriptions.retrieve).toHaveBeenCalledWith("sub_1", {
      expand: ["latest_invoice"],
    });
    expect(mirror).toMatchObject({
      create: { externalStatus: "past_due" },
      update: { externalStatus: "past_due" },
    });
    expect(callArg(dbMock.workspaceEntitlement.upsert)).toMatchObject({
      update: { accessState: "SUSPENDED", planCode: "PRO", seatLimit: 2 },
    });
  });

  it("stores an unknown subscription status verbatim and moves the entitlement to REVIEW", async () => {
    stripeMock.subscriptions.retrieve.mockResolvedValue(
      subscription({ status: "some_future_status" }),
    );

    const outcome = await processStripeEvent("be_1");

    const mirror = callArg(dbMock.billingSubscription.upsert);

    expect(outcome).toEqual({ status: "processed" });
    expect(mirror).toMatchObject({
      create: { externalStatus: "some_future_status", needsReview: true },
    });
    expect(callArg(dbMock.workspaceEntitlement.upsert)).toMatchObject({
      update: { accessState: "REVIEW" },
    });
  });

  it("puts a known workspace into REVIEW when the Stripe customer is unowned", async () => {
    dbMock.billingCustomer.findFirst.mockResolvedValue(null);
    dbMock.billingSubscription.findUnique.mockResolvedValue({ workspaceId: WORKSPACE_ID });

    const outcome = await processStripeEvent("be_1");

    expect(outcome).toEqual({ status: "unowned" });
    expect(dbMock.billingSubscription.upsert).not.toHaveBeenCalled();
    expect(dbMock.billingSubscription.findUnique).toHaveBeenCalledWith({
      select: { workspaceId: true },
      where: { externalSubscriptionId: "sub_1" },
    });
    expect(dbMock.workspaceEntitlement.upsert).toHaveBeenCalledWith({
      create: {
        accessState: "REVIEW",
        planCode: "PRO",
        seatLimit: 0,
        workspaceId: WORKSPACE_ID,
      },
      update: { accessState: "REVIEW", revision: { increment: 1 } },
      where: { workspaceId: WORKSPACE_ID },
    });
    expect(callArg(dbMock.billingIssue.createMany)).toMatchObject({
      data: [
        {
          dedupeKey: "unowned:evt_1",
          details: { type: "customer.subscription.updated" },
          externalObjectId: "sub_1",
          kind: "UNOWNED_STRIPE_OBJECT",
          severity: "CRITICAL",
          source: "worker",
          workspaceId: WORKSPACE_ID,
        },
      ],
      skipDuplicates: true,
    });
    expect(metricsMock.captureBillingAlert).toHaveBeenCalledWith("UNOWNED_STRIPE_OBJECT", {
      externalObjectId: "sub_1",
    });
  });

  it("records an issue without touching any entitlement when the workspace is unknown", async () => {
    dbMock.billingCustomer.findFirst.mockResolvedValue(null);
    dbMock.billingSubscription.findUnique.mockResolvedValue(null);

    const outcome = await processStripeEvent("be_1");

    expect(outcome).toEqual({ status: "unowned" });
    expect(dbMock.workspaceEntitlement.upsert).not.toHaveBeenCalled();
    expect(dbMock.billingIssue.createMany).toHaveBeenCalledTimes(1);
    expect(callArg(dbMock.billingIssue.createMany)).toMatchObject({
      data: [{ kind: "UNOWNED_STRIPE_OBJECT", workspaceId: null }],
    });
  });

  it("refuses an event produced by another API version without calling Stripe", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({ payload: storedEvent({ api_version: "2024-01-01" }) }),
    );

    await expect(processStripeEvent("be_1")).rejects.toMatchObject({
      code: "UNKNOWN_API_VERSION",
      message: "Unsupported API version: 2024-01-01",
    });
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("accepts an event that carries no api_version", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({ payload: storedEvent({ api_version: null }) }),
    );

    await expect(processStripeEvent("be_1")).resolves.toEqual({ status: "processed" });
    expect(stripeMock.subscriptions.retrieve).toHaveBeenCalledTimes(1);
  });

  // breaks when: a structural guard in parseStoredEvent is dropped or reports the wrong reason.
  it.each([
    ["null", null, "Stored event payload is not an object"],
    ["a string", "evt_1", "Stored event payload is not an object"],
    ["an array", [], "Stored event payload is not an object"],
    ["no id or type", {}, "Stored event is missing id or type"],
    ["a numeric id", { data: {}, id: 42, type: "t" }, "Stored event is missing id or type"],
    ["a numeric type", { data: {}, id: "evt_1", type: 42 }, "Stored event is missing id or type"],
    ["no data", { id: "evt_1", type: "t" }, "Stored event is missing data"],
    ["a string data", { data: "x", id: "evt_1", type: "t" }, "Stored event is missing data"],
    ["null data", { data: null, id: "evt_1", type: "t" }, "Stored event is missing data"],
    ["no data.object", { data: {}, id: "evt_1", type: "t" }, "Stored event is missing data.object"],
    [
      "a string data.object",
      { data: { object: "x" }, id: "evt_1", type: "t" },
      "Stored event is missing data.object",
    ],
    [
      "null data.object",
      { data: { object: null }, id: "evt_1", type: "t" },
      "Stored event is missing data.object",
    ],
    [
      "no object id",
      { data: { object: {} }, id: "evt_1", type: "t" },
      "Stored event object has no id",
    ],
  ])("refuses %s as a stored payload", async (_label, payload, message) => {
    dbMock.billingEvent.findUnique.mockResolvedValue(eventRow({ payload }));

    await expect(processStripeEvent("be_1")).rejects.toMatchObject({
      code: "SCHEMA_MISMATCH",
      message,
    });
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(dbMock.billingEvent.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PROCESSED" }) }),
    );
  });

  it("refuses an event id that does not exist", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(null);

    await expect(processStripeEvent("be_missing")).rejects.toMatchObject({
      code: "EVENT_NOT_FOUND",
      message: "Billing event not found: be_missing",
    });
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("refuses a subscription that already belongs to another workspace", async () => {
    dbMock.billingSubscription.findUnique.mockResolvedValue({ workspaceId: OTHER_WORKSPACE_ID });

    await expect(processStripeEvent("be_1")).rejects.toMatchObject({
      code: "OWNER_MISMATCH",
      message: "Subscription sub_1 belongs to another workspace",
    });
    expect(dbMock.billingSubscription.findUnique).toHaveBeenCalledWith({
      select: { workspaceId: true },
      where: { externalSubscriptionId: "sub_1" },
    });
    expect(dbMock.billingSubscription.upsert).not.toHaveBeenCalled();
  });

  it("skips an event that is already processed", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(eventRow({ status: "PROCESSED" }));

    await expect(processStripeEvent("be_1")).resolves.toEqual({ status: "skipped" });
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("does not grant access from a completed checkout session", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({
        payload: storedEvent({
          data: { object: { id: "cs_1", object: "checkout.session" } },
          type: "checkout.session.completed",
        }),
      }),
    );
    // Stripe still reports "open" in some completed payloads; the event type is authoritative.
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({
      customer: "cus_1",
      id: "cs_1",
      status: "open",
    });

    const outcome = await processStripeEvent("be_1");

    expect(outcome).toEqual({ status: "processed" });
    expect(callArg(dbMock.billingCheckoutSession.upsert)).toMatchObject({
      create: {
        externalCustomerId: "cus_1",
        externalStatus: "complete",
        workspaceId: WORKSPACE_ID,
      },
      update: { externalStatus: "complete" },
    });
    expect(dbMock.workspaceEntitlement.upsert).not.toHaveBeenCalled();
  });

  // breaks when: the event type stops overriding the status Stripe still reports as open.
  it("expires a checkout session the event says expired", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({
        payload: storedEvent({
          data: { object: { id: "cs_1", object: "checkout.session" } },
          type: "checkout.session.expired",
        }),
      }),
    );
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({
      customer: "cus_1",
      id: "cs_1",
      status: "open",
    });

    await expect(processStripeEvent("be_1")).resolves.toEqual({ status: "processed" });

    expect(callArg(dbMock.billingCheckoutSession.upsert)).toMatchObject({
      create: { externalStatus: "expired" },
      update: { externalStatus: "expired" },
      where: { externalCheckoutSessionId: "cs_1" },
    });
  });

  it("keeps the Stripe session status for any other checkout event", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({
        payload: storedEvent({
          data: { object: { id: "cs_1", object: "checkout.session" } },
          type: "checkout.session.async_payment_succeeded",
        }),
      }),
    );
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({
      customer: "cus_1",
      id: "cs_1",
      status: "open",
    });

    await expect(processStripeEvent("be_1")).resolves.toEqual({ status: "processed" });

    expect(callArg(dbMock.billingCheckoutSession.upsert)).toMatchObject({
      create: { externalStatus: "open" },
      update: { externalStatus: "open" },
    });
  });

  it("stores an owned checkout session that has no customer as an empty string", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({
        payload: storedEvent({
          data: { object: { id: "cs_1", object: "checkout.session" } },
          type: "checkout.session.completed",
        }),
      }),
    );
    dbMock.billingCheckoutSession.findFirst.mockResolvedValue({ workspaceId: WORKSPACE_ID });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({
      customer: null,
      id: "cs_1",
      status: "complete",
    });

    await expect(processStripeEvent("be_1")).resolves.toEqual({ status: "processed" });

    expect(dbMock.billingCustomer.findFirst).not.toHaveBeenCalled();
    expect(callArg(dbMock.billingCheckoutSession.upsert)).toMatchObject({
      create: { externalCustomerId: "", workspaceId: WORKSPACE_ID },
    });
  });

  // breaks when: an unowned non-subscription object is looked up in the subscription mirror.
  it("does not look for a subscription mirror when a checkout session is unowned", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({
        payload: storedEvent({
          data: { object: { id: "cs_1", object: "checkout.session" } },
          type: "checkout.session.completed",
        }),
      }),
    );
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({
      customer: null,
      id: "cs_1",
      status: "open",
    });

    await expect(processStripeEvent("be_1")).resolves.toEqual({ status: "unowned" });

    expect(dbMock.billingSubscription.findUnique).not.toHaveBeenCalled();
    expect(dbMock.billingCheckoutSession.upsert).not.toHaveBeenCalled();
    expect(callArg(dbMock.billingIssue.createMany)).toMatchObject({
      data: [{ externalObjectId: "cs_1", kind: "UNOWNED_STRIPE_OBJECT", workspaceId: null }],
    });
  });

  it("accepts invoice_payment.paid without projecting anything", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({
        payload: storedEvent({
          data: { object: { id: "inpay_1", object: "invoice_payment" } },
          type: "invoice_payment.paid",
        }),
      }),
    );
    stripeMock.invoicePayments.retrieve.mockResolvedValue({
      id: "inpay_1",
      invoice: { customer: "cus_1", id: "in_1", parent: null },
    });

    const outcome = await processStripeEvent("be_1");

    expect(outcome).toEqual({ status: "processed" });
    expect(stripeMock.invoicePayments.retrieve).toHaveBeenCalledWith("inpay_1", {
      expand: ["invoice"],
    });
    expect(dbMock.billingSubscription.upsert).not.toHaveBeenCalled();
    // `invoice_payment` is not a ledger event: a write here would double-count the matching
    // `invoice.paid` entry, so the absence of a call is what the test pins.
    expect(dbMock.billingLedgerEntry.create).not.toHaveBeenCalled();
  });

  // breaks when: an invoice event stops retrieving its subscription before the transaction, or the
  // invoice dispatch stops calling applyInvoiceEvent.
  it("appends a paid invoice to the ledger and activates its subscription", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({
        payload: storedEvent({
          data: { object: { id: "in_1", object: "invoice" } },
          type: "invoice.paid",
        }),
      }),
    );

    await expect(processStripeEvent("be_1")).resolves.toEqual({ status: "processed" });

    expect(stripeMock.invoices.retrieve).toHaveBeenCalledWith("in_1");
    expect(stripeMock.subscriptions.retrieve).toHaveBeenCalledWith("sub_1", {
      expand: ["latest_invoice"],
    });
    expect(callArg(dbMock.billingLedgerEntry.createMany)).toMatchObject({
      data: [
        {
          amount: BigInt(1900),
          billingEventId: "be_1",
          currency: "usd",
          details: { type: "invoice.paid" },
          entryKey: "INVOICE_PAID:in_1:paid",
          externalObjectId: "in_1",
          kind: "INVOICE_PAID",
          occurredAt: new Date(1_795_000_000_000),
          relatedInvoiceId: "in_1",
          relatedSubscriptionId: "sub_1",
          workspaceId: WORKSPACE_ID,
        },
      ],
    });
  });

  // breaks when: the grace window starts from processing time instead of the event creation time.
  it("starts the grace window at the event creation time", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({
        payload: storedEvent({
          created: 1_790_000_000,
          data: { object: { id: "in_1", object: "invoice" } },
          type: "invoice.payment_failed",
        }),
      }),
    );

    await expect(processStripeEvent("be_1")).resolves.toEqual({ status: "processed" });

    expect(dbMock.billingSubscription.updateMany).toHaveBeenCalledWith({
      data: {
        graceEndsAt: new Date(1_790_000_000_000 + 604_800_000),
        pastDueStartedAt: new Date(1_790_000_000_000),
      },
      where: { externalSubscriptionId: "sub_1" },
    });
  });

  // breaks when: a missing event timestamp no longer falls back to the processing time.
  it("uses the processing time when a failed invoice has no creation timestamp", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({
        payload: storedEvent({
          data: { object: { id: "in_1", object: "invoice" } },
          type: "invoice.payment_failed",
        }),
      }),
    );

    await expect(processStripeEvent("be_1")).resolves.toEqual({ status: "processed" });

    const calls = dbMock.billingSubscription.updateMany.mock.calls as Array<
      [{ data?: { graceEndsAt?: Date; pastDueStartedAt?: Date } }]
    >;
    const data = calls.find(([arg]) => arg.data?.graceEndsAt != null)?.[0].data;

    expect(data?.pastDueStartedAt?.getTime()).not.toBeNaN();
    expect((data?.graceEndsAt?.getTime() ?? 0) - (data?.pastDueStartedAt?.getTime() ?? 0)).toBe(
      604_800_000,
    );
  });

  // breaks when: a risk object is not routed to the risk handler.
  it("records an early fraud warning from its charge and alerts", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(
      eventRow({
        payload: storedEvent({
          data: { object: { id: "efw_1", object: "radar.early_fraud_warning" } },
          type: "radar.early_fraud_warning.created",
        }),
      }),
    );
    stripeMock.radar.earlyFraudWarnings.retrieve.mockResolvedValue({
      charge: "ch_1",
      created: 1_790_000_000,
      id: "efw_1",
    });

    await expect(processStripeEvent("be_1")).resolves.toEqual({ status: "processed" });

    expect(callArg(dbMock.billingIssue.createMany)).toMatchObject({
      data: [
        {
          dedupeKey: "early_fraud_warning:efw_1",
          externalObjectId: "efw_1",
          kind: "EARLY_FRAUD_WARNING",
          severity: "CRITICAL",
          source: "risk",
          workspaceId: WORKSPACE_ID,
        },
      ],
    });
    expect(metricsMock.captureBillingAlert).toHaveBeenCalledWith("EARLY_FRAUD_WARNING", {
      warningId: "efw_1",
    });
  });

  it("marks a failed event as DEAD_LETTER with a critical issue", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue({
      externalEventId: "evt_1",
      type: "customer.subscription.updated",
    });

    await markEventDeadLetter("be_1", new Error("boom"));

    expect(dbMock.billingEvent.findUnique).toHaveBeenCalledWith({
      select: { externalEventId: true, type: true },
      where: { id: "be_1" },
    });
    expect(dbMock.billingEvent.update).toHaveBeenCalledWith({
      data: { lastError: "boom", status: "DEAD_LETTER" },
      where: { id: "be_1" },
    });
    expect(callArg(dbMock.billingIssue.createMany)).toMatchObject({
      data: [
        {
          dedupeKey: "dead_letter:evt_1",
          details: { type: "customer.subscription.updated" },
          externalObjectId: "evt_1",
          kind: "EVENT_DEAD_LETTER",
          severity: "CRITICAL",
          source: "worker",
        },
      ],
      skipDuplicates: true,
    });
    expect(metricsMock.recordBillingMetric).toHaveBeenCalledWith("billing_dlq_total", 1, {});
    expect(metricsMock.recordBillingMetric).toHaveBeenCalledWith(
      "billing_event_failures_total",
      1,
      {},
    );
    expect(metricsMock.captureBillingAlert).toHaveBeenCalledWith("DLQ", {
      billingEventId: "be_1",
    });
  });

  // breaks when: the message slice, the missing-row fallbacks or the non-Error branch are dropped.
  it("dead-letters an unknown event with fallback diagnostics and slices the message", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue(null);

    await markEventDeadLetter("be_1", new Error("x".repeat(600)));

    const update = dbMock.billingEvent.update.mock.calls[0]![0] as {
      data: { lastError: string };
    };

    expect(update.data.lastError).toHaveLength(500);
    expect(callArg(dbMock.billingIssue.createMany)).toMatchObject({
      data: [
        {
          dedupeKey: "dead_letter:be_1",
          details: { type: "unknown" },
          externalObjectId: null,
        },
      ],
    });
  });

  it("uses UNKNOWN_ERROR when the failure value is not an Error", async () => {
    dbMock.billingEvent.findUnique.mockResolvedValue({
      externalEventId: "evt_1",
      type: "invoice.paid",
    });

    await markEventDeadLetter("be_1", "boom");

    expect(dbMock.billingEvent.update).toHaveBeenCalledWith({
      data: { lastError: "UNKNOWN_ERROR", status: "DEAD_LETTER" },
      where: { id: "be_1" },
    });
  });

  it("requeues a stale event under a replay key", async () => {
    dbMock.billingEvent.findMany.mockResolvedValue([
      {
        externalEventId: "evt_1",
        id: "be_1",
        payload: { data: { object: { customer: "cus_1" } } },
        replayCount: 2,
        updatedAt: new Date("2026-10-30T11:00:00.000Z"),
      },
    ]);
    dbMock.$queryRawTyped.mockResolvedValue([{ id: "be_1" }]);

    const result = await sweepStaleStripeEvents(new Date("2026-10-30T12:00:00.000Z"));

    expect(result).toEqual({ requeued: 1 });
    expect(dbMock.billingEvent.findMany).toHaveBeenCalledWith({
      orderBy: { receivedAt: "asc" },
      select: {
        externalEventId: true,
        id: true,
        payload: true,
        replayCount: true,
        updatedAt: true,
      },
      take: 50,
      where: {
        OR: [
          {
            status: { in: ["RECEIVED", "PROCESSING"] },
            updatedAt: { lt: new Date("2026-10-30T11:45:00.000Z") },
          },
          { status: "ENQUEUED", updatedAt: { lt: new Date("2026-10-30T11:30:00.000Z") } },
        ],
      },
    });
    expect(logMock.warn).not.toHaveBeenCalled();
    expect(batchTriggerMock).toHaveBeenCalledTimes(1);
    expect(batchTriggerMock).toHaveBeenCalledWith("billing-process-stripe-event", [
      {
        options: { concurrencyKey: "customer:cus_1", idempotencyKey: "evt_1:replay:3" },
        payload: { billingEventId: "be_1" },
      },
    ]);
    expect(dbMock.$queryRawTyped).toHaveBeenCalledTimes(1);
    expect(dbMock.$queryRawTyped.mock.calls[0]?.[0]).toMatchObject({
      values: [
        {
          items: [
            {
              expected_updated_at: "2026-10-30T11:00:00.000Z",
              id: "be_1",
            },
          ],
        },
        "batch_1",
      ],
    });
  });

  it("sweeps a whole batch with one batch trigger and one statement", async () => {
    dbMock.billingEvent.findMany.mockResolvedValue([
      {
        externalEventId: "evt_1",
        id: "be_1",
        payload: { data: { object: { customer: "cus_1" } } },
        replayCount: 0,
        updatedAt: new Date("2026-10-30T11:00:00.000Z"),
      },
      {
        externalEventId: "evt_2",
        id: "be_2",
        payload: null,
        replayCount: 4,
        updatedAt: new Date("2026-10-30T11:01:00.000Z"),
      },
      {
        externalEventId: "evt_3",
        id: "be_3",
        payload: null,
        replayCount: 1,
        updatedAt: new Date("2026-10-30T11:02:00.000Z"),
      },
    ]);
    batchTriggerMock.mockResolvedValue({
      batchId: "batch_3",
      publicAccessToken: "token_3",
      runCount: 3,
    });
    dbMock.$queryRawTyped.mockResolvedValue([{ id: "be_1" }, { id: "be_2" }, { id: "be_3" }]);

    const result = await sweepStaleStripeEvents(new Date("2026-10-30T12:00:00.000Z"));

    expect(batchTriggerMock).toHaveBeenCalledTimes(1);
    expect(batchTriggerMock).toHaveBeenCalledWith("billing-process-stripe-event", [
      {
        options: { concurrencyKey: "customer:cus_1", idempotencyKey: "evt_1:replay:1" },
        payload: { billingEventId: "be_1" },
      },
      {
        options: { concurrencyKey: "owner:unknown", idempotencyKey: "evt_2:replay:5" },
        payload: { billingEventId: "be_2" },
      },
      {
        options: { concurrencyKey: "owner:unknown", idempotencyKey: "evt_3:replay:2" },
        payload: { billingEventId: "be_3" },
      },
    ]);
    expect(dbMock.$queryRawTyped).toHaveBeenCalledTimes(1);
    expect(dbMock.$queryRawTyped.mock.calls[0]?.[0]).toMatchObject({
      values: [
        {
          items: [
            { expected_updated_at: "2026-10-30T11:00:00.000Z", id: "be_1" },
            { expected_updated_at: "2026-10-30T11:01:00.000Z", id: "be_2" },
            { expected_updated_at: "2026-10-30T11:02:00.000Z", id: "be_3" },
          ],
        },
        "batch_3",
      ],
    });
    expect(result).toEqual({ requeued: 3 });
  });

  it("logs one error and requeues nothing when the batch trigger fails", async () => {
    dbMock.billingEvent.findMany.mockResolvedValue([
      {
        externalEventId: "evt_1",
        id: "be_1",
        payload: null,
        replayCount: 0,
        updatedAt: new Date("2026-10-30T11:00:00.000Z"),
      },
      {
        externalEventId: "evt_2",
        id: "be_2",
        payload: null,
        replayCount: 0,
        updatedAt: new Date("2026-10-30T11:00:00.000Z"),
      },
    ]);
    batchTriggerMock.mockRejectedValue(new Error("trigger down"));

    const result = await sweepStaleStripeEvents();

    expect(result).toEqual({ requeued: 0 });
    expect(batchTriggerMock).toHaveBeenCalledTimes(1);
    expect(dbMock.$queryRawTyped).not.toHaveBeenCalled();
    expect(logMock.error).toHaveBeenCalledTimes(1);
    expect(logMock.error).toHaveBeenCalledWith(
      expect.objectContaining({ events: 2, msg: "stripe_event_sweep_failed" }),
    );
  });

  it("warns when the guard skips a row a worker already picked up", async () => {
    dbMock.billingEvent.findMany.mockResolvedValue([
      {
        externalEventId: "evt_1",
        id: "be_1",
        payload: null,
        replayCount: 0,
        updatedAt: new Date("2026-10-30T11:00:00.000Z"),
      },
      {
        externalEventId: "evt_2",
        id: "be_2",
        payload: null,
        replayCount: 0,
        updatedAt: new Date("2026-10-30T11:00:00.000Z"),
      },
    ]);
    dbMock.$queryRawTyped.mockResolvedValue([{ id: "be_1" }]);

    const result = await sweepStaleStripeEvents();

    expect(result).toEqual({ requeued: 1 });
    expect(logMock.warn).toHaveBeenCalledWith({
      msg: "stripe_event_sweep_skipped",
      queued: 2,
      updated: 1,
    });
  });

  it("puts every stale event of a full sweep into the same batch", async () => {
    dbMock.billingEvent.findMany.mockResolvedValue(
      Array.from({ length: 50 }, (_, index) => ({
        externalEventId: `evt_${index}`,
        id: `be_${index}`,
        payload: null,
        replayCount: 0,
        updatedAt: new Date("2026-10-30T11:00:00.000Z"),
      })),
    );
    dbMock.$queryRawTyped.mockResolvedValue([{ id: "be_0" }]);

    const result = await sweepStaleStripeEvents();

    expect(batchTriggerMock).toHaveBeenCalledTimes(1);
    expect(batchTriggerMock.mock.calls[0]?.[1]).toHaveLength(50);
    expect(dbMock.$queryRawTyped).toHaveBeenCalledTimes(1);
    expect(dbMock.$queryRawTyped.mock.calls[0]?.[0]).toMatchObject({
      values: [
        {
          items: Array.from({ length: 50 }, (_, index) => ({ id: `be_${index}` })),
        },
        "batch_1",
      ],
    });
    expect(result.requeued).toBe(1);
  });

  it("never sweeps processed events", async () => {
    const result = await sweepStaleStripeEvents();

    expect(result).toEqual({ requeued: 0 });
    expect(dbMock.billingEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([expect.objectContaining({ status: "ENQUEUED" })]),
        }),
      }),
    );
    expect(batchTriggerMock).not.toHaveBeenCalled();
    expect(dbMock.$queryRawTyped).not.toHaveBeenCalled();
  });

  it("purges an old payload without deleting the event id", async () => {
    dbMock.billingEvent.updateMany.mockResolvedValue({ count: 3 });

    const purged = await purgeBillingEventPayloads(
      dbMock as never,
      new Date("2026-10-30T00:00:00.000Z"),
    );

    expect(purged).toBe(3);
    expect(dbMock.billingEvent.updateMany).toHaveBeenCalledWith({
      data: { payload: Prisma.DbNull },
      where: {
        payload: { not: Prisma.DbNull },
        receivedAt: { lt: expect.any(Date) },
      },
    });
    expect(dbMock.billingEvent).not.toHaveProperty("deleteMany");
  });

  // breaks when: the sweep cadence or its jitter window changes.
  it("schedules the sweeper every 15 minutes inside a 5 minute window", () => {
    // `Task` exposes the registered id and triggers only, not the declaration-time `cron` that the
    // mocked `schedules.task` hands back verbatim.
    const { cron } = sweepStripeEventsTask as unknown as {
      cron: { pattern: string; window: string };
    };

    expect(cron).toEqual({ pattern: "*/15 * * * *", window: "5m" });
  });

  it("requeues a stale ENQUEUED event whose run was lost", async () => {
    dbMock.billingEvent.findMany.mockResolvedValue([
      {
        externalEventId: "evt_lost",
        id: "be_lost",
        replayCount: 0,
        updatedAt: new Date("2026-10-30T11:00:00.000Z"),
      },
    ]);
    dbMock.$queryRawTyped.mockResolvedValue([{ id: "be_lost" }]);

    const result = await sweepStaleStripeEvents(new Date("2026-10-30T12:00:00.000Z"));

    expect(result).toEqual({ requeued: 1 });
    expect(batchTriggerMock).toHaveBeenCalledWith("billing-process-stripe-event", [
      {
        options: { concurrencyKey: "owner:unknown", idempotencyKey: "evt_lost:replay:1" },
        payload: { billingEventId: "be_lost" },
      },
    ]);
  });
});
