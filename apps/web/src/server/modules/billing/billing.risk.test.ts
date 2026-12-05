import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

import type { CanonicalStripeObject } from "./billing.resolver";
import { applyRiskEvent, isRiskObject, type RiskLinks, resolveRiskLinks } from "./billing.risk";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const OWNERSHIP = {
  billingCustomerId: "bc_1",
  customerId: "cus_1",
  workspaceId: WORKSPACE_ID,
};

const stripeMock = vi.hoisted(() => ({
  charges: { retrieve: vi.fn() },
  disputes: { retrieve: vi.fn() },
  invoicePayments: { list: vi.fn() },
  invoices: { retrieve: vi.fn() },
  radar: { earlyFraudWarnings: { retrieve: vi.fn() } },
  refunds: { retrieve: vi.fn() },
}));

vi.mock("@/server/core/billing/stripe-client", () => ({ getStripeClient: () => stripeMock }));

type LedgerRow = { amount: bigint; entryKey: string; kind: string; occurredAt: Date };

function asyncIterable<T>(items: Array<T>) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const item of items) {
        yield item;
      }
    },
  };
}

function createFakeTx() {
  const ledger = new Map<string, LedgerRow>();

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
      findFirst: vi.fn().mockResolvedValue(null),
    },
  };

  return { issues: tx.billingIssue.createMany, ledger, tx: tx as unknown as DbClient };
}

function refund(overrides: Record<string, unknown> = {}) {
  return {
    amount: 1900,
    charge: "ch_1",
    created: 1_790_000_000,
    currency: "usd",
    id: "re_1",
    payment_intent: "pi_1",
    status: "succeeded",
    ...overrides,
  };
}

function dispute(overrides: Record<string, unknown> = {}) {
  return {
    amount: 1900,
    charge: "ch_1",
    created: 1_790_000_000,
    currency: "usd",
    id: "dp_1",
    payment_intent: "pi_1",
    status: "needs_response",
    ...overrides,
  };
}

function charge(overrides: Record<string, unknown> = {}) {
  return {
    id: "ch_1",
    payment_intent: "pi_1",
    refunds: { data: [] },
    ...overrides,
  };
}

const NON_RISK_CANONICALS = [
  { kind: "checkout_session", session: {} },
  { invoice: {}, kind: "invoice" },
  { invoicePayment: {}, kind: "invoice_payment" },
  { kind: "subscription", subscription: {} },
] as unknown as CanonicalStripeObject[];

const RISK_KINDS = ["charge", "refund", "dispute", "early_fraud_warning"] as const;

function riskCanonical(kind: (typeof RISK_KINDS)[number]): CanonicalStripeObject {
  switch (kind) {
    case "charge": {
      return { charge: charge() as never, kind };
    }
    case "refund": {
      return { kind, refund: refund() as never };
    }
    case "dispute": {
      return { dispute: dispute() as never, kind };
    }
    case "early_fraud_warning": {
      return {
        kind,
        warning: { charge: "ch_1", created: 1_790_000_000, id: "efw_1" } as never,
      };
    }
  }
}

const LINKS: RiskLinks = {
  invoiceId: "in_1",
  paymentIntentId: "pi_1",
  subscriptionId: "sub_1",
};

