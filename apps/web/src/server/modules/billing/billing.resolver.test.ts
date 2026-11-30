import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

import { STRIPE_PROVIDER } from "./billing.constants";
import type { CanonicalStripeObject, StoredStripeEvent } from "./billing.resolver";
import { resolveCanonicalObject, resolveOwnership } from "./billing.resolver";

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

vi.mock("@/server/core/billing/stripe-client", () => ({ getStripeClient: () => stripeMock }));

function event(type: string, id = "obj_1"): StoredStripeEvent {
  return { data: { object: { id, object: "unknown" } }, id: "evt_1", type };
}

// Only the discriminant and the field under test matter here; the rest of a Stripe object is
// irrelevant to the resolver.
function canonical(kind: string, fields: Record<string, unknown>): CanonicalStripeObject {
  return { kind, ...fields } as unknown as CanonicalStripeObject;
}

function fakeDb() {
  const customerFindFirst = vi.fn();
  const sessionFindFirst = vi.fn();
  const db = {
    billingCheckoutSession: { findFirst: sessionFindFirst },
    billingCustomer: { findFirst: customerFindFirst },
  } as unknown as DbClient;

  return { customerFindFirst, db, sessionFindFirst };
}

describe("resolveCanonicalObject", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("re-reads the subscription with its latest invoice expanded", async () => {
    const retrieved = { id: "sub_1", object: "subscription" };
    stripeMock.subscriptions.retrieve.mockResolvedValue(retrieved);

    const result = await resolveCanonicalObject(event("customer.subscription.updated", "sub_1"));

    expect(stripeMock.subscriptions.retrieve).toHaveBeenCalledWith("sub_1", {
      expand: ["latest_invoice"],
    });
    expect(result).toStrictEqual({ kind: "subscription", subscription: retrieved });
  });

  it("re-reads an invoice event, never via the subscription endpoint", async () => {
    const retrieved = { id: "in_1", object: "invoice" };
    stripeMock.invoices.retrieve.mockResolvedValue(retrieved);

    const result = await resolveCanonicalObject(event("invoice.paid", "in_1"));

    expect(stripeMock.invoices.retrieve).toHaveBeenCalledWith("in_1");
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(result).toStrictEqual({ invoice: retrieved, kind: "invoice" });
  });

  it("re-reads an invoice payment with its invoice expanded", async () => {
    const retrieved = { id: "inpay_1", object: "invoice_payment" };
    stripeMock.invoicePayments.retrieve.mockResolvedValue(retrieved);

    const result = await resolveCanonicalObject(event("invoice_payment.paid", "inpay_1"));

    expect(stripeMock.invoicePayments.retrieve).toHaveBeenCalledWith("inpay_1", {
      expand: ["invoice"],
    });
    expect(stripeMock.invoices.retrieve).not.toHaveBeenCalled();
    expect(result).toStrictEqual({ invoicePayment: retrieved, kind: "invoice_payment" });
  });

  it("re-reads a checkout session", async () => {
    const retrieved = { id: "cs_1", object: "checkout.session" };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(retrieved);

    const result = await resolveCanonicalObject(event("checkout.session.completed", "cs_1"));

    expect(stripeMock.checkout.sessions.retrieve).toHaveBeenCalledWith("cs_1");
    expect(result).toStrictEqual({ kind: "checkout_session", session: retrieved });
  });

  it("re-reads the dispute created by a charge dispute event", async () => {
    const retrieved = { charge: "ch_1", id: "dp_1", object: "dispute" };
    stripeMock.disputes.retrieve.mockResolvedValue(retrieved);

    const result = await resolveCanonicalObject(event("charge.dispute.created", "dp_1"));

    expect(stripeMock.disputes.retrieve).toHaveBeenCalledWith("dp_1");
    expect(result).toStrictEqual({ dispute: retrieved, kind: "dispute" });
  });

  it("re-reads a refunded charge with its refunds expanded", async () => {
    const retrieved = { id: "ch_1", object: "charge", refunds: { data: [] } };
    stripeMock.charges.retrieve.mockResolvedValue(retrieved);

    const result = await resolveCanonicalObject(event("charge.refunded", "ch_1"));

    expect(stripeMock.charges.retrieve).toHaveBeenCalledWith("ch_1", { expand: ["refunds"] });
    expect(stripeMock.refunds.retrieve).not.toHaveBeenCalled();
    expect(result).toStrictEqual({ charge: retrieved, kind: "charge" });
  });

  it("re-reads a standalone refund", async () => {
    const retrieved = { id: "re_1", object: "refund" };
    stripeMock.refunds.retrieve.mockResolvedValue(retrieved);

    const result = await resolveCanonicalObject(event("refund.created", "re_1"));

    expect(stripeMock.refunds.retrieve).toHaveBeenCalledWith("re_1");
    expect(result).toStrictEqual({ kind: "refund", refund: retrieved });
  });

  it("re-reads an early fraud warning", async () => {
    const retrieved = { charge: "ch_1", id: "efw_1", object: "radar.early_fraud_warning" };
    stripeMock.radar.earlyFraudWarnings.retrieve.mockResolvedValue(retrieved);

    const result = await resolveCanonicalObject(
      event("radar.early_fraud_warning.created", "efw_1"),
    );

    expect(stripeMock.radar.earlyFraudWarnings.retrieve).toHaveBeenCalledWith("efw_1");
    expect(result).toStrictEqual({ kind: "early_fraud_warning", warning: retrieved });
  });

  it("refuses an event type it cannot project instead of retrying forever", async () => {
    const run = resolveCanonicalObject(event("payout.paid", "po_1"));

    await expect(run).rejects.toMatchObject({ code: "UNSUPPORTED_EVENT_TYPE" });
    await expect(run).rejects.toThrow("Unsupported event type: payout.paid");
    expect(stripeMock.invoices.retrieve).not.toHaveBeenCalled();
    expect(stripeMock.subscriptions.retrieve).not.toHaveBeenCalled();
  });
});

