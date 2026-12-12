import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as EnvFlags from "@/shared/config/env.flags";

import type * as Metrics from "@/server/core/billing/metrics";
import { captureBillingAlert } from "@/server/core/billing/metrics";
import type { DbClient } from "@/server/core/db";

import { applyInvoiceEvent } from "./billing.invoices";
import { recordTaxCollection, requiredJurisdictions, runTaxPreflight } from "./billing.tax";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const NOW = new Date("2026-10-31T12:00:00.000Z");

const stripeMock = vi.hoisted(() => ({
  tax: { registrations: { list: vi.fn() }, settings: { retrieve: vi.fn() } },
}));

// The jurisdiction list is frozen when the env module loads, so it must be set before the import.
vi.hoisted(() => {
  process.env.STRIPE_TAX_REQUIRED_JURISDICTIONS = "us, ca";
});

vi.mock("@/server/core/billing/stripe-client", () => ({ getStripeClient: () => stripeMock }));
vi.mock("@/shared/config/env.flags", async (importOriginal) => {
  const actual = await importOriginal<typeof EnvFlags>();

  return { ...actual, IS_PROD: true };
});
vi.mock("@/server/core/billing/metrics", async (importOriginal) => {
  const actual = await importOriginal<typeof Metrics>();

  return { ...actual, captureBillingAlert: vi.fn() };
});

function asyncIterable<T>(items: Array<T>) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const item of items) {
        yield item;
      }
    },
  };
}

type IssueRow = {
  dedupeKey: string;
  details?: unknown;
  kind: string;
  severity: string;
  source: string;
};