describe("resolveRiskLinks", () => {
  beforeEach(() => {
    stripeMock.charges.retrieve.mockReset();
    stripeMock.invoicePayments.list.mockReset();
    stripeMock.invoices.retrieve.mockReset();
  });

  it("resolves a null PaymentIntent through the charge", async () => {
    stripeMock.charges.retrieve.mockResolvedValue({ payment_intent: "pi_1" });
    stripeMock.invoicePayments.list.mockReturnValue(
      asyncIterable([
        {
          invoice: {
            id: "in_1",
            parent: {
              subscription_details: { subscription: "sub_1" },
              type: "subscription_details",
            },
          },
        },
      ]),
    );

    const links = await resolveRiskLinks({
      kind: "refund",
      refund: refund({ payment_intent: null }) as never,
    });

    expect(stripeMock.charges.retrieve).toHaveBeenCalledWith("ch_1");
    expect(links).toEqual({
      invoiceId: "in_1",
      paymentIntentId: "pi_1",
      subscriptionId: "sub_1",
    });
  });

  it("skips non-subscription invoices and keeps paginating", async () => {
    stripeMock.invoicePayments.list.mockReturnValue(
      asyncIterable([
        {
          invoice: {
            id: "in_one_off",
            parent: { quote_details: null, subscription_details: null, type: "quote_details" },
          },
        },
        {
          invoice: {
            id: "in_sub",
            parent: {
              subscription_details: { subscription: "sub_9" },
              type: "subscription_details",
            },
          },
        },
      ]),
    );

    const links = await resolveRiskLinks({ kind: "refund", refund: refund() as never });

    expect(links).toEqual({
      invoiceId: "in_sub",
      paymentIntentId: "pi_1",
      subscriptionId: "sub_9",
    });
  });

  it("returns no links when there is no PaymentIntent at all", async () => {
    stripeMock.charges.retrieve.mockResolvedValue({ payment_intent: null });

    const links = await resolveRiskLinks({
      dispute: dispute({ payment_intent: null }) as never,
      kind: "dispute",
    });

    expect(links).toEqual({ invoiceId: null, paymentIntentId: null, subscriptionId: null });
    expect(stripeMock.invoicePayments.list).not.toHaveBeenCalled();
  });
});

describe("applyRiskEvent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("writes a negative entry for a successful refund", async () => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: { kind: "refund", refund: refund() as never },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    expect(fake.ledger.get("REFUND_SUCCEEDED:re_1:succeeded")?.amount).toBe(BigInt(-1900));
  });

  it("records a failed refund without removing or replacing anything", async () => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: { kind: "refund", refund: refund({ status: "failed" }) as never },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    expect(fake.ledger.get("REFUND_FAILED:re_1:failed")?.amount).toBe(BigInt(0));
    expect(fake.ledger.has("REFUND_SUCCEEDED:re_1:succeeded")).toBe(false);
  });

  it("does not duplicate a replayed refund", async () => {
    const fake = createFakeTx();
    const input = {
      billingEventId: "be_1",
      canonical: { kind: "refund", refund: refund() } as never,
      links: LINKS,
      ownership: OWNERSHIP,
    };

    await applyRiskEvent(fake.tx, input);
    await applyRiskEvent(fake.tx, input);

    expect(fake.ledger.size).toBe(1);
  });

  it("opens a dispute with a negative entry and a critical issue", async () => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: { dispute: dispute() as never, kind: "dispute" },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    expect(fake.ledger.get("DISPUTE_OPENED:dp_1:open")?.amount).toBe(BigInt(-1900));
    expect(fake.issues).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ kind: "DISPUTE_OPENED", severity: "CRITICAL" })],
      }),
    );
  });

  it("records won and lost disputes as separate entries without an issue", async () => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: { dispute: dispute({ status: "won" }) as never, kind: "dispute" },
      links: LINKS,
      ownership: OWNERSHIP,
    });
    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: { dispute: dispute({ status: "lost" }) as never, kind: "dispute" },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    // No open entry was ever written, so a `won` here must not invent a refund.
    expect(fake.ledger.get("DISPUTE_WON:dp_1:won")?.amount).toBe(BigInt(0));
    expect(fake.ledger.get("DISPUTE_LOST:dp_1:lost")?.amount).toBe(BigInt(0));
    expect(fake.issues).not.toHaveBeenCalled();
  });

  it("returns the held amount when a dispute is won and resolves the issue", async () => {
    const fake = createFakeTx();
    const findFirst = (
      fake.tx as unknown as {
        billingLedgerEntry: { findFirst: ReturnType<typeof vi.fn> };
      }
    ).billingLedgerEntry.findFirst;
    findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "ledger_1" });

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: { dispute: dispute({ status: "needs_response" }) as never, kind: "dispute" },
      links: LINKS,
      ownership: OWNERSHIP,
    });
    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: { dispute: dispute({ status: "won" }) as never, kind: "dispute" },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    const total = [...fake.ledger.values()].reduce((sum, row) => sum + row.amount, BigInt(0));

    expect(total).toBe(BigInt(0));
    expect(fake.issues).toHaveBeenCalled();
  });

  it("closes the dispute issue for statuses that are not won or lost", async () => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: { dispute: dispute({ status: "warning_closed" }) as never, kind: "dispute" },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    expect(fake.ledger.get("DISPUTE_WARNING_CLOSED:dp_1:warning_closed")?.amount).toBe(BigInt(0));
    expect(fake.issues).not.toHaveBeenCalled();
  });

  it("holds the disputed amount once across intermediate dispute statuses", async () => {
    const fake = createFakeTx();

    for (const status of ["needs_response", "under_review", "warning_under_review"]) {
      await applyRiskEvent(fake.tx, {
        billingEventId: "be_1",
        canonical: { dispute: dispute({ status }) as never, kind: "dispute" },
        links: LINKS,
        ownership: OWNERSHIP,
      });
    }

    expect(fake.ledger.size).toBe(1);
    const total = [...fake.ledger.values()].reduce((sum, row) => sum + row.amount, BigInt(0));

    expect(total).toBe(BigInt(-1900));
  });

  it("raises a critical issue for an early fraud warning without a ledger entry", async () => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: {
        kind: "early_fraud_warning",
        warning: { charge: "ch_1", created: 1_790_000_000, id: "efw_1" } as never,
      },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    expect(fake.ledger.size).toBe(0);
    expect(fake.issues).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ kind: "EARLY_FRAUD_WARNING", severity: "CRITICAL" })],
      }),
    );
  });

  it("never touches the subscription or the entitlement", async () => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: { kind: "refund", refund: refund() as never },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    expect(fake.tx).not.toHaveProperty("billingSubscription");
    expect(fake.tx).not.toHaveProperty("workspaceEntitlement");
  });
});

