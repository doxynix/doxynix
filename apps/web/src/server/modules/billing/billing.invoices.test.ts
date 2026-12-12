import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

import { proPlan } from "./billing.catalog";
import {
  applyInvoiceEvent,
  GRACE_PERIOD_MS,
  retrieveSubscriptionForInvoice,
} from "./billing.invoices";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const CUSTOMER_ID = "cus_1";
const SUBSCRIPTION_ID = "sub_1";
const NOW = new Date("2026-10-30T12:00:00.000Z");
const FAILED_AT = new Date("2026-10-28T09:00:00.000Z");

const stripeMock = vi.hoisted(() => ({ subscriptions: { retrieve: vi.fn() } }));

vi.mock("@/server/core/billing/stripe-client", () => ({ getStripeClient: () => stripeMock }));

type Mirror = {
  activatedAt: Date | null;
  graceEndsAt: Date | null;
  pastDueStartedAt: Date | null;
  externalStatus: string;
};

type LedgerRow = {
  amount: bigint;
  details?: unknown;
  entryKey: string;
  kind: string;
  occurredAt: Date;
};

type Select = Record<string, boolean>;

// Prisma rejects an empty (or all-false) selection before running the query.
function projectSelect(
  row: null | Record<string, unknown>,
  select: Select | undefined,
): null | Record<string, unknown> {
  if (select !== undefined) {
    const fields = Object.entries(select).filter(([, included]) => included);

    if (fields.length === 0) {
      throw new Error("The `select` statement must contain at least one truthy value");
    }

    if (row != null) {
      const projected: Record<string, unknown> = {};

      for (const [field] of fields) {
        projected[field] = row[field];
      }

      return projected;
    }
  }

  return row;
}

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    cancel_at: null,
    cancel_at_period_end: false,
    customer: CUSTOMER_ID,
    id: SUBSCRIPTION_ID,
    items: {
      data: [
        {
          current_period_end: 1_800_000_000,
          current_period_start: 1_790_000_000,
          id: "si_1",
          price: { currency: "usd", id: proPlan().priceId, recurring: { interval: "month" } },
          quantity: 2,
        },
      ],
    },
    latest_invoice: "in_1",
    status: "active",
    ...overrides,
  };
}

function invoice(overrides: Record<string, unknown> = {}) {
  return {
    amount_paid: 1900,
    currency: "usd",
    id: "in_1",
    parent: {
      subscription_details: { subscription: SUBSCRIPTION_ID },
      type: "subscription_details",
    },
    status_transitions: { paid_at: Math.floor(NOW.getTime() / 1000) },
    ...overrides,
  };
}

