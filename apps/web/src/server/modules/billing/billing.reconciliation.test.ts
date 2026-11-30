import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { proPlan } from "./billing.catalog";
import { runStripeReconciliation } from "./billing.reconciliation";
import type * as BillingSubscriptions from "./billing.subscriptions";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const OTHER_WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";
const NOW = new Date("2026-10-30T04:17:00.000Z");

const dbMock = vi.hoisted(() => ({
  $transaction: vi.fn(),
  billingCustomer: { findFirst: vi.fn(), findMany: vi.fn() },
  billingEvent: { findFirst: vi.fn() },
  billingIssue: { createMany: vi.fn(), updateMany: vi.fn() },
  billingLedgerEntry: { createMany: vi.fn(), findMany: vi.fn() },
  billingReconciliationRun: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  billingSubscription: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    upsert: vi.fn(),
  },
  workspaceEntitlement: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    upsert: vi.fn(),
  },
  workspaceMember: { count: vi.fn(), groupBy: vi.fn() },
}));

const projectMock = vi.hoisted(() => vi.fn());
const seatSyncMock = vi.hoisted(() => vi.fn());

const stripeMock = vi.hoisted(() => ({
  invoices: { retrieve: vi.fn() },
  subscriptions: { list: vi.fn(), retrieve: vi.fn() },
  tax: { registrations: { list: vi.fn() }, settings: { retrieve: vi.fn() } },
}));

vi.mock("@/server/core/db", () => ({ prisma: dbMock }));
vi.mock("@/server/core/billing/seat-sync", () => ({ syncWorkspaceSeats: seatSyncMock }));
vi.mock("@/server/core/billing/stripe-client", () => ({ getStripeClient: () => stripeMock }));
vi.mock("./billing.subscriptions", () => ({ projectSubscription: projectMock }));

function missingResource() {
  return Object.assign(new Error("No such subscription"), { code: "resource_missing" });
}

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    clientVersion: Prisma.prismaVersion.client,
    code: "P2002",
  });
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
          price: { currency: "usd", id: proPlan().priceId, recurring: { interval: "month" } },
          quantity: 2,
        },
      ],
    },
    status: "active",
    ...overrides,
  };
}

function localSubscription(overrides: Record<string, unknown> = {}) {
  return {
    cancelAtPeriodEnd: false,
    currency: "usd",
    currentPeriodEnd: new Date(1_800_000_000 * 1000),
    currentPeriodStart: new Date(1_790_000_000 * 1000),
    externalPriceId: proPlan().priceId,
    externalStatus: "active",
    externalSubscriptionId: "sub_1",
    externalSubscriptionItemId: "si_1",
    id: "bs_1",
    isCurrent: true,
    quantity: 2,
    workspaceId: WORKSPACE_ID,
    ...overrides,
  };
}

function entitlement(overrides: Record<string, unknown> = {}) {
  return {
    aiTokensPerMonth: 20_000_000,
    analysesPerMonth: 500,
    autoResync: true,
    historyDays: 90,
    planCode: "PRO",
    privateReposAllowed: true,
    prReviews: true,
    reposLimit: null,
    sourceSubscriptionId: "bs_1",
    workspaceId: WORKSPACE_ID,
    ...overrides,
  };
}

function issueRows(): Array<Record<string, unknown>> {
  return dbMock.billingIssue.createMany.mock.calls.flatMap((call) => {
    const data = (call[0] as { data?: Array<Record<string, unknown>> }).data ?? [];

    return data;
  });
}

function issueKinds(): Array<string> {
  return issueRows().map((row) => row.kind as string);
}

const DRIFT_CASES: Array<[field: string, local: Record<string, unknown>]> = [
  ["price", { externalPriceId: "price_other" }],
  ["currency", { currency: "eur" }],
  ["quantity", { quantity: 3 }],
  ["item id", { externalSubscriptionItemId: "si_other" }],
  ["period start", { currentPeriodStart: new Date(1_790_000_001 * 1000) }],
  ["period end", { currentPeriodEnd: new Date(1_800_000_001 * 1000) }],
  ["cancel at period end", { cancelAtPeriodEnd: true }],
];

// Plan limits come from the billing policy, not from the catalog helper: a test that recomputed
// them would agree with a wrong catalog.
const PRO_LIMITS = {
  aiTokensPerMonth: 20_000_000,
  analysesPerMonth: 500,
  autoResync: true,
  historyDays: 90,
  privateReposAllowed: true,
  prReviews: true,
  reposLimit: null,
};

const HOBBY_LIMITS = {
  aiTokensPerMonth: 1_000_000,
  analysesPerMonth: 20,
  autoResync: false,
  historyDays: 7,
  privateReposAllowed: false,
  prReviews: false,
  reposLimit: null,
};

const TEAM_LIMITS = {
  aiTokensPerMonth: null,
  analysesPerMonth: null,
  autoResync: true,
  historyDays: null,
  privateReposAllowed: true,
  prReviews: true,
  reposLimit: null,
};

type LimitCase = {
  expected: number;
  label: string;
  limits: null | Record<string, unknown>;
  planCode: string;
};

const LIMIT_CASES: LimitCase[] = [
  {
    expected: 1,
    label: "aiTokensPerMonth",
    limits: { ...PRO_LIMITS, aiTokensPerMonth: 1 },
    planCode: "PRO",
  },
  {
    expected: 1,
    label: "analysesPerMonth",
    limits: { ...PRO_LIMITS, analysesPerMonth: 1 },
    planCode: "PRO",
  },
  {
    expected: 1,
    label: "autoResync",
    limits: { ...PRO_LIMITS, autoResync: false },
    planCode: "PRO",
  },
  {
    expected: 1,
    label: "historyDays",
    limits: { ...PRO_LIMITS, historyDays: 30 },
    planCode: "PRO",
  },
  {
    expected: 1,
    label: "privateReposAllowed",
    limits: { ...PRO_LIMITS, privateReposAllowed: false },
    planCode: "PRO",
  },
  { expected: 1, label: "prReviews", limits: { ...PRO_LIMITS, prReviews: false }, planCode: "PRO" },
  { expected: 1, label: "reposLimit", limits: { ...PRO_LIMITS, reposLimit: 3 }, planCode: "PRO" },
  { expected: 0, label: "PRO at the PRO limits", limits: PRO_LIMITS, planCode: "PRO" },
  { expected: 1, label: "PRO at the HOBBY limits", limits: HOBBY_LIMITS, planCode: "PRO" },
  { expected: 1, label: "PRO at the TEAM limits", limits: TEAM_LIMITS, planCode: "PRO" },
  {
    expected: 0,
    label: "HOBBY at the HOBBY limits",
    limits: HOBBY_LIMITS,
    planCode: "HOBBY",
  },
  { expected: 1, label: "HOBBY at the PRO limits", limits: PRO_LIMITS, planCode: "HOBBY" },
  { expected: 0, label: "TEAM at the TEAM limits", limits: TEAM_LIMITS, planCode: "TEAM" },
  { expected: 1, label: "TEAM at the PRO limits", limits: PRO_LIMITS, planCode: "TEAM" },
  { expected: 1, label: "a missing entitlement row", limits: null, planCode: "PRO" },
];