describe("resolveRiskLinks object maps", () => {
  beforeEach(() => {
    stripeMock.charges.retrieve.mockReset();
    stripeMock.invoicePayments.list.mockReset();
    stripeMock.invoices.retrieve.mockReset();
  });

  it("takes the PaymentIntent id straight from a charge", async () => {
    stripeMock.invoicePayments.list.mockReturnValue(asyncIterable([]));

    const links = await resolveRiskLinks({ charge: charge() as never, kind: "charge" });

    // breaks when: the charge case stops reading `charge.payment_intent`.
    expect(links.paymentIntentId).toBe("pi_1");
    expect(links.invoiceId).toBeNull();
    expect(links.subscriptionId).toBeNull();
    expect(stripeMock.charges.retrieve).not.toHaveBeenCalled();
  });

  it("reads an expanded payment_intent object on a charge", async () => {
    stripeMock.invoicePayments.list.mockReturnValue(asyncIterable([]));

    const links = await resolveRiskLinks({
      charge: charge({ payment_intent: { id: "pi_expanded" } }) as never,
      kind: "charge",
    });

    expect(links.paymentIntentId).toBe("pi_expanded");
  });

  it("retrieves the charge when a charge carries no PaymentIntent", async () => {
    stripeMock.charges.retrieve.mockResolvedValue({ payment_intent: { id: "pi_from_charge" } });
    stripeMock.invoicePayments.list.mockReturnValue(asyncIterable([]));

    const links = await resolveRiskLinks({
      charge: charge({ id: "ch_lookup", payment_intent: null }) as never,
      kind: "charge",
    });

    expect(stripeMock.charges.retrieve).toHaveBeenCalledWith("ch_lookup");
    expect(links.paymentIntentId).toBe("pi_from_charge");
  });

  it("returns no links when the retrieved charge has no PaymentIntent", async () => {
    stripeMock.charges.retrieve.mockResolvedValue({ payment_intent: null });

    const links = await resolveRiskLinks({
      charge: charge({ payment_intent: null }) as never,
      kind: "charge",
    });

    expect(links.invoiceId).toBeNull();
    expect(links.paymentIntentId).toBeNull();
    expect(links.subscriptionId).toBeNull();
    expect(stripeMock.invoicePayments.list).not.toHaveBeenCalled();
  });

  it("reads both ids off a refund when they are expanded", async () => {
    stripeMock.invoicePayments.list.mockReturnValue(asyncIterable([]));

    const links = await resolveRiskLinks({
      kind: "refund",
      refund: refund({ charge: { id: "ch_ref" }, payment_intent: { id: "pi_ref" } }) as never,
    });

    expect(links.paymentIntentId).toBe("pi_ref");
    expect(stripeMock.charges.retrieve).not.toHaveBeenCalled();
  });

  it("reads both ids off a dispute", async () => {
    stripeMock.invoicePayments.list.mockReturnValue(asyncIterable([]));

    const links = await resolveRiskLinks({
      dispute: dispute({ charge: "ch_disp", payment_intent: "pi_disp" }) as never,
      kind: "dispute",
    });

    expect(links.paymentIntentId).toBe("pi_disp");
    expect(stripeMock.charges.retrieve).not.toHaveBeenCalled();
  });

  it("falls back to an expanded refund charge id when the PaymentIntent is absent", async () => {
    stripeMock.charges.retrieve.mockResolvedValue({ payment_intent: "pi_ref_charge" });
    stripeMock.invoicePayments.list.mockReturnValue(asyncIterable([]));

    const links = await resolveRiskLinks({
      kind: "refund",
      refund: refund({ charge: { id: "ch_ref_obj" }, payment_intent: null }) as never,
    });

    // breaks when: the refund branch of `chargeIdOf` returns null or reads the wrong field.
    expect(stripeMock.charges.retrieve).toHaveBeenCalledWith("ch_ref_obj");
    expect(links.paymentIntentId).toBe("pi_ref_charge");
  });

  it("falls back to a dispute's string charge id when the PaymentIntent is absent", async () => {
    stripeMock.charges.retrieve.mockResolvedValue({ payment_intent: "pi_disp_charge" });
    stripeMock.invoicePayments.list.mockReturnValue(asyncIterable([]));

    const links = await resolveRiskLinks({
      dispute: dispute({ charge: "ch_disp_str", payment_intent: null }) as never,
      kind: "dispute",
    });

    expect(stripeMock.charges.retrieve).toHaveBeenCalledWith("ch_disp_str");
    expect(links.paymentIntentId).toBe("pi_disp_charge");
  });

  it("resolves an early fraud warning through its charge", async () => {
    stripeMock.charges.retrieve.mockResolvedValue({ payment_intent: "pi_efw" });
    stripeMock.invoicePayments.list.mockReturnValue(asyncIterable([]));

    const links = await resolveRiskLinks({
      kind: "early_fraud_warning",
      warning: { charge: { id: "ch_efw" }, created: 1_790_000_000, id: "efw_1" } as never,
    });

    expect(stripeMock.charges.retrieve).toHaveBeenCalledWith("ch_efw");
    expect(links.paymentIntentId).toBe("pi_efw");
  });

  it.each(NON_RISK_CANONICALS)("returns no links for a $kind object", async (canonical) => {
    const links = await resolveRiskLinks(canonical);

    // breaks when: another kind starts contributing a PaymentIntent or charge id.
    expect(links.invoiceId).toBeNull();
    expect(links.paymentIntentId).toBeNull();
    expect(links.subscriptionId).toBeNull();
    expect(stripeMock.charges.retrieve).not.toHaveBeenCalled();
    expect(stripeMock.invoicePayments.list).not.toHaveBeenCalled();
  });

  it("skips a deleted invoice and follows a string invoice id", async () => {
    stripeMock.invoicePayments.list.mockReturnValue(
      asyncIterable([{ invoice: "in_deleted" }, { invoice: "in_live" }]),
    );
    stripeMock.invoices.retrieve
      .mockResolvedValueOnce({
        deleted: true,
        id: "in_deleted",
        parent: {
          subscription_details: { subscription: "sub_deleted" },
          type: "subscription_details",
        },
      })
      .mockResolvedValueOnce({
        id: "in_live",
        parent: {
          subscription_details: { subscription: "sub_live" },
          type: "subscription_details",
        },
      });

    const links = await resolveRiskLinks({ kind: "refund", refund: refund() as never });

    expect(stripeMock.invoices.retrieve).toHaveBeenNthCalledWith(1, "in_deleted");
    expect(stripeMock.invoices.retrieve).toHaveBeenNthCalledWith(2, "in_live");
    expect(links.invoiceId).toBe("in_live");
    expect(links.subscriptionId).toBe("sub_live");
  });

  it("keeps the PaymentIntent but no invoice when nothing qualifies", async () => {
    stripeMock.invoicePayments.list.mockReturnValue(
      asyncIterable([
        { invoice: { id: "in_no_parent", parent: null } },
        {
          invoice: {
            id: "in_no_subscription",
            parent: { subscription_details: { subscription: null }, type: "subscription_details" },
          },
        },
      ]),
    );

    const links = await resolveRiskLinks({ kind: "refund", refund: refund() as never });

    // breaks when: the loop returns an invoice whose parent has no subscription.
    expect(links.invoiceId).toBeNull();
    expect(links.paymentIntentId).toBe("pi_1");
    expect(links.subscriptionId).toBeNull();
    expect(stripeMock.invoices.retrieve).not.toHaveBeenCalled();
  });
});