describe("resolveOwnership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps a subscription to the workspace that owns its customer", async () => {
    const { customerFindFirst, db } = fakeDb();
    customerFindFirst.mockResolvedValue({ id: "bc_1", workspaceId: WORKSPACE_ID });

    const ownership = await resolveOwnership(
      db,
      canonical("subscription", { subscription: { customer: "cus_1", id: "sub_1" } }),
    );

    expect(customerFindFirst).toHaveBeenCalledWith({
      select: { id: true, workspaceId: true },
      where: { externalCustomerId: "cus_1", provider: STRIPE_PROVIDER },
    });
    expect(ownership?.billingCustomerId).toBe("bc_1");
    expect(ownership?.customerId).toBe("cus_1");
    expect(ownership?.workspaceId).toBe(WORKSPACE_ID);
  });

  it("reads the customer id from an expanded customer object", async () => {
    const { customerFindFirst, db } = fakeDb();
    customerFindFirst.mockResolvedValue({ id: "bc_1", workspaceId: WORKSPACE_ID });

    const ownership = await resolveOwnership(
      db,
      canonical("subscription", {
        subscription: { customer: { id: "cus_expanded" }, id: "sub_1" },
      }),
    );

    expect(customerFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { externalCustomerId: "cus_expanded", provider: STRIPE_PROVIDER },
      }),
    );
    expect(ownership?.customerId).toBe("cus_expanded");
    expect(ownership?.billingCustomerId).toBe("bc_1");
  });

  it("returns no ownership when the object carries no customer at all", async () => {
    const { customerFindFirst, db, sessionFindFirst } = fakeDb();

    const ownership = await resolveOwnership(
      db,
      canonical("subscription", { subscription: { customer: null, id: "sub_1" } }),
    );

    expect(ownership).toBeNull();
    expect(customerFindFirst).not.toHaveBeenCalled();
    expect(sessionFindFirst).not.toHaveBeenCalled();
  });

  it("maps an invoice to the workspace that owns its customer", async () => {
    const { customerFindFirst, db } = fakeDb();
    customerFindFirst.mockResolvedValue({ id: "bc_2", workspaceId: OTHER_WORKSPACE_ID });

    const ownership = await resolveOwnership(
      db,
      canonical("invoice", { invoice: { customer: "cus_2", id: "in_1" } }),
    );

    expect(ownership?.billingCustomerId).toBe("bc_2");
    expect(ownership?.customerId).toBe("cus_2");
    expect(ownership?.workspaceId).toBe(OTHER_WORKSPACE_ID);
  });

  it("takes the customer from an expanded invoice on an invoice payment", async () => {
    const { customerFindFirst, db } = fakeDb();
    customerFindFirst.mockResolvedValue({ id: "bc_1", workspaceId: WORKSPACE_ID });

    const ownership = await resolveOwnership(
      db,
      canonical("invoice_payment", {
        invoicePayment: { id: "inpay_1", invoice: { customer: "cus_1", id: "in_1" } },
      }),
    );

    expect(customerFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { externalCustomerId: "cus_1", provider: STRIPE_PROVIDER },
      }),
    );
    expect(ownership?.billingCustomerId).toBe("bc_1");
  });

  it("returns no ownership for an invoice payment whose invoice was not expanded", async () => {
    const { customerFindFirst, db, sessionFindFirst } = fakeDb();

    const ownership = await resolveOwnership(
      db,
      canonical("invoice_payment", { invoicePayment: { id: "inpay_1", invoice: "in_1" } }),
    );

    expect(ownership).toBeNull();
    expect(customerFindFirst).not.toHaveBeenCalled();
    expect(sessionFindFirst).not.toHaveBeenCalled();
  });

  it("returns no ownership for an invoice payment whose invoice was deleted", async () => {
    const { customerFindFirst, db } = fakeDb();

    const ownership = await resolveOwnership(
      db,
      canonical("invoice_payment", {
        invoicePayment: { id: "inpay_1", invoice: { deleted: true, id: "in_1" } },
      }),
    );

    expect(ownership).toBeNull();
    expect(customerFindFirst).not.toHaveBeenCalled();
  });

  it("maps a charge to the workspace that owns its customer", async () => {
    const { customerFindFirst, db } = fakeDb();
    customerFindFirst.mockResolvedValue({ id: "bc_3", workspaceId: WORKSPACE_ID });

    const ownership = await resolveOwnership(
      db,
      canonical("charge", { charge: { customer: "cus_3", id: "ch_1" } }),
    );

    expect(customerFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { externalCustomerId: "cus_3", provider: STRIPE_PROVIDER },
      }),
    );
    expect(ownership?.billingCustomerId).toBe("bc_3");
    expect(ownership?.customerId).toBe("cus_3");
  });

  it("follows a refund to its charge and then to the customer", async () => {
    const { customerFindFirst, db } = fakeDb();
    customerFindFirst.mockResolvedValue({ id: "bc_4", workspaceId: WORKSPACE_ID });
    stripeMock.charges.retrieve.mockResolvedValue({ customer: "cus_4", id: "ch_1" });

    const ownership = await resolveOwnership(
      db,
      canonical("refund", { refund: { charge: "ch_1", id: "re_1" } }),
    );

    expect(stripeMock.charges.retrieve).toHaveBeenCalledWith("ch_1");
    expect(stripeMock.charges.retrieve).toHaveBeenCalledTimes(1);
    expect(ownership?.customerId).toBe("cus_4");
    expect(ownership?.billingCustomerId).toBe("bc_4");
  });

  it("follows an expanded charge on a refund by its id", async () => {
    const { customerFindFirst, db } = fakeDb();
    customerFindFirst.mockResolvedValue({ id: "bc_4", workspaceId: WORKSPACE_ID });
    stripeMock.charges.retrieve.mockResolvedValue({ customer: "cus_4", id: "ch_2" });

    const ownership = await resolveOwnership(
      db,
      canonical("refund", { refund: { charge: { id: "ch_2" }, id: "re_1" } }),
    );

    expect(stripeMock.charges.retrieve).toHaveBeenCalledWith("ch_2");
    expect(ownership?.customerId).toBe("cus_4");
  });

  it("returns no ownership for a refund without a charge", async () => {
    const { customerFindFirst, db } = fakeDb();

    const ownership = await resolveOwnership(
      db,
      canonical("refund", { refund: { charge: null, id: "re_1" } }),
    );

    expect(ownership).toBeNull();
    expect(stripeMock.charges.retrieve).not.toHaveBeenCalled();
    expect(customerFindFirst).not.toHaveBeenCalled();
  });

  it("follows a dispute to its charge and then to the customer", async () => {
    const { customerFindFirst, db } = fakeDb();
    customerFindFirst.mockResolvedValue({ id: "bc_5", workspaceId: WORKSPACE_ID });
    stripeMock.charges.retrieve.mockResolvedValue({ customer: "cus_5", id: "ch_5" });

    const ownership = await resolveOwnership(
      db,
      canonical("dispute", { dispute: { charge: "ch_5", id: "dp_1" } }),
    );

    expect(stripeMock.charges.retrieve).toHaveBeenCalledWith("ch_5");
    expect(ownership?.customerId).toBe("cus_5");
    expect(ownership?.workspaceId).toBe(WORKSPACE_ID);
  });

  it("returns no ownership for a dispute without a charge", async () => {
    const { customerFindFirst, db } = fakeDb();

    const ownership = await resolveOwnership(
      db,
      canonical("dispute", { dispute: { charge: null, id: "dp_1" } }),
    );

    expect(ownership).toBeNull();
    expect(stripeMock.charges.retrieve).not.toHaveBeenCalled();
    expect(customerFindFirst).not.toHaveBeenCalled();
  });

  it("follows an early fraud warning to its charge and then to the customer", async () => {
    const { customerFindFirst, db } = fakeDb();
    customerFindFirst.mockResolvedValue({ id: "bc_6", workspaceId: WORKSPACE_ID });
    stripeMock.charges.retrieve.mockResolvedValue({ customer: "cus_6", id: "ch_6" });

    const ownership = await resolveOwnership(
      db,
      canonical("early_fraud_warning", { warning: { charge: "ch_6", id: "efw_1" } }),
    );

    expect(stripeMock.charges.retrieve).toHaveBeenCalledWith("ch_6");
    expect(ownership?.customerId).toBe("cus_6");
    expect(ownership?.billingCustomerId).toBe("bc_6");
  });

  it("returns no ownership for an early fraud warning without a charge", async () => {
    const { customerFindFirst, db } = fakeDb();

    const ownership = await resolveOwnership(
      db,
      canonical("early_fraud_warning", { warning: { charge: null, id: "efw_1" } }),
    );

    expect(ownership).toBeNull();
    expect(stripeMock.charges.retrieve).not.toHaveBeenCalled();
    expect(customerFindFirst).not.toHaveBeenCalled();
  });

  it("prefers the customer mapping over the checkout session row", async () => {
    const { customerFindFirst, db, sessionFindFirst } = fakeDb();
    customerFindFirst.mockResolvedValue({ id: "bc_1", workspaceId: WORKSPACE_ID });

    const ownership = await resolveOwnership(
      db,
      canonical("checkout_session", { session: { customer: "cus_1", id: "cs_1" } }),
    );

    expect(ownership?.billingCustomerId).toBe("bc_1");
    expect(ownership?.workspaceId).toBe(WORKSPACE_ID);
    expect(sessionFindFirst).not.toHaveBeenCalled();
  });

  it("falls back to the checkout session row when the customer is not mapped yet", async () => {
    const { customerFindFirst, db, sessionFindFirst } = fakeDb();
    customerFindFirst.mockResolvedValue(null);
    sessionFindFirst.mockResolvedValue({ workspaceId: OTHER_WORKSPACE_ID });

    const ownership = await resolveOwnership(
      db,
      canonical("checkout_session", { session: { customer: "cus_1", id: "cs_1" } }),
    );

    expect(sessionFindFirst).toHaveBeenCalledWith({
      select: { workspaceId: true },
      where: { externalCheckoutSessionId: "cs_1" },
    });
    expect(ownership?.billingCustomerId).toBeNull();
    expect(ownership?.customerId).toBe("cus_1");
    expect(ownership?.workspaceId).toBe(OTHER_WORKSPACE_ID);
  });

  it("uses the session row alone when Stripe sent no customer", async () => {
    const { customerFindFirst, db, sessionFindFirst } = fakeDb();
    sessionFindFirst.mockResolvedValue({ workspaceId: WORKSPACE_ID });

    const ownership = await resolveOwnership(
      db,
      canonical("checkout_session", { session: { customer: null, id: "cs_1" } }),
    );

    expect(customerFindFirst).not.toHaveBeenCalled();
    expect(sessionFindFirst).toHaveBeenCalledWith({
      select: { workspaceId: true },
      where: { externalCheckoutSessionId: "cs_1" },
    });
    expect(ownership?.billingCustomerId).toBeNull();
    expect(ownership?.customerId).toBeNull();
    expect(ownership?.workspaceId).toBe(WORKSPACE_ID);
  });

  it("returns no ownership when neither the customer nor the session row exists", async () => {
    const { customerFindFirst, db, sessionFindFirst } = fakeDb();
    customerFindFirst.mockResolvedValue(null);
    sessionFindFirst.mockResolvedValue(null);

    const ownership = await resolveOwnership(
      db,
      canonical("checkout_session", { session: { customer: "cus_1", id: "cs_1" } }),
    );

    expect(ownership).toBeNull();
    expect(customerFindFirst).toHaveBeenCalledTimes(1);
    expect(sessionFindFirst).toHaveBeenCalledTimes(1);
  });

  it("returns no ownership for a canonical kind it does not know", async () => {
    const { customerFindFirst, db } = fakeDb();

    const ownership = await resolveOwnership(db, canonical("future_provider_object", {}));

    expect(ownership).toBeNull();
    expect(customerFindFirst).not.toHaveBeenCalled();
  });
});
