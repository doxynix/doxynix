import { describe, expect, it } from "vitest";

import { proPlan } from "./billing.catalog";
import { NonRetryableBillingError } from "./billing.errors";
import { fromStripeSubscription } from "./billing.snapshot";

const PERIOD_START = 1_790_000_000;
const PERIOD_END = 1_800_000_000;
const PAID_AT = 1_795_000_000;
const CANCEL_AT = 1_805_000_000;

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    cancel_at: null,
    cancel_at_period_end: false,
    customer: "cus_1",
    id: "sub_1",
    items: {
      data: [
        {
          current_period_end: PERIOD_END,
          current_period_start: PERIOD_START,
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

describe("fromStripeSubscription", () => {
  it("maps an expanded paid invoice and a scheduled cancellation", () => {
    const snapshot = fromStripeSubscription(
      subscription({
        cancel_at: CANCEL_AT,
        cancel_at_period_end: true,
        latest_invoice: {
          id: "in_paid",
          status: "paid",
          status_transitions: { paid_at: PAID_AT },
        },
      }) as never,
    );

    expect(snapshot).toEqual({
      cancelAt: new Date(CANCEL_AT * 1000),
      cancelAtPeriodEnd: true,
      currency: "usd",
      currentPeriodEnd: new Date(PERIOD_END * 1000),
      currentPeriodStart: new Date(PERIOD_START * 1000),
      customerId: "cus_1",
      externalSubscriptionId: "sub_1",
      externalSubscriptionItemId: "si_1",
      itemCount: 1,
      latestInvoiceId: "in_paid",
      latestInvoiceStatus: "paid",
      paidAt: new Date(PAID_AT * 1000),
      priceId: proPlan().priceId,
      priceKnown: true,
      quantity: 2,
      status: "active",
    });
  });

  // breaks when: an unpaid invoice whose transitions still carry a paid_at becomes proof of payment.
  it("does not take paid_at from an invoice that is not paid", () => {
    const snapshot = fromStripeSubscription(
      subscription({
        latest_invoice: {
          id: "in_open",
          status: "open",
          status_transitions: { paid_at: PAID_AT },
        },
      }) as never,
    );

    expect(snapshot.paidAt).toBeNull();
    expect(snapshot.latestInvoiceStatus).toBe("open");
  });

  // breaks when: every failure is swallowed as "unknown price", hiding a real defect behind a retry.
  it("rethrows a price failure that is not a catalog miss", () => {
    // `recurring` is read only inside `priceKnown`'s try; `currency` and `id` are read earlier.
    const price = {
      currency: "usd",
      id: proPlan().priceId,
      get recurring(): { interval: string } {
        throw new TypeError("recurring exploded");
      },
    };

    expect(() =>
      fromStripeSubscription(
        subscription({
          items: {
            data: [
              {
                current_period_end: PERIOD_END,
                current_period_start: PERIOD_START,
                id: "si_1",
                price,
                quantity: 2,
              },
            ],
          },
        }) as never,
      ),
    ).toThrow(TypeError);
  });

  it("keeps a bare invoice id from wiping the stored status", () => {
    const snapshot = fromStripeSubscription(
      subscription({
        customer: { id: "cus_expanded" },
        items: {
          data: [
            {
              current_period_end: PERIOD_END,
              current_period_start: PERIOD_START,
              id: "si_1",
              price: {
                currency: "usd",
                id: proPlan().priceId,
                recurring: { interval: "month" },
              },
              quantity: null,
            },
          ],
        },
        latest_invoice: "in_bare",
      }) as never,
    );

    expect(snapshot).toMatchObject({
      cancelAt: null,
      cancelAtPeriodEnd: false,
      customerId: "cus_expanded",
      latestInvoiceId: "in_bare",
      latestInvoiceStatus: null,
      paidAt: null,
      quantity: 1,
    });
  });

  it("treats an unpaid invoice as no proof of payment", () => {
    const snapshot = fromStripeSubscription(
      subscription({
        latest_invoice: {
          id: "in_open",
          status: "open",
          status_transitions: { paid_at: null },
        },
      }) as never,
    );

    expect(snapshot).toMatchObject({
      latestInvoiceId: "in_open",
      latestInvoiceStatus: "open",
      paidAt: null,
    });
  });

  it("returns no paidAt when a paid invoice lacks a payment timestamp", () => {
    const snapshot = fromStripeSubscription(
      subscription({
        latest_invoice: {
          id: "in_paid",
          status: "paid",
          status_transitions: { paid_at: null },
        },
      }) as never,
    );

    expect(snapshot).toMatchObject({ latestInvoiceStatus: "paid", paidAt: null });
  });

  it("maps a subscription with no latest invoice", () => {
    const snapshot = fromStripeSubscription(subscription({ latest_invoice: null }) as never);

    expect(snapshot).toMatchObject({
      latestInvoiceId: null,
      latestInvoiceStatus: null,
      paidAt: null,
    });
  });

  it("flags an unknown price without failing the projection", () => {
    const snapshot = fromStripeSubscription(
      subscription({
        items: {
          data: [
            {
              current_period_end: PERIOD_END,
              current_period_start: PERIOD_START,
              id: "si_1",
              price: { currency: "usd", id: "price_unknown", recurring: { interval: "month" } },
              quantity: 2,
            },
          ],
        },
      }) as never,
    );

    expect(snapshot).toMatchObject({ priceId: "price_unknown", priceKnown: false });
  });

  it("flags a known price sold on an unsupported interval as unknown", () => {
    const snapshot = fromStripeSubscription(
      subscription({
        items: {
          data: [
            {
              current_period_end: PERIOD_END,
              current_period_start: PERIOD_START,
              id: "si_1",
              price: { currency: "usd", id: proPlan().priceId, recurring: null },
              quantity: 2,
            },
          ],
        },
      }) as never,
    );

    expect(snapshot).toMatchObject({ priceKnown: false });
  });

  it("throws a non-retryable error when the subscription has no items", () => {
    let captured: unknown = null;

    try {
      fromStripeSubscription(subscription({ items: { data: [] } }) as never);
    } catch (error) {
      captured = error;
    }

    expect(captured).toBeInstanceOf(NonRetryableBillingError);
    expect(captured).toMatchObject({
      code: "SUBSCRIPTION_ITEM_MISSING",
      message: "Subscription sub_1 has no items",
    });
  });

  // A malformed price used to escape as a TypeError, which the event task retries forever.
  it("treats a malformed price as a catalog miss instead of a retryable failure", () => {
    const snapshot = fromStripeSubscription(
      subscription({
        items: {
          data: [
            {
              current_period_end: PERIOD_END,
              current_period_start: PERIOD_START,
              id: "si_1",
              price: {
                currency: undefined,
                id: proPlan().priceId,
                recurring: { interval: "month" },
              },
              quantity: 2,
            },
          ],
        },
      }) as never,
    );

    expect(snapshot.priceKnown).toBe(false);
  });
});