describe("applyRiskEvent object kinds", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("appends an entry for every refund carried by a charge", async () => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: {
        charge: charge({
          refunds: {
            data: [
              refund({ amount: 1000, id: "re_ok" }),
              refund({ amount: 500, id: "re_bad", status: "failed" }),
            ],
          },
        }) as never,
        kind: "charge",
      },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    // breaks when: the charge case stops iterating `charge.refunds.data`.
    expect(fake.ledger.size).toBe(2);
    expect(fake.ledger.get("REFUND_SUCCEEDED:re_ok:succeeded")?.amount).toBe(BigInt(-1000));
    expect(fake.ledger.get("REFUND_FAILED:re_bad:failed")?.amount).toBe(BigInt(0));
    // breaks when: the Stripe seconds timestamp is treated as milliseconds.
    expect(fake.ledger.get("REFUND_SUCCEEDED:re_ok:succeeded")?.occurredAt).toEqual(
      new Date(1_790_000_000 * 1000),
    );
  });

  it("writes nothing for a charge with an empty refunds list", async () => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: { charge: charge({ refunds: { data: [] } }) as never, kind: "charge" },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    expect(fake.ledger.size).toBe(0);
  });

  it("writes nothing when the charge refunds are not expanded", async () => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: { charge: charge({ refunds: undefined }) as never, kind: "charge" },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    expect(fake.ledger.size).toBe(0);
  });

  it.each(NON_RISK_CANONICALS)("leaves a $kind object untouched", async (canonical) => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical,
      links: LINKS,
      ownership: OWNERSHIP,
    });

    expect(fake.ledger.size).toBe(0);
    expect(fake.issues).not.toHaveBeenCalled();
  });

  it("classifies an early fraud warning with its dedupe key and external id", async () => {
    const fake = createFakeTx();

    await applyRiskEvent(fake.tx, {
      billingEventId: "be_1",
      canonical: {
        kind: "early_fraud_warning",
        warning: { charge: "ch_1", created: 1_790_000_000, id: "efw_2" } as never,
      },
      links: LINKS,
      ownership: OWNERSHIP,
    });

    expect(fake.ledger.size).toBe(0);
    expect(fake.issues).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            dedupeKey: "early_fraud_warning:efw_2",
            externalObjectId: "efw_2",
            source: "risk",
            workspaceId: WORKSPACE_ID,
          }),
        ],
      }),
    );
  });
});

describe("isRiskObject", () => {
  it.each(RISK_KINDS)("classifies %s as a risk object", (kind) => {
    expect(isRiskObject(riskCanonical(kind))).toBe(true);
  });

  it.each(NON_RISK_CANONICALS)("does not classify $kind as a risk object", (canonical) => {
    expect(isRiskObject(canonical)).toBe(false);
  });
});