function createFakeTx(
  initial: Partial<Mirror> = {},
  options: { noMirror?: boolean; otherSubscription?: boolean } = {},
) {
  const mirror: Mirror = {
    activatedAt: null,
    externalStatus: "active",
    graceEndsAt: null,
    pastDueStartedAt: null,
    ...initial,
  };
  const other: Mirror = {
    activatedAt: null,
    externalStatus: "active",
    graceEndsAt: null,
    pastDueStartedAt: null,
  };
  const subscriptions = new Map<string, Mirror>();

  if (options.noMirror !== true) {
    subscriptions.set(SUBSCRIPTION_ID, mirror);
  }

  if (options.otherSubscription === true) {
    subscriptions.set("sub_other", other);
  }

  const ledger = new Map<string, LedgerRow>();
  const entitlementUpdates: Array<Record<string, unknown>> = [];
  const mirrorUpdates: Array<Record<string, unknown>> = [];
  const upsertUpdates: Array<Record<string, unknown>> = [];

  const tx = {
    billingIssue: {
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    billingLedgerEntry: {
      createMany: vi.fn(async ({ data }: { data: Array<LedgerRow> }) => {
        let count = 0;

        for (const row of data) {
          if (!ledger.has(row.entryKey)) {
            ledger.set(row.entryKey, row);
            count += 1;
          }
        }

        return { count };
      }),
    },
    billingSubscription: {
      findFirst: vi.fn(async () => null),
      findUnique: vi.fn(
        async (args: { select?: Select; where?: { externalSubscriptionId?: string } } = {}) => {
          if (args.where?.externalSubscriptionId == null) {
            throw new Error("findUnique requires a unique `externalSubscriptionId` selector");
          }

          if (options.noMirror === true) {
            return null;
          }

          const target = subscriptions.get(args.where.externalSubscriptionId) ?? mirror;

          return projectSelect(target, args.select);
        },
      ),
      updateMany: vi.fn(
        async ({
          data,
          where,
        }: {
          data: Record<string, unknown>;
          where?: {
            activatedAt?: null | Date;
            externalSubscriptionId?: Record<string, unknown> | string;
            isCurrent?: boolean;
          };
        }) => {
          const named =
            typeof where?.externalSubscriptionId === "string"
              ? subscriptions.get(where.externalSubscriptionId)
              : undefined;
          const targets =
            typeof where?.externalSubscriptionId === "string"
              ? named == null
                ? []
                : [named]
              : [...subscriptions.values()];

          for (const target of targets) {
            mirrorUpdates.push(data);

            if (where?.activatedAt === null && "activatedAt" in data) {
              target.activatedAt ??= data.activatedAt as Date;

              continue;
            }

            if ("graceEndsAt" in data) {
              target.graceEndsAt = data.graceEndsAt as Date | null;
              target.pastDueStartedAt = data.pastDueStartedAt as Date | null;
            }
          }

          return { count: targets.length };
        },
      ),
      upsert: vi.fn(
        async ({
          create,
          update,
        }: {
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => {
          upsertUpdates.push(update);
          mirror.externalStatus = create.externalStatus as string;

          return { id: "bs_1" };
        },
      ),
    },
    workspaceEntitlement: {
      findUnique: vi.fn(async () => ({
        accessState: "ACTIVE",
        sourceSubscriptionId: "bs_1",
      })),
      upsert: vi.fn(async ({ update }: { update: Record<string, unknown> }) => {
        entitlementUpdates.push(update);

        return {};
      }),
    },
    workspaceMember: { count: vi.fn().mockResolvedValue(1) },
  };

  return {
    entitlementUpdates,
    ledger,
    mirror,
    mirrorUpdates,
    other,
    tx: tx as unknown as DbClient,
    upsertUpdates,
  };
}

function paidInput(overrides: Record<string, unknown> = {}) {
  return {
    billingEventId: "be_1",
    eventCreatedAt: NOW,
    eventType: "invoice.paid",
    invoice: invoice() as never,
    now: NOW,
    ownership: { billingCustomerId: "bc_1", customerId: CUSTOMER_ID, workspaceId: WORKSPACE_ID },
    subscription: subscription() as never,
    ...overrides,
  };
}

describe("invoice.paid", () => {
  beforeEach(() => {
    stripeMock.subscriptions.retrieve.mockReset().mockResolvedValue(subscription());
  });

  it("activates the subscription exactly once", async () => {
    const fake = createFakeTx();
    const firstPaidAt = new Date("2026-10-01T10:00:00.000Z");
    const secondPaidAt = new Date("2026-10-25T10:00:00.000Z");

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        invoice: invoice({
          id: "in_first",
          status_transitions: { paid_at: Math.floor(firstPaidAt.getTime() / 1000) },
        }),
      }),
    );
    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        invoice: invoice({
          id: "in_second",
          status_transitions: { paid_at: Math.floor(secondPaidAt.getTime() / 1000) },
        }),
      }),
    );

    expect(fake.mirror.activatedAt).toEqual(firstPaidAt);
  });

  it("writes one ledger entry per invoice even when the event is replayed", async () => {
    const fake = createFakeTx();

    await applyInvoiceEvent(fake.tx, paidInput());
    await applyInvoiceEvent(fake.tx, paidInput());

    expect(fake.ledger.size).toBe(1);
    expect(fake.ledger.get("INVOICE_PAID:in_1:paid")?.amount).toBe(BigInt(1900));
    expect(fake.ledger.get("INVOICE_PAID:in_1:paid")?.details).toEqual({
      type: "invoice.paid",
    });
  });

  it("clears grace when the canonical subscription is active again", async () => {
    const fake = createFakeTx({ graceEndsAt: new Date("2026-11-01T00:00:00.000Z") });

    await applyInvoiceEvent(fake.tx, paidInput({ invoice: invoice({ id: "in_recovery" }) }));

    expect(fake.upsertUpdates.at(-1)).toMatchObject({
      graceEndsAt: null,
      needsAction: null,
      pastDueStartedAt: null,
    });
    expect(fake.entitlementUpdates.at(-1)).toMatchObject({ accessState: "ACTIVE" });
  });

  it("keeps the running grace window when the canonical subscription is still past_due", async () => {
    const graceEndsAt = new Date("2026-11-01T00:00:00.000Z");
    const fake = createFakeTx({ externalStatus: "past_due", graceEndsAt, pastDueStartedAt: NOW });

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        invoice: invoice({ id: "in_old" }),
        subscription: { ...subscription(), status: "past_due" },
      }),
    );

    expect(fake.mirrorUpdates.some((row) => "graceEndsAt" in row)).toBe(false);
    expect(fake.upsertUpdates.at(-1)).not.toMatchObject({ graceEndsAt: null });
    expect(fake.mirror.graceEndsAt).toEqual(graceEndsAt);
  });

  it("only writes the ledger when the invoice is not subscription-backed", async () => {
    const fake = createFakeTx();

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        invoice: invoice({ id: "in_one_off", parent: null }),
      }),
    );

    expect(fake.ledger.size).toBe(1);
    expect(fake.mirror.activatedAt).toBeNull();
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("activates the subscription without projecting a missing Stripe object", async () => {
    const fake = createFakeTx();

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        invoice: invoice({ id: "in_no_subscription_object" }),
        subscription: null,
      }),
    );

    expect(fake.ledger.get("INVOICE_PAID:in_no_subscription_object:paid")?.amount).toBe(
      BigInt(1900),
    );
    expect(fake.mirror.activatedAt).toEqual(NOW);
    expect(fake.entitlementUpdates).toHaveLength(0);
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("dates the ledger entry at the event time when Stripe reports no paid_at", async () => {
    const fake = createFakeTx();

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        invoice: invoice({ id: "in_no_paid_at", status_transitions: {} }),
      }),
    );

    expect(fake.ledger.get("INVOICE_PAID:in_no_paid_at:paid")?.occurredAt).toEqual(NOW);
    expect(fake.mirror.activatedAt).toEqual(NOW);
  });
});