describe("runStripeReconciliation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbMock.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(dbMock));
    dbMock.billingCustomer.findFirst.mockResolvedValue({ id: "bc_1", workspaceId: WORKSPACE_ID });
    dbMock.billingCustomer.findMany.mockResolvedValue([
      { externalCustomerId: "cus_1", id: "bc_1", workspaceId: WORKSPACE_ID },
    ]);
    dbMock.billingEvent.findFirst.mockResolvedValue(null);
    dbMock.billingIssue.createMany.mockResolvedValue({ count: 1 });
    dbMock.billingIssue.updateMany.mockResolvedValue({ count: 1 });
    dbMock.billingLedgerEntry.createMany.mockResolvedValue({ count: 1 });
    dbMock.billingLedgerEntry.findMany.mockResolvedValue([]);
    dbMock.billingReconciliationRun.create.mockResolvedValue({ id: "run_1" });
    dbMock.billingReconciliationRun.findFirst.mockResolvedValue(null);
    dbMock.billingReconciliationRun.update.mockResolvedValue({});
    dbMock.billingSubscription.findFirst.mockResolvedValue(null);
    dbMock.billingSubscription.findMany.mockResolvedValue([]);
    dbMock.billingSubscription.findUnique.mockResolvedValue(null);
    dbMock.billingSubscription.updateMany.mockResolvedValue({ count: 1 });
    dbMock.billingSubscription.upsert.mockResolvedValue({ id: "bs_1" });
    dbMock.workspaceEntitlement.updateMany.mockResolvedValue({ count: 1 });
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([entitlement()]);
    dbMock.workspaceEntitlement.findUnique.mockResolvedValue(entitlement());
    dbMock.workspaceEntitlement.upsert.mockResolvedValue({});
    dbMock.workspaceMember.count.mockResolvedValue(2);
    dbMock.workspaceMember.groupBy.mockResolvedValue([
      { _count: { _all: 2 }, workspaceId: WORKSPACE_ID },
    ]);
    projectMock.mockReset().mockResolvedValue({
      accessState: "ACTIVE",
      mirrorId: "bs_1",
      ownsAccess: true,
      reviewReason: null,
    });
    seatSyncMock.mockReset().mockResolvedValue({ quantity: 2, synced: true });
    stripeMock.invoices.retrieve.mockReset();
    stripeMock.subscriptions.list.mockReset().mockResolvedValue({ data: [], has_more: false });
    stripeMock.subscriptions.retrieve.mockReset();
    stripeMock.tax.registrations.list
      .mockReset()
      .mockResolvedValue({ data: [{ id: "tax_registration_1" }] });
  });

  it("creates the historical mirror for a subscription missing locally", async () => {
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary).toEqual({
      checkedSubscriptions: 1,
      mismatchCount: 1,
      runId: "run_1",
      skipped: false,
    });
    expect(projectMock).toHaveBeenCalledTimes(1);
  });

  it("does not guess a tenant for a subscription without a customer mapping", async () => {
    dbMock.billingCustomer.findMany.mockResolvedValue([]);
    dbMock.billingCustomer.findFirst.mockResolvedValue(null);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).not.toHaveBeenCalled();
    expect(issueKinds()).toContain("UNOWNED_STRIPE_OBJECT");
  });

  it("repairs a mirror that drifted from Stripe", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ externalStatus: "past_due" }),
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ status: "active" })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledTimes(1);
  });

  it("repairs seats that drifted from the membership count", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription()]);
    dbMock.workspaceMember.groupBy.mockResolvedValue([
      { _count: { _all: 3 }, workspaceId: WORKSPACE_ID },
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(seatSyncMock).toHaveBeenCalledWith({
      requestId: expect.stringContaining("reconcile:sub_"),
      workspaceId: WORKSPACE_ID,
    });
  });

  it("repairs a stale mirror and the seat quantity in one run", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ externalStatus: "past_due" }),
    ]);
    dbMock.workspaceMember.groupBy.mockResolvedValue([
      { _count: { _all: 3 }, workspaceId: WORKSPACE_ID },
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ status: "active" })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledTimes(1);
    expect(seatSyncMock).toHaveBeenCalled();
  });

  it("recomputes a workspace stuck in review even when the mirror matches", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ needsReview: true }),
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(projectMock).toHaveBeenCalledTimes(1);
    expect(summary.mismatchCount).toBe(1);
  });

  it("repairs stale plan limits even when the mirror matches", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription()]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({
        aiTokensPerMonth: 1_000_000,
        analysesPerMonth: 20,
        autoResync: false,
        historyDays: 7,
        privateReposAllowed: false,
        prReviews: false,
      }),
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledTimes(1);
  });

  it("refreshes a historical mirror and keeps the live entitlement untouched", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ externalStatus: "active", isCurrent: null }),
    ]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({ sourceSubscriptionId: "bs_current_other" }),
    ]);
    projectMock.mockResolvedValue({
      accessState: "ACTIVE",
      mirrorId: "bs_historical",
      ownsAccess: false,
      reviewReason: null,
    });
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ status: "canceled" })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledTimes(1);
    expect(dbMock.workspaceEntitlement.upsert).not.toHaveBeenCalled();
    expect(seatSyncMock).not.toHaveBeenCalled();
  });

  it("mirrors a live subscription when the current slot is occupied", async () => {
    dbMock.billingSubscription.findFirst.mockResolvedValue({
      externalStatus: "active",
      externalSubscriptionId: "sub_current",
    });
    projectMock.mockResolvedValue({
      accessState: "ACTIVE",
      mirrorId: "bs_duplicate",
      ownsAccess: false,
      reviewReason: null,
    });
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ id: "sub_duplicate" })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ allowCurrentTakeover: false }),
    );
  });

  it("does not evict a current subscription whose mirror lies about cancellation", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ externalSubscriptionId: "sub_duplicate", isCurrent: null }),
    ]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({ sourceSubscriptionId: "bs_current" }),
    ]);
    dbMock.billingSubscription.findFirst.mockResolvedValue({
      externalStatus: "canceled",
      externalSubscriptionId: "sub_current",
    });
    stripeMock.subscriptions.retrieve.mockResolvedValue({ status: "active" });
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ id: "sub_duplicate" })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(stripeMock.subscriptions.retrieve).toHaveBeenCalledWith("sub_current");
    expect(summary.mismatchCount).toBe(0);
    expect(projectMock).not.toHaveBeenCalled();
  });

  it("lets a live subscription take the slot once Stripe confirms the current is terminal", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ externalSubscriptionId: "sub_new", isCurrent: null, quantity: 2 }),
    ]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({ sourceSubscriptionId: "bs_canceled" }),
    ]);
    dbMock.billingSubscription.findFirst.mockResolvedValue({
      externalStatus: "canceled",
      externalSubscriptionId: "sub_canceled",
    });
    stripeMock.subscriptions.retrieve.mockResolvedValue({ status: "canceled" });
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ id: "sub_new" })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(stripeMock.subscriptions.retrieve).toHaveBeenCalledWith("sub_canceled");
    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ allowCurrentTakeover: true }),
    );
  });

  it("gives a live subscription the slot once the previous holder is gone", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ externalSubscriptionId: "sub_new", isCurrent: null, quantity: 2 }),
    ]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({ sourceSubscriptionId: "bs_canceled" }),
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ id: "sub_new" })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ allowCurrentTakeover: false }),
    );
  });

  it("does not count a matching mirror as a mismatch", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription()]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(0);
    expect(projectMock).not.toHaveBeenCalled();
  });

  it("prefetches the page lookups once instead of per subscription", async () => {
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription(), subscription({ customer: "cus_2", id: "sub_2" })],
      has_more: false,
    });
    dbMock.billingCustomer.findMany.mockResolvedValue([
      { externalCustomerId: "cus_1", id: "bc_1", workspaceId: WORKSPACE_ID },
      { externalCustomerId: "cus_2", id: "bc_2", workspaceId: WORKSPACE_ID },
    ]);
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription(),
      localSubscription({ externalSubscriptionId: "sub_2", id: "bs_2" }),
    ]);

    const summary = await runStripeReconciliation(NOW);

    expect(dbMock.billingCustomer.findMany).toHaveBeenCalledTimes(1);
    expect(dbMock.billingCustomer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { externalCustomerId: { in: ["cus_1", "cus_2"] }, provider: "stripe" },
      }),
    );
    expect(dbMock.billingSubscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { externalSubscriptionId: { in: ["sub_1", "sub_2"] } },
      }),
    );
    expect(dbMock.workspaceEntitlement.findMany).toHaveBeenCalledTimes(1);
    expect(dbMock.workspaceMember.groupBy).toHaveBeenCalledTimes(1);
    expect(dbMock.billingCustomer.findFirst).not.toHaveBeenCalled();
    expect(dbMock.billingSubscription.findUnique).not.toHaveBeenCalled();
    expect(dbMock.workspaceEntitlement.findUnique).not.toHaveBeenCalled();
    expect(dbMock.workspaceMember.count).not.toHaveBeenCalled();
    expect(summary.mismatchCount).toBe(0);
  });

  it("falls back to a query for rows that appeared after the prefetch", async () => {
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });
    dbMock.billingSubscription.findMany.mockResolvedValue([]);
    dbMock.billingSubscription.findUnique.mockResolvedValue(localSubscription());

    const summary = await runStripeReconciliation(NOW);

    expect(dbMock.billingSubscription.findUnique).toHaveBeenCalledWith({
      where: { externalSubscriptionId: "sub_1" },
    });
    expect(summary.mismatchCount).toBe(0);
  });

  it("does not re-query a customer mapping the page already found missing", async () => {
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription(), subscription({ id: "sub_2" })],
      has_more: false,
    });
    dbMock.billingCustomer.findMany.mockResolvedValue([]);

    const summary = await runStripeReconciliation(NOW);

    expect(dbMock.billingCustomer.findFirst).not.toHaveBeenCalled();
    expect(issueKinds().filter((kind) => kind === "UNOWNED_STRIPE_OBJECT")).toHaveLength(2);
    expect(summary.mismatchCount).toBe(2);
  });

  it("falls back to a query for an entitlement the page did not prefetch", async () => {
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [
        subscription({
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
                quantity: 1,
              },
            ],
          },
        }),
      ],
      has_more: false,
    });
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ externalSubscriptionItemId: "si_1", quantity: 1 }),
    ]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([]);
    dbMock.workspaceMember.groupBy.mockResolvedValue([]);
    dbMock.workspaceEntitlement.findUnique.mockResolvedValue(entitlement());

    const summary = await runStripeReconciliation(NOW);

    expect(dbMock.workspaceEntitlement.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: WORKSPACE_ID } }),
    );
    // `groupBy` does not report workspaces without members, so 0 must be seeded, not queried.
    expect(dbMock.workspaceMember.count).not.toHaveBeenCalled();
    expect(summary.mismatchCount).toBe(0);
  });

  it("prefetches once per Stripe page, not once per run", async () => {
    stripeMock.subscriptions.list
      .mockResolvedValueOnce({ data: [subscription()], has_more: true })
      .mockResolvedValueOnce({
        data: [subscription({ customer: "cus_2", id: "sub_2" })],
        has_more: false,
      });
    dbMock.billingCustomer.findMany
      .mockResolvedValueOnce([
        { externalCustomerId: "cus_1", id: "bc_1", workspaceId: WORKSPACE_ID },
      ])
      .mockResolvedValueOnce([
        { externalCustomerId: "cus_2", id: "bc_2", workspaceId: WORKSPACE_ID },
      ]);
    dbMock.billingSubscription.findMany
      .mockResolvedValueOnce([localSubscription()])
      .mockResolvedValueOnce([localSubscription({ externalSubscriptionId: "sub_2", id: "bs_2" })])
      .mockResolvedValueOnce([]);

    const summary = await runStripeReconciliation(NOW);

    expect(dbMock.billingCustomer.findMany).toHaveBeenCalledTimes(2);
    expect(dbMock.billingCustomer.findMany.mock.calls[0]?.[0]).toMatchObject({
      where: { externalCustomerId: { in: ["cus_1"] }, provider: "stripe" },
    });
    expect(dbMock.billingCustomer.findMany.mock.calls[1]?.[0]).toMatchObject({
      where: { externalCustomerId: { in: ["cus_2"] }, provider: "stripe" },
    });
    expect(dbMock.workspaceMember.groupBy).toHaveBeenCalledTimes(2);
    expect(summary.checkedSubscriptions).toBe(2);
    expect(summary.mismatchCount).toBe(0);
  });

  it("re-reads the workspace after a takeover instead of trusting the page prefetch", async () => {
    const item = {
      current_period_end: 1_800_000_000,
      current_period_start: 1_790_000_000,
      price: { currency: "usd", id: proPlan().priceId, recurring: { interval: "month" } },
      quantity: 2,
    };

    stripeMock.subscriptions.list.mockResolvedValue({
      data: [
        subscription({ id: "sub_new", items: { data: [{ ...item, id: "si_new" }] } }),
        subscription({
          id: "sub_prev",
          items: { data: [{ ...item, id: "si_prev" }] },
          status: "canceled",
        }),
      ],
      has_more: false,
    });
    // Before the run the previous subscription holds the slot, on HOBBY limits.
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({
        externalSubscriptionId: "sub_new",
        externalSubscriptionItemId: "si_new",
        id: "bs_new",
        isCurrent: null,
      }),
      localSubscription({
        externalStatus: "canceled",
        externalSubscriptionId: "sub_prev",
        externalSubscriptionItemId: "si_prev",
        id: "bs_prev",
      }),
    ]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({
        aiTokensPerMonth: 1_000_000,
        analysesPerMonth: 20,
        autoResync: false,
        historyDays: 7,
        privateReposAllowed: false,
        prReviews: false,
        sourceSubscriptionId: "bs_prev",
      }),
    ]);
    dbMock.billingSubscription.findFirst
      .mockResolvedValueOnce({ externalStatus: "canceled", externalSubscriptionId: "sub_prev" })
      .mockResolvedValueOnce(null);
    stripeMock.subscriptions.retrieve.mockResolvedValue({ status: "canceled" });
    // After the takeover: the new subscription owns the entitlement, the old one is history.
    dbMock.billingSubscription.findUnique.mockResolvedValue(
      localSubscription({
        externalStatus: "canceled",
        externalSubscriptionId: "sub_prev",
        externalSubscriptionItemId: "si_prev",
        id: "bs_prev",
        isCurrent: null,
      }),
    );
    dbMock.workspaceEntitlement.findUnique.mockResolvedValue(
      entitlement({ sourceSubscriptionId: "bs_new" }),
    );

    const summary = await runStripeReconciliation(NOW);

    expect(dbMock.workspaceEntitlement.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: WORKSPACE_ID } }),
    );
    expect(dbMock.billingSubscription.findUnique).toHaveBeenCalledWith({
      where: { externalSubscriptionId: "sub_prev" },
    });
    expect(projectMock).toHaveBeenCalledTimes(1);
    expect(projectMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ allowCurrentTakeover: true }),
    );
    expect(summary.mismatchCount).toBe(1);
  });

  it("fails closed when a local current subscription disappeared from Stripe", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      { externalSubscriptionId: "sub_gone", workspaceId: WORKSPACE_ID },
    ]);
    stripeMock.subscriptions.retrieve.mockRejectedValue(missingResource());

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(dbMock.billingSubscription.updateMany).toHaveBeenCalledWith({
      data: { needsReview: true, reviewReason: "MISSING_IN_STRIPE" },
      where: { externalSubscriptionId: "sub_gone" },
    });
    expect(dbMock.workspaceEntitlement.updateMany).toHaveBeenCalledWith({
      data: { accessState: "REVIEW" },
      where: { workspaceId: WORKSPACE_ID },
    });
    expect(issueKinds()).toContain("MISSING_IN_STRIPE");
  });

  it("appends a ledger correction instead of editing the original entry", async () => {
    dbMock.billingLedgerEntry.findMany.mockResolvedValue([
      {
        amount: BigInt(1000),
        currency: "usd",
        externalObjectId: "in_1",
        id: "le_1",
        workspaceId: WORKSPACE_ID,
      },
    ]);
    stripeMock.invoices.retrieve.mockResolvedValue({
      amount_paid: 1200,
      currency: "usd",
      id: "in_1",
    });

    const summary = await runStripeReconciliation(NOW);

    const [call] = dbMock.billingLedgerEntry.createMany.mock.calls;

    expect(summary.mismatchCount).toBe(1);
    expect(call?.[0]).toMatchObject({
      data: [
        {
          amount: BigInt(200),
          correctsEntryId: "le_1",
          entryKey: "INVOICE_PAID_CORRECTION:in_1:correction:200",
          kind: "INVOICE_PAID_CORRECTION",
        },
      ],
    });
  });

  it("alerts when the previous successful run is older than 26 hours", async () => {
    dbMock.billingReconciliationRun.findFirst.mockResolvedValue({
      finishedAt: new Date(NOW.getTime() - 30 * 60 * 60 * 1000),
    });

    await runStripeReconciliation(NOW);

    expect(issueKinds()).toContain("RECONCILIATION_STALE");
  });

  it("never writes to Stripe", async () => {
    await runStripeReconciliation(NOW);

    expect(stripeMock.subscriptions).not.toHaveProperty("update");
    expect(stripeMock.subscriptions).not.toHaveProperty("create");
    expect(stripeMock.invoices).not.toHaveProperty("update");
  });

  it("repairs with an expanded paid invoice and activates the subscription", async () => {
    const actual = await vi.importActual<typeof BillingSubscriptions>("./billing.subscriptions");
    projectMock.mockImplementationOnce(actual.projectSubscription);

    const paidAt = new Date("2026-10-20T10:00:00.000Z");
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [
        subscription({
          latest_invoice: {
            status: "paid",
            status_transitions: { paid_at: Math.floor(paidAt.getTime() / 1000) },
          },
        }),
      ],
      has_more: false,
    });
    dbMock.billingSubscription.upsert.mockResolvedValue({ id: "bs_1" });

    await runStripeReconciliation(NOW);

    expect(stripeMock.subscriptions.list).toHaveBeenCalledWith(
      expect.objectContaining({ expand: ["data.latest_invoice"] }),
    );
    expect(dbMock.billingSubscription.updateMany).toHaveBeenCalledWith({
      data: { activatedAt: paidAt },
      where: { activatedAt: null, externalSubscriptionId: "sub_1" },
    });
    expect(dbMock.workspaceEntitlement.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ accessState: "ACTIVE" }),
      }),
    );
  });

  it("paginates with the last id of a full page as the cursor", async () => {
    stripeMock.subscriptions.list
      .mockResolvedValueOnce({ data: [subscription()], has_more: true })
      .mockResolvedValueOnce({
        data: [subscription({ customer: "cus_2", id: "sub_2" })],
        has_more: false,
      });
    dbMock.billingCustomer.findMany
      .mockResolvedValueOnce([
        { externalCustomerId: "cus_1", id: "bc_1", workspaceId: WORKSPACE_ID },
      ])
      .mockResolvedValueOnce([
        { externalCustomerId: "cus_2", id: "bc_2", workspaceId: WORKSPACE_ID },
      ]);
    dbMock.billingSubscription.findMany
      .mockResolvedValueOnce([localSubscription()])
      .mockResolvedValueOnce([localSubscription({ externalSubscriptionId: "sub_2", id: "bs_2" })]);

    const summary = await runStripeReconciliation(NOW);

    expect(stripeMock.subscriptions.list).toHaveBeenCalledTimes(2);
    const firstRequest = stripeMock.subscriptions.list.mock.calls[0]?.[0] as Record<
      string,
      unknown
    >;
    const secondRequest = stripeMock.subscriptions.list.mock.calls[1]?.[0] as Record<
      string,
      unknown
    >;

    expect(firstRequest.limit).toBe(100);
    expect(firstRequest.status).toBe("all");
    expect(firstRequest.starting_after).toBeUndefined();
    expect(secondRequest.starting_after).toBe("sub_1");
    expect(summary.checkedSubscriptions).toBe(2);
    expect(summary.mismatchCount).toBe(0);
  });

  it("stops on an empty page without building a page context", async () => {
    stripeMock.subscriptions.list.mockResolvedValue({ data: [], has_more: false });

    const summary = await runStripeReconciliation(NOW);

    expect(dbMock.billingCustomer.findMany).not.toHaveBeenCalled();
    expect(dbMock.workspaceMember.groupBy).not.toHaveBeenCalled();
    expect(stripeMock.subscriptions.list).toHaveBeenCalledTimes(1);
    expect(summary.checkedSubscriptions).toBe(0);
    expect(summary.mismatchCount).toBe(0);
  });

  it("ends pagination when a page claims more rows but returns none", async () => {
    stripeMock.subscriptions.list.mockResolvedValue({ data: [], has_more: true });

    const summary = await runStripeReconciliation(NOW);

    expect(stripeMock.subscriptions.list).toHaveBeenCalledTimes(1);
    expect(summary.checkedSubscriptions).toBe(0);
  });

  it("counts a subscription Stripe sent without a customer as unowned", async () => {
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ customer: null })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(dbMock.billingCustomer.findFirst).not.toHaveBeenCalled();
    expect(projectMock).not.toHaveBeenCalled();
    expect(issueKinds()).toStrictEqual(["UNOWNED_STRIPE_OBJECT"]);
    expect(dbMock.billingCustomer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { externalCustomerId: { in: [] }, provider: "stripe" },
      }),
    );
  });

  it.each(DRIFT_CASES)("repairs a mirror drifted on %s alone", async (_field, overrides) => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription(overrides)]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledTimes(1);
  });

  it("writes nothing when the mirror, the seats and the ledger already match", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription()]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(0);
    expect(projectMock).not.toHaveBeenCalled();
    expect(seatSyncMock).not.toHaveBeenCalled();
    expect(dbMock.billingSubscription.upsert).not.toHaveBeenCalled();
    expect(dbMock.billingSubscription.updateMany).not.toHaveBeenCalled();
    expect(dbMock.workspaceEntitlement.upsert).not.toHaveBeenCalled();
    expect(dbMock.billingIssue.createMany).not.toHaveBeenCalled();
  });

  it("repairs an owning subscription whose entitlement row is missing", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription()]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([]);
    dbMock.workspaceEntitlement.findUnique.mockResolvedValue(null);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(dbMock.workspaceEntitlement.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: WORKSPACE_ID } }),
    );
    expect(projectMock).toHaveBeenCalledTimes(1);
  });

  it("reports a mirror owned by a different workspace instead of rewriting it", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ workspaceId: OTHER_WORKSPACE_ID }),
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).not.toHaveBeenCalled();
    expect(issueRows()).toContainEqual(
      expect.objectContaining({
        dedupeKey: "owner_mismatch:sub_1",
        details: { localWorkspaceId: OTHER_WORKSPACE_ID },
        externalObjectId: "sub_1",
        kind: "OWNER_MISMATCH",
        severity: "CRITICAL",
        source: "reconciliation",
        workspaceId: OTHER_WORKSPACE_ID,
      }),
    );
  });

  it("takes the slot when the previous holder no longer exists in Stripe", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ externalSubscriptionId: "sub_new", isCurrent: null, quantity: 2 }),
    ]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({ sourceSubscriptionId: "bs_canceled" }),
    ]);
    dbMock.billingSubscription.findFirst.mockResolvedValue({
      externalStatus: "canceled",
      externalSubscriptionId: "sub_canceled",
    });
    stripeMock.subscriptions.retrieve.mockRejectedValue(missingResource());
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ id: "sub_new" })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(projectMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ allowCurrentTakeover: true }),
    );
    expect(summary.mismatchCount).toBe(1);
  });

  it("fails the run when the holder cannot be confirmed for a non-missing reason", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ externalSubscriptionId: "sub_new", isCurrent: null, quantity: 2 }),
    ]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({ sourceSubscriptionId: "bs_canceled" }),
    ]);
    dbMock.billingSubscription.findFirst.mockResolvedValue({
      externalStatus: "canceled",
      externalSubscriptionId: "sub_canceled",
    });
    stripeMock.subscriptions.retrieve.mockRejectedValue(new Error("stripe unavailable"));
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ id: "sub_new" })],
      has_more: false,
    });

    await expect(runStripeReconciliation(NOW)).rejects.toThrow("stripe unavailable");
    expect(dbMock.billingReconciliationRun.update).toHaveBeenCalledWith({
      data: {
        error: "stripe unavailable",
        finishedAt: expect.any(Date),
        status: "FAILED",
      },
      where: { id: "run_1" },
    });
  });

  it("re-mirrors a current subscription that reappeared in Stripe", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      { externalSubscriptionId: "sub_gone", workspaceId: WORKSPACE_ID },
    ]);
    stripeMock.subscriptions.retrieve.mockResolvedValue(subscription({ id: "sub_gone" }));

    const summary = await runStripeReconciliation(NOW);

    expect(stripeMock.subscriptions.retrieve).toHaveBeenCalledWith("sub_gone", {
      expand: ["latest_invoice"],
    });
    expect(projectMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        now: NOW,
        ownership: { billingCustomerId: "bc_1", customerId: "cus_1", workspaceId: WORKSPACE_ID },
      }),
    );
    expect(summary.mismatchCount).toBe(1);
  });

  it("counts a reappeared subscription it cannot map to a customer", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      { externalSubscriptionId: "sub_gone", workspaceId: WORKSPACE_ID },
    ]);
    dbMock.billingCustomer.findMany.mockResolvedValue([]);
    stripeMock.subscriptions.retrieve.mockResolvedValue(subscription({ id: "sub_gone" }));

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).not.toHaveBeenCalled();
  });

  it("fails the run when a missing mirror cannot be re-read", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      { externalSubscriptionId: "sub_gone", workspaceId: WORKSPACE_ID },
    ]);
    stripeMock.subscriptions.retrieve.mockRejectedValue(new Error("network down"));

    await expect(runStripeReconciliation(NOW)).rejects.toThrow("network down");
    expect(dbMock.billingSubscription.updateMany).not.toHaveBeenCalled();
  });

  it("records a deleted invoice and keeps checking the rest of the ledger", async () => {
    dbMock.billingLedgerEntry.findMany.mockResolvedValue([
      {
        amount: BigInt(1000),
        currency: "usd",
        externalObjectId: "in_missing",
        id: "le_1",
        workspaceId: WORKSPACE_ID,
      },
      {
        amount: BigInt(2000),
        currency: "usd",
        externalObjectId: "in_2",
        id: "le_2",
        workspaceId: WORKSPACE_ID,
      },
    ]);
    stripeMock.invoices.retrieve
      .mockRejectedValueOnce(missingResource())
      .mockResolvedValueOnce({ amount_paid: 2500, currency: "usd", id: "in_2" });

    const summary = await runStripeReconciliation(NOW);

    expect(stripeMock.invoices.retrieve).toHaveBeenNthCalledWith(1, "in_missing");
    expect(stripeMock.invoices.retrieve).toHaveBeenNthCalledWith(2, "in_2");
    expect(issueRows()).toContainEqual(
      expect.objectContaining({
        dedupeKey: "missing_invoice:in_missing",
        details: {},
        externalObjectId: "in_missing",
        kind: "MISSING_INVOICE",
        severity: "CRITICAL",
        source: "reconciliation",
        workspaceId: null,
      }),
    );
    expect(dbMock.billingLedgerEntry.createMany.mock.calls[0]?.[0]).toMatchObject({
      data: [{ amount: BigInt(500), correctsEntryId: "le_2", externalObjectId: "in_2" }],
    });
    expect(summary.mismatchCount).toBe(2);
  });

  it("leaves a ledger entry that matches Stripe untouched", async () => {
    dbMock.billingLedgerEntry.findMany.mockResolvedValue([
      {
        amount: BigInt(1200),
        currency: "usd",
        externalObjectId: "in_1",
        id: "le_1",
        workspaceId: WORKSPACE_ID,
      },
    ]);
    stripeMock.invoices.retrieve.mockResolvedValue({
      amount_paid: 1200,
      currency: "usd",
      id: "in_1",
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(0);
    expect(dbMock.billingLedgerEntry.createMany).not.toHaveBeenCalled();
  });

  it("flags an event that has sat in the queue for more than 15 minutes", async () => {
    const receivedAt = new Date(NOW.getTime() - 30 * 60 * 1000);
    dbMock.billingEvent.findFirst.mockResolvedValue({ id: "be_1", receivedAt });

    await runStripeReconciliation(NOW);

    expect(dbMock.billingEvent.findFirst).toHaveBeenCalledWith({
      orderBy: { receivedAt: "asc" },
      select: { id: true, receivedAt: true },
      where: {
        receivedAt: { lt: new Date(NOW.getTime() - 15 * 60 * 1000) },
        status: { in: ["RECEIVED", "ENQUEUED", "PROCESSING"] },
      },
    });
    expect(issueRows()).toContainEqual(
      expect.objectContaining({
        dedupeKey: "event_queue_stalled:be_1",
        details: { receivedAt: receivedAt.toISOString() },
        kind: "EVENT_QUEUE_STALLED",
        severity: "WARNING",
        source: "reconciliation",
      }),
    );
  });

  it("does not alert while the last success is exactly at the 26 hour limit", async () => {
    dbMock.billingReconciliationRun.findFirst.mockResolvedValue({
      finishedAt: new Date(NOW.getTime() - 26 * 60 * 60 * 1000),
    });

    await runStripeReconciliation(NOW);

    expect(issueKinds()).not.toContain("RECONCILIATION_STALE");
  });

  it("maps a subscription whose customer Stripe expanded as an object", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription()]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ customer: { id: "cus_1" } })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(dbMock.billingCustomer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { externalCustomerId: { in: ["cus_1"] }, provider: "stripe" },
      }),
    );
    expect(summary.mismatchCount).toBe(0);
  });

  it("repairs a mirror that lost its billing period", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ currentPeriodStart: null }),
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledTimes(1);
  });

  it("treats a missing Stripe quantity as one seat", async () => {
    const item = {
      current_period_end: 1_800_000_000,
      current_period_start: 1_790_000_000,
      id: "si_1",
      price: { currency: "usd", id: proPlan().priceId, recurring: { interval: "month" } },
      quantity: null,
    };

    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription({ quantity: 1 })]);
    dbMock.workspaceMember.groupBy.mockResolvedValue([
      { _count: { _all: 1 }, workspaceId: WORKSPACE_ID },
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ items: { data: [item] } })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(0);
    expect(projectMock).not.toHaveBeenCalled();
    expect(seatSyncMock).not.toHaveBeenCalled();
  });

  it("repairs stale limits for a workspace kept on their TEAM plan", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription()]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({ aiTokensPerMonth: 1_000_000, analysesPerMonth: 20, planCode: "TEAM" }),
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledTimes(1);
  });

  it("repairs stale limits for an entitlement on HOBBY", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription()]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({
        aiTokensPerMonth: 20_000_000,
        analysesPerMonth: 500,
        planCode: "HOBBY",
        privateReposAllowed: true,
        prReviews: true,
      }),
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledTimes(1);
  });

  it("counts a reappeared subscription Stripe sent without a customer", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      { externalSubscriptionId: "sub_gone", workspaceId: WORKSPACE_ID },
    ]);
    stripeMock.subscriptions.retrieve.mockResolvedValue(
      subscription({ customer: null, id: "sub_gone" }),
    );

    const summary = await runStripeReconciliation(NOW);

    expect(dbMock.billingCustomer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { externalCustomerId: { in: [] }, provider: "stripe" },
      }),
    );
    expect(projectMock).not.toHaveBeenCalled();
    expect(summary.mismatchCount).toBe(1);
  });

  it("fails the run when an invoice cannot be re-read for a non-missing reason", async () => {
    dbMock.billingLedgerEntry.findMany.mockResolvedValue([
      {
        amount: BigInt(1000),
        currency: "usd",
        externalObjectId: "in_1",
        id: "le_1",
        workspaceId: WORKSPACE_ID,
      },
    ]);
    stripeMock.invoices.retrieve.mockRejectedValue(new Error("invoice read failed"));

    await expect(runStripeReconciliation(NOW)).rejects.toThrow("invoice read failed");
    expect(dbMock.billingLedgerEntry.createMany).not.toHaveBeenCalled();
  });

  it("keeps the run successful when the tax preflight throws a non-Error", async () => {
    stripeMock.tax.settings.retrieve.mockRejectedValueOnce("tax service down");

    const summary = await runStripeReconciliation(NOW);

    expect(summary.skipped).toBe(false);
    expect(summary.checkedSubscriptions).toBe(0);
    expect(dbMock.billingReconciliationRun.update).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "SUCCESS" }),
      where: { id: "run_1" },
    });
  });

  it("skips a day that already has a reconciliation run", async () => {
    dbMock.billingReconciliationRun.create.mockRejectedValue(uniqueViolation());

    const summary = await runStripeReconciliation(NOW);

    expect(summary.skipped).toBe(true);
    expect(summary.runId).toBeNull();
    expect(summary.checkedSubscriptions).toBe(0);
    expect(summary.mismatchCount).toBe(0);
    expect(dbMock.billingReconciliationRun.create).toHaveBeenCalledWith({
      data: {
        scheduledForDate: new Date("2026-10-30T00:00:00.000Z"),
        startedAt: NOW,
        status: "RUNNING",
      },
      select: { id: true },
    });
    expect(stripeMock.subscriptions.list).not.toHaveBeenCalled();
  });

  it("rethrows a P2002-shaped error that is not a Prisma error", async () => {
    dbMock.billingReconciliationRun.create.mockRejectedValue(
      Object.assign(new Error("duplicate"), { code: "P2002" }),
    );

    await expect(runStripeReconciliation(NOW)).rejects.toThrow("duplicate");
    expect(dbMock.billingReconciliationRun.update).not.toHaveBeenCalled();
  });

  it("records UNKNOWN_ERROR when the failure is not an Error", async () => {
    stripeMock.subscriptions.list.mockRejectedValue("gateway down");

    await expect(runStripeReconciliation(NOW)).rejects.toBe("gateway down");
    expect(dbMock.billingReconciliationRun.update).toHaveBeenCalledWith({
      data: {
        error: "UNKNOWN_ERROR",
        finishedAt: expect.any(Date),
        status: "FAILED",
      },
      where: { id: "run_1" },
    });
  });

  it("truncates a long failure message before storing it", async () => {
    const message = "x".repeat(600);
    stripeMock.subscriptions.list.mockRejectedValue(new Error(message));

    const failure = await runStripeReconciliation(NOW).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(message);
    expect(dbMock.billingReconciliationRun.update).toHaveBeenCalledWith({
      data: {
        error: message.slice(0, 500),
        finishedAt: expect.any(Date),
        status: "FAILED",
      },
      where: { id: "run_1" },
    });
  });

  it("rethrows a Prisma error whose code is not a unique violation", async () => {
    dbMock.billingReconciliationRun.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Foreign key constraint failed", {
        clientVersion: Prisma.prismaVersion.client,
        code: "P2003",
      }),
    );

    await expect(runStripeReconciliation(NOW)).rejects.toThrow("Foreign key constraint failed");
    expect(dbMock.billingReconciliationRun.update).not.toHaveBeenCalled();
  });

  it.each<[string, unknown]>([
    ["a string", "not-an-error"],
    ["null", null],
  ])("rethrows %s instead of treating it as a missing resource", async (_label, thrown) => {
    dbMock.billingLedgerEntry.findMany.mockResolvedValue([
      {
        amount: BigInt(1000),
        currency: "usd",
        externalObjectId: "in_1",
        id: "le_1",
        workspaceId: WORKSPACE_ID,
      },
    ]);
    stripeMock.invoices.retrieve.mockRejectedValue(thrown);

    await expect(runStripeReconciliation(NOW)).rejects.toBe(thrown);
    expect(dbMock.billingReconciliationRun.update).toHaveBeenCalledWith({
      data: {
        error: "UNKNOWN_ERROR",
        finishedAt: expect.any(Date),
        status: "FAILED",
      },
      where: { id: "run_1" },
    });
  });

  it("rethrows an object whose code is not resource_missing", async () => {
    dbMock.billingLedgerEntry.findMany.mockResolvedValue([
      {
        amount: BigInt(1000),
        currency: "usd",
        externalObjectId: "in_1",
        id: "le_1",
        workspaceId: WORKSPACE_ID,
      },
    ]);
    stripeMock.invoices.retrieve.mockRejectedValue(
      Object.assign(new Error("rate limited"), { code: "rate_limited" }),
    );

    await expect(runStripeReconciliation(NOW)).rejects.toThrow("rate limited");
    expect(dbMock.billingReconciliationRun.update).toHaveBeenCalledWith({
      data: {
        error: "rate limited",
        finishedAt: expect.any(Date),
        status: "FAILED",
      },
      where: { id: "run_1" },
    });
  });

  it.each(LIMIT_CASES)(
    "repairs plan limits differing at $label",
    async ({ expected, limits, planCode }) => {
      dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription()]);
      dbMock.workspaceEntitlement.findMany.mockResolvedValue(
        limits == null ? [] : [entitlement({ ...limits, planCode })],
      );
      dbMock.workspaceEntitlement.findUnique.mockResolvedValue(
        limits == null ? null : entitlement({ ...limits, planCode }),
      );
      stripeMock.subscriptions.list.mockResolvedValue({
        data: [subscription()],
        has_more: false,
      });

      const summary = await runStripeReconciliation(NOW);

      expect(summary.mismatchCount).toBe(expected);
      expect(projectMock).toHaveBeenCalledTimes(expected);
      expect(seatSyncMock).not.toHaveBeenCalled();
    },
  );

  it("does not sync seats for a subscription that does not own access", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription({ isCurrent: null })]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({ sourceSubscriptionId: "bs_other" }),
    ]);
    dbMock.workspaceMember.groupBy.mockResolvedValue([
      { _count: { _all: 3 }, workspaceId: WORKSPACE_ID },
    ]);
    projectMock.mockResolvedValue({
      accessState: "ACTIVE",
      mirrorId: "bs_1",
      ownsAccess: false,
      reviewReason: null,
    });
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        allowCurrentTakeover: false,
        ownership: { billingCustomerId: "bc_1", customerId: "cus_1", workspaceId: WORKSPACE_ID },
      }),
    );
    expect(dbMock.billingSubscription.findFirst).toHaveBeenCalledWith({
      select: { externalStatus: true, externalSubscriptionId: true },
      where: {
        externalSubscriptionId: { not: "sub_1" },
        isCurrent: true,
        workspaceId: WORKSPACE_ID,
      },
    });
    expect(seatSyncMock).not.toHaveBeenCalled();
  });

  it("does not sync seats while Stripe still reports the subscription inactive", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ externalStatus: "past_due" }),
    ]);
    dbMock.workspaceMember.groupBy.mockResolvedValue([
      { _count: { _all: 3 }, workspaceId: WORKSPACE_ID },
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ status: "past_due" })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(0);
    expect(projectMock).not.toHaveBeenCalled();
    expect(seatSyncMock).not.toHaveBeenCalled();
  });

  it("takes over the slot for a missing mirror once Stripe confirms the holder is terminal", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([]);
    dbMock.billingSubscription.findFirst.mockResolvedValue({
      externalStatus: "canceled",
      externalSubscriptionId: "sub_prev",
    });
    stripeMock.subscriptions.retrieve.mockResolvedValue({ status: "canceled" });
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ status: "active" })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ allowCurrentTakeover: true }),
    );
  });

  it("does not let a terminal subscription take over an occupied slot", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription({ externalStatus: "canceled", isCurrent: null }),
    ]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({ sourceSubscriptionId: "bs_other" }),
    ]);
    dbMock.billingSubscription.findFirst.mockResolvedValue({
      externalStatus: "canceled",
      externalSubscriptionId: "sub_prev",
    });
    dbMock.workspaceMember.groupBy.mockResolvedValue([
      { _count: { _all: 3 }, workspaceId: WORKSPACE_ID },
    ]);
    stripeMock.subscriptions.retrieve.mockResolvedValue({ status: "canceled" });
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ status: "canceled" })],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(0);
    expect(projectMock).not.toHaveBeenCalled();
    expect(seatSyncMock).not.toHaveBeenCalled();
  });

  it("heals limits for an entitlement owned through its source subscription", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription({ isCurrent: null })]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([
      entitlement({ aiTokensPerMonth: 999, sourceSubscriptionId: "bs_1" }),
    ]);
    dbMock.billingSubscription.findFirst.mockResolvedValue({
      externalStatus: "active",
      externalSubscriptionId: "sub_other",
    });
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledTimes(1);
    expect(seatSyncMock).not.toHaveBeenCalled();
  });

  it("does not throw when an unowned subscription has no entitlement row", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([localSubscription({ isCurrent: null })]);
    dbMock.workspaceEntitlement.findMany.mockResolvedValue([]);
    dbMock.workspaceEntitlement.findUnique.mockResolvedValue(null);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(projectMock).toHaveBeenCalledTimes(1);
  });

  it("re-reads a workspace after repairing a subscription that was missing locally", async () => {
    const historical = localSubscription({ externalSubscriptionId: "sub_2", id: "bs_2" });

    dbMock.billingSubscription.findMany.mockResolvedValue([historical]);
    dbMock.billingSubscription.findUnique.mockImplementation(
      async ({ where }: { where: { externalSubscriptionId: string } }) =>
        where.externalSubscriptionId === "sub_2" ? historical : null,
    );
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ id: "sub_1" }), subscription({ id: "sub_2" })],
      has_more: false,
    });

    await runStripeReconciliation(NOW);

    expect(dbMock.billingSubscription.findUnique).toHaveBeenCalledWith({
      where: { externalSubscriptionId: "sub_2" },
    });
    expect(dbMock.workspaceEntitlement.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: WORKSPACE_ID } }),
    );
  });

  it("re-reads a workspace after a seat sync", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      localSubscription(),
      localSubscription({ externalSubscriptionId: "sub_2", id: "bs_2" }),
    ]);
    dbMock.billingSubscription.findUnique.mockResolvedValue(
      localSubscription({ externalSubscriptionId: "sub_2", id: "bs_2" }),
    );
    dbMock.workspaceMember.groupBy.mockResolvedValue([
      { _count: { _all: 3 }, workspaceId: WORKSPACE_ID },
    ]);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription({ id: "sub_1" }), subscription({ id: "sub_2" })],
      has_more: false,
    });

    await runStripeReconciliation(NOW);

    expect(dbMock.billingSubscription.findUnique).toHaveBeenCalledWith({
      where: { externalSubscriptionId: "sub_2" },
    });
    expect(seatSyncMock).toHaveBeenCalledTimes(2);
  });

  it("records a subscription that is current locally and gone from Stripe", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      { externalSubscriptionId: "sub_gone", workspaceId: WORKSPACE_ID },
    ]);
    stripeMock.subscriptions.retrieve.mockRejectedValue(missingResource());

    const summary = await runStripeReconciliation(NOW);

    expect(dbMock.billingSubscription.findMany).toHaveBeenCalledWith({
      select: { externalSubscriptionId: true, workspaceId: true },
      where: { isCurrent: true },
    });
    expect(issueRows()).toContainEqual(
      expect.objectContaining({
        dedupeKey: "missing_in_stripe:sub_gone",
        details: {},
        externalObjectId: "sub_gone",
        kind: "MISSING_IN_STRIPE",
        severity: "CRITICAL",
        source: "reconciliation",
        workspaceId: WORKSPACE_ID,
      }),
    );
    expect(dbMock.billingCustomer.findMany).not.toHaveBeenCalled();
    expect(summary.mismatchCount).toBe(1);
  });

  it("resolves the customer for a reappeared subscription in one query", async () => {
    dbMock.billingSubscription.findMany.mockResolvedValue([
      { externalSubscriptionId: "sub_gone", workspaceId: WORKSPACE_ID },
    ]);
    dbMock.billingCustomer.findMany.mockResolvedValue([
      { externalCustomerId: "cus_1", id: "bc_1" },
    ]);
    stripeMock.subscriptions.retrieve.mockResolvedValue(subscription({ id: "sub_gone" }));

    const summary = await runStripeReconciliation(NOW);

    expect(dbMock.billingCustomer.findMany).toHaveBeenCalledWith({
      select: { externalCustomerId: true, id: true },
      where: { externalCustomerId: { in: ["cus_1"] }, provider: "stripe" },
    });
    expect(projectMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        ownership: { billingCustomerId: "bc_1", customerId: "cus_1", workspaceId: WORKSPACE_ID },
      }),
    );
    expect(summary.mismatchCount).toBe(1);
  });

  it("reads only paid invoices from the last 90 days", async () => {
    await runStripeReconciliation(NOW);

    expect(dbMock.billingLedgerEntry.findMany).toHaveBeenCalledWith({
      select: { amount: true, currency: true, externalObjectId: true, id: true, workspaceId: true },
      where: {
        kind: "INVOICE_PAID",
        occurredAt: { gte: new Date("2026-08-01T04:17:00.000Z") },
      },
    });
  });

  it("appends a correction when only the paid currency differs", async () => {
    dbMock.billingLedgerEntry.findMany.mockResolvedValue([
      {
        amount: BigInt(1200),
        currency: "eur",
        externalObjectId: "in_1",
        id: "le_1",
        workspaceId: WORKSPACE_ID,
      },
    ]);
    stripeMock.invoices.retrieve.mockResolvedValue({
      amount_paid: 1200,
      currency: "usd",
      id: "in_1",
    });

    const summary = await runStripeReconciliation(NOW);

    expect(summary.mismatchCount).toBe(1);
    expect(dbMock.billingLedgerEntry.createMany).toHaveBeenCalledWith({
      data: [
        {
          amount: BigInt(0),
          billingEventId: null,
          correctsEntryId: "le_1",
          currency: "usd",
          details: { source: "reconciliation" },
          entryKey: "INVOICE_PAID_CORRECTION:in_1:correction:0",
          externalObjectId: "in_1",
          kind: "INVOICE_PAID_CORRECTION",
          occurredAt: NOW,
          relatedInvoiceId: "in_1",
          relatedSubscriptionId: null,
          workspaceId: WORKSPACE_ID,
        },
      ],
      skipDuplicates: true,
    });
  });

  it("flags a stale previous success with the query and issue the admin queue reads", async () => {
    const finishedAt = new Date(NOW.getTime() - 30 * 60 * 60 * 1000);
    dbMock.billingReconciliationRun.findFirst.mockResolvedValue({ finishedAt });

    await runStripeReconciliation(NOW);

    expect(dbMock.billingReconciliationRun.findFirst).toHaveBeenCalledWith({
      orderBy: { finishedAt: "desc" },
      select: { finishedAt: true },
      where: { status: "SUCCESS" },
    });
    expect(issueRows()).toContainEqual(
      expect.objectContaining({
        dedupeKey: `reconciliation_stale:${finishedAt.toISOString()}`,
        details: { lastSuccess: finishedAt.toISOString() },
        externalObjectId: null,
        kind: "RECONCILIATION_STALE",
        severity: "CRITICAL",
        source: "reconciliation",
        workspaceId: null,
      }),
    );
  });

  it("records an unowned Stripe object with the fields the admin queue reads", async () => {
    dbMock.billingCustomer.findMany.mockResolvedValue([]);
    dbMock.billingCustomer.findFirst.mockResolvedValue(null);
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    await runStripeReconciliation(NOW);

    expect(issueRows()).toContainEqual(
      expect.objectContaining({
        dedupeKey: "unowned:sub_1",
        details: { source: "reconciliation" },
        externalObjectId: "sub_1",
        kind: "UNOWNED_STRIPE_OBJECT",
        severity: "CRITICAL",
        source: "reconciliation",
        workspaceId: null,
      }),
    );
  });

  it("prefetches the page context with only the columns it reads", async () => {
    stripeMock.subscriptions.list.mockResolvedValue({
      data: [subscription()],
      has_more: false,
    });

    await runStripeReconciliation(NOW);

    expect(dbMock.billingCustomer.findMany).toHaveBeenCalledWith({
      select: { externalCustomerId: true, id: true, workspaceId: true },
      where: { externalCustomerId: { in: ["cus_1"] }, provider: "stripe" },
    });
    expect(dbMock.workspaceEntitlement.findMany).toHaveBeenCalledWith({
      select: {
        aiTokensPerMonth: true,
        analysesPerMonth: true,
        autoResync: true,
        historyDays: true,
        planCode: true,
        privateReposAllowed: true,
        prReviews: true,
        reposLimit: true,
        sourceSubscriptionId: true,
        workspaceId: true,
      },
      where: { workspaceId: { in: [WORKSPACE_ID] } },
    });
    expect(dbMock.workspaceMember.groupBy).toHaveBeenCalledWith({
      _count: { _all: true },
      by: ["workspaceId"],
      where: { workspaceId: { in: [WORKSPACE_ID] } },
    });
  });
});