function createIssueStore() {
  const issues = new Map<string, IssueRow>();
  const db = {
    billingIssue: {
      createMany: vi.fn(async ({ data }: { data: Array<IssueRow> }) => {
        let count = 0;

        for (const row of data) {
          if (!issues.has(row.dedupeKey)) {
            issues.set(row.dedupeKey, row);
            count += 1;
          }
        }

        return { count };
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };

  return { db: db as unknown as DbClient, issues };
}

function activeSettings() {
  return { head_office: { address: {} }, status: "active", status_details: {} };
}

describe("runTaxPreflight", () => {
  beforeEach(() => {
    stripeMock.tax.settings.retrieve.mockReset().mockResolvedValue(activeSettings());
    stripeMock.tax.registrations.list.mockReset().mockReturnValue(asyncIterable([]));
    vi.mocked(captureBillingAlert).mockClear();
  });

  it("requires every configured jurisdiction, in canonical form", () => {
    expect(requiredJurisdictions()).toEqual(["US", "CA"]);
  });

  it("blocks a paid launch when tax settings are inactive", async () => {
    stripeMock.tax.settings.retrieve.mockResolvedValue({
      head_office: null,
      status: "pending",
      status_details: { pending: { missing_fields: ["head_office"] } },
    });
    const fake = createIssueStore();

    const result = await runTaxPreflight(fake.db, []);

    expect(result.settingsActive).toBe(false);
    expect(fake.issues.get("tax_settings_inactive")).toMatchObject({
      details: { missingFields: ["head_office"], status: "pending" },
      kind: "TAX_SETTINGS_INACTIVE",
      severity: "CRITICAL",
      source: "tax",
    });
  });

  it("does not treat active settings without a head office as ready", async () => {
    stripeMock.tax.settings.retrieve.mockResolvedValue({
      head_office: null,
      status: "active",
      status_details: {},
    });
    const fake = createIssueStore();

    const result = await runTaxPreflight(fake.db, []);

    expect(result.settingsActive).toBe(false);
    expect(fake.issues.has("tax_settings_inactive")).toBe(true);
  });

  it("does not treat pending settings that have a head office as ready", async () => {
    stripeMock.tax.settings.retrieve.mockResolvedValue({
      head_office: { address: {} },
      status: "pending",
      status_details: {},
    });
    const fake = createIssueStore();

    const result = await runTaxPreflight(fake.db, []);

    expect(result.settingsActive).toBe(false);
    expect(fake.issues.has("tax_settings_inactive")).toBe(true);
  });

  it("reports an empty missing-fields list when Stripe names none", async () => {
    stripeMock.tax.settings.retrieve.mockResolvedValue({
      head_office: null,
      status: "pending",
      status_details: {},
    });
    const fake = createIssueStore();

    await runTaxPreflight(fake.db, []);

    expect(fake.issues.get("tax_settings_inactive")?.details).toEqual({
      missingFields: [],
      status: "pending",
    });
  });

  it("asks Stripe only for active tax registrations", async () => {
    const fake = createIssueStore();

    await runTaxPreflight(fake.db, []);

    expect(stripeMock.tax.registrations.list).toHaveBeenCalledWith({ status: "active" });
  });

  it("records a missing registration for every required jurisdiction", async () => {
    stripeMock.tax.registrations.list.mockReturnValue(asyncIterable([{ country: "US" }]));
    const fake = createIssueStore();

    const result = await runTaxPreflight(fake.db, ["US", "CA"]);

    expect(result.missingJurisdictions).toEqual(["CA"]);
    expect(captureBillingAlert).toHaveBeenCalledWith("TAX_REGISTRATION_MISSING", { country: "CA" });
    expect(fake.issues.get("tax_registration_missing:CA")).toMatchObject({
      details: { country: "CA" },
      kind: "TAX_REGISTRATION_MISSING",
      severity: "CRITICAL",
      source: "tax",
    });
    expect(fake.issues.has("tax_registration_missing:US")).toBe(false);
  });

  it("passes when settings are active and every jurisdiction is registered", async () => {
    stripeMock.tax.registrations.list.mockReturnValue(asyncIterable([{ country: "US" }]));
    const fake = createIssueStore();

    const result = await runTaxPreflight(fake.db, ["US"]);

    expect(result).toEqual({
      activeJurisdictions: ["US"],
      missingJurisdictions: [],
      settingsActive: true,
    });
    expect(fake.issues.size).toBe(0);
  });
});

describe("invoice.finalization_failed", () => {
  function createTx() {
    const issues = new Map<string, { kind: string }>();
    const tx = {
      billingIssue: {
        createMany: vi.fn(
          async ({ data }: { data: Array<{ dedupeKey: string; kind: string }> }) => {
            let count = 0;

            for (const row of data) {
              if (!issues.has(row.dedupeKey)) {
                issues.set(row.dedupeKey, row);
                count += 1;
              }
            }

            return { count };
          },
        ),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      billingSubscription: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };

    return { issues, tx: tx as unknown as DbClient };
  }

  function invoice(overrides: Record<string, unknown> = {}) {
    return {
      automatic_tax: { status: "requires_location_inputs" },
      id: "in_tax_1",
      parent: {
        subscription_details: { subscription: "sub_1" },
        type: "subscription_details",
      },
      ...overrides,
    };
  }

  function input(overrides: Record<string, unknown> = {}) {
    return {
      billingEventId: "be_1",
      eventCreatedAt: NOW,
      eventType: "invoice.finalization_failed",
      invoice: invoice() as never,
      now: NOW,
      ownership: { billingCustomerId: "bc_1", customerId: "cus_1", workspaceId: WORKSPACE_ID },
      subscription: null,
      ...overrides,
    };
  }

  it("marks TAX_LOCATION and raises a critical issue without touching access", async () => {
    const fake = createTx();

    await applyInvoiceEvent(fake.tx, input());

    expect(fake.tx.billingSubscription.updateMany).toHaveBeenCalledWith({
      data: { needsAction: "TAX_LOCATION" },
      where: { externalSubscriptionId: "sub_1" },
    });
    expect([...fake.issues.values()]).toEqual([expect.objectContaining({ kind: "TAX_LOCATION" })]);
    expect(fake.tx).not.toHaveProperty("workspaceEntitlement");
  });

  it("does not duplicate the issue when the event is replayed", async () => {
    const fake = createTx();

    await applyInvoiceEvent(fake.tx, input());
    await applyInvoiceEvent(fake.tx, input());

    expect(fake.issues.size).toBe(1);
  });

  it("ignores a finalization failure that is not about the tax location", async () => {
    const fake = createTx();

    await applyInvoiceEvent(
      fake.tx,
      input({ invoice: invoice({ automatic_tax: { status: "failed" } }) }),
    );

    expect(fake.issues.size).toBe(0);
    expect(fake.tx.billingSubscription.updateMany).not.toHaveBeenCalled();
  });
});

describe("recordTaxCollection", () => {
  it("records a zero-tax invoice as not collected", async () => {
    const fake = createIssueStore();

    await recordTaxCollection(fake.db, {
      invoice: {
        automatic_tax: { status: "complete" },
        id: "in_zero",
        total: 1900,
        total_taxes: [{ amount: 0 }],
      } as never,
      workspaceId: WORKSPACE_ID,
    });

    expect(fake.issues.get("tax_not_collected:in_zero")).toMatchObject({
      details: { total: 1900 },
      kind: "TAX_NOT_COLLECTED",
      severity: "CRITICAL",
      source: "tax",
    });
  });

  it("does not flag an invoice that actually collected tax", async () => {
    const fake = createIssueStore();

    await recordTaxCollection(fake.db, {
      invoice: {
        automatic_tax: { status: "complete" },
        id: "in_taxed",
        total: 1900,
        total_taxes: [{ amount: 150 }],
      } as never,
      workspaceId: WORKSPACE_ID,
    });

    expect(fake.issues.size).toBe(0);
  });

  it("does not flag an invoice with nothing due", async () => {
    const fake = createIssueStore();

    await recordTaxCollection(fake.db, {
      invoice: {
        automatic_tax: { status: "complete" },
        id: "in_free",
        total: 0,
        total_taxes: [],
      } as never,
      workspaceId: WORKSPACE_ID,
    });

    expect(fake.issues.size).toBe(0);
  });

  it("does not flag an invoice without tax lines", async () => {
    const fake = createIssueStore();

    await recordTaxCollection(fake.db, {
      invoice: {
        automatic_tax: { status: "complete" },
        id: "in_no_tax_lines",
        total: 1900,
        total_taxes: null,
      } as never,
      workspaceId: WORKSPACE_ID,
    });

    expect(fake.issues.size).toBe(0);
  });

  it("defers when the invoice still needs a tax location", async () => {
    const fake = createIssueStore();

    await recordTaxCollection(fake.db, {
      invoice: {
        automatic_tax: { status: "requires_location_inputs" },
        id: "in_needs_location",
        total: 1900,
        total_taxes: [{ amount: 0 }],
      } as never,
      workspaceId: WORKSPACE_ID,
    });

    expect(fake.issues.size).toBe(0);
  });

  // breaks when: the tax lines are subtracted instead of summed
  it("nets tax lines with credits before deciding nothing was collected", async () => {
    const fake = createIssueStore();

    await recordTaxCollection(fake.db, {
      invoice: {
        automatic_tax: { status: "complete" },
        id: "in_net_zero",
        total: 1900,
        total_taxes: [{ amount: 150 }, { amount: -150 }],
      } as never,
      workspaceId: WORKSPACE_ID,
    });

    expect(fake.issues.has("tax_not_collected:in_net_zero")).toBe(true);
  });

  it("raises a configuration issue when no jurisdictions are configured in production", async () => {
    const fake = createIssueStore();
    stripeMock.tax.settings.retrieve.mockResolvedValue(activeSettings());
    stripeMock.tax.registrations.list.mockReturnValue(asyncIterable([]));

    await runTaxPreflight(fake.db, []);

    expect(fake.issues.get("tax_jurisdictions_not_configured")).toMatchObject({
      kind: "TAX_JURISDICTIONS_NOT_CONFIGURED",
      severity: "CRITICAL",
      source: "tax",
    });
  });
});