describe("invoice.payment_failed", () => {
  beforeEach(() => {
    stripeMock.subscriptions.retrieve
      .mockReset()
      .mockResolvedValue(subscription({ status: "past_due" }));
  });

  it("opens the grace window on the first failure only", async () => {
    const fake = createFakeTx({ activatedAt: new Date("2026-09-01T00:00:00.000Z") });

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        eventCreatedAt: FAILED_AT,
        eventType: "invoice.payment_failed",
        now: FAILED_AT,
        subscription: subscription({ status: "past_due" }),
      }),
    );
    const graceAfterFirst = fake.mirror.graceEndsAt;

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        eventCreatedAt: new Date(FAILED_AT.getTime() + 24 * 60 * 60 * 1000),
        eventType: "invoice.payment_failed",
        now: new Date(FAILED_AT.getTime() + 24 * 60 * 60 * 1000),
        subscription: subscription({ status: "past_due" }),
      }),
    );

    expect(graceAfterFirst).toEqual(new Date(FAILED_AT.getTime() + GRACE_PERIOD_MS));
    expect(fake.mirror.graceEndsAt).toEqual(graceAfterFirst);
    expect(fake.mirror.pastDueStartedAt).toEqual(FAILED_AT);
  });

  it("denies access exactly at graceEndsAt", async () => {
    const fake = createFakeTx({ activatedAt: new Date("2026-09-01T00:00:00.000Z") });
    const graceEndsAt = new Date(FAILED_AT.getTime() + GRACE_PERIOD_MS);

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        eventCreatedAt: FAILED_AT,
        eventType: "invoice.payment_failed",
        now: graceEndsAt,
        subscription: subscription({ status: "past_due" }),
      }),
    );

    expect(fake.entitlementUpdates.at(-1)).toMatchObject({ accessState: "SUSPENDED" });
  });

  it("grants grace inside the window", async () => {
    const fake = createFakeTx({ activatedAt: new Date("2026-09-01T00:00:00.000Z") });
    const insideGrace = new Date(FAILED_AT.getTime() + 24 * 60 * 60 * 1000);

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        eventCreatedAt: FAILED_AT,
        eventType: "invoice.payment_failed",
        now: insideGrace,
        subscription: subscription({ status: "past_due" }),
      }),
    );

    expect(fake.entitlementUpdates.at(-1)).toMatchObject({ accessState: "GRACE" });
  });

  it("ignores a failed payment for a one-off invoice", async () => {
    const fake = createFakeTx({ activatedAt: new Date("2026-09-01T00:00:00.000Z") });

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        eventCreatedAt: FAILED_AT,
        eventType: "invoice.payment_failed",
        invoice: invoice({ parent: null }),
        now: FAILED_AT,
        subscription: null,
      }),
    );

    expect(fake.mirrorUpdates).toHaveLength(0);
    expect(fake.mirror.graceEndsAt).toBeNull();
    expect(fake.entitlementUpdates).toHaveLength(0);
  });

  it("opens grace from the mirror even when the Stripe object is missing", async () => {
    const fake = createFakeTx({ activatedAt: new Date("2026-09-01T00:00:00.000Z") });

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        eventCreatedAt: FAILED_AT,
        eventType: "invoice.payment_failed",
        now: FAILED_AT,
        subscription: null,
      }),
    );

    expect(fake.mirror.graceEndsAt).toEqual(new Date(FAILED_AT.getTime() + GRACE_PERIOD_MS));
    expect(fake.mirror.pastDueStartedAt).toEqual(FAILED_AT);
    expect(fake.entitlementUpdates).toHaveLength(0);
  });

  it("opens grace only on the subscription the invoice names", async () => {
    const fake = createFakeTx(
      { activatedAt: new Date("2026-09-01T00:00:00.000Z") },
      { otherSubscription: true },
    );

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        eventCreatedAt: FAILED_AT,
        eventType: "invoice.payment_failed",
        now: FAILED_AT,
        subscription: subscription({ status: "past_due" }),
      }),
    );

    expect(fake.mirror.graceEndsAt).toEqual(new Date(FAILED_AT.getTime() + GRACE_PERIOD_MS));
    expect(fake.other.graceEndsAt).toBeNull();
    expect(fake.other.pastDueStartedAt).toBeNull();
  });

  it("opens grace even when no mirror row exists yet", async () => {
    const fake = createFakeTx({}, { noMirror: true });

    await expect(
      applyInvoiceEvent(
        fake.tx,
        paidInput({
          eventCreatedAt: FAILED_AT,
          eventType: "invoice.payment_failed",
          now: FAILED_AT,
          subscription: null,
        }),
      ),
    ).resolves.toBeUndefined();
    expect(fake.entitlementUpdates).toHaveLength(0);
  });
});

describe("invoice.finalization_failed", () => {
  function taxInvoice(overrides: Record<string, unknown> = {}) {
    return invoice({
      automatic_tax: { status: "requires_location_inputs" },
      ...overrides,
    });
  }

  it("raises the tax issue for a one-off invoice without touching a subscription", async () => {
    const fake = createFakeTx();

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        eventType: "invoice.finalization_failed",
        invoice: taxInvoice({ id: "in_one_off_tax", parent: null }),
      }),
    );

    expect(fake.tx.billingSubscription.updateMany).not.toHaveBeenCalled();
    expect(fake.tx.billingIssue.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          details: { needsAction: "TAX_LOCATION" },
          externalObjectId: "in_one_off_tax",
          kind: "TAX_LOCATION",
        }),
      ],
      skipDuplicates: true,
    });
  });

  it("flags the subscription and issue for a subscription-backed tax location failure", async () => {
    const fake = createFakeTx();

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        eventType: "invoice.finalization_failed",
        invoice: taxInvoice({ id: "in_tax_sub" }),
      }),
    );

    expect(fake.tx.billingSubscription.updateMany).toHaveBeenCalledWith({
      data: { needsAction: "TAX_LOCATION" },
      where: { externalSubscriptionId: SUBSCRIPTION_ID },
    });
    expect(fake.tx.billingIssue.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          dedupeKey: "tax_location:in_tax_sub",
          details: { needsAction: "TAX_LOCATION" },
          externalObjectId: "in_tax_sub",
          kind: "TAX_LOCATION",
          severity: "CRITICAL",
          source: "tax",
        }),
      ],
      skipDuplicates: true,
    });
  });

  it("ignores a finalization failure that is not a tax location problem", async () => {
    const fake = createFakeTx();

    await applyInvoiceEvent(
      fake.tx,
      paidInput({
        eventType: "invoice.finalization_failed",
        invoice: taxInvoice({ automatic_tax: { status: "complete" }, id: "in_tax_ok" }),
      }),
    );

    expect(fake.tx.billingSubscription.updateMany).not.toHaveBeenCalled();
    expect(fake.tx.billingIssue.createMany).not.toHaveBeenCalled();
  });

  it("ignores an invoice event it does not handle", async () => {
    const fake = createFakeTx();

    await applyInvoiceEvent(fake.tx, paidInput({ eventType: "invoice.created" }));

    expect(fake.ledger.size).toBe(0);
    expect(fake.mirrorUpdates).toHaveLength(0);
    expect(fake.entitlementUpdates).toHaveLength(0);
  });
});

describe("retrieveSubscriptionForInvoice", () => {
  beforeEach(() => {
    stripeMock.subscriptions.retrieve.mockReset();
  });

  it("does not call Stripe for an invoice without a subscription", async () => {
    await expect(
      retrieveSubscriptionForInvoice(invoice({ parent: null }) as never),
    ).resolves.toBeNull();
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("treats a parent without subscription details as a one-off invoice", async () => {
    await expect(
      retrieveSubscriptionForInvoice(
        invoice({ parent: { type: "subscription_details" } }) as never,
      ),
    ).resolves.toBeNull();
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("retrieves the subscription id from an expanded parent with the latest invoice expanded", async () => {
    const canonical = subscription();
    stripeMock.subscriptions.retrieve.mockResolvedValue(canonical);

    const result = await retrieveSubscriptionForInvoice(
      invoice({
        parent: {
          subscription_details: { subscription: { id: SUBSCRIPTION_ID } },
          type: "subscription_details",
        },
      }) as never,
    );

    expect(result).toBe(canonical);
    expect(stripeMock.subscriptions.retrieve).toHaveBeenCalledWith(SUBSCRIPTION_ID, {
      expand: ["latest_invoice"],
    });
  });
});
