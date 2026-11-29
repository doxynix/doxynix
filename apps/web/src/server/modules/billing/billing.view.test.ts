import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

const mocks = vi.hoisted(() => ({
  countMembers: vi.fn(),
  findSubscription: vi.fn(),
  getBillingUsageDays: vi.fn(),
  getWorkspaceEntitlement: vi.fn(),
  queryRawTyped: vi.fn(),
}));

vi.mock("@/server/core/entitlements", () => ({
  getWorkspaceEntitlement: mocks.getWorkspaceEntitlement,
}));

vi.mock("@prisma/client/sql", () => ({
  getBillingUsageDays: mocks.getBillingUsageDays,
}));

import { getBillingState } from "./billing.view";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const NOW = new Date("2026-11-15T09:30:00.000Z");
const PERIOD_START = new Date("2026-11-01T00:00:00.000Z");
const PERIOD_END = new Date("2026-12-01T00:00:00.000Z");
const USAGE_QUERY = { tag: "billing-usage-days-query" };

const db = {
  $queryRawTyped: mocks.queryRawTyped,
  billingSubscription: { findFirst: mocks.findSubscription },
  workspaceMember: { count: mocks.countMembers },
} as unknown as DbClient;

function entitlement(overrides: Record<string, unknown> = {}) {
  return {
    accessState: "ACTIVE",
    aiTokensPerMonth: 20_000_000,
    analysesPerMonth: 500,
    autoResync: true,
    graceEndsAt: null,
    hasAccess: true,
    planCode: "PRO",
    privateReposAllowed: true,
    prReviews: true,
    reposLimit: null,
    revision: BigInt(3),
    seatLimit: 5,
    usedAnalyses: 12,
    usedTokens: 345_000,
    ...overrides,
  };
}

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    cancelAtPeriodEnd: false,
    currentPeriodEnd: new Date("2026-12-08T00:00:00.000Z"),
    externalStatus: "active",
    id: "bs_1",
    quantity: 3,
    workspaceId: WORKSPACE_ID,
    ...overrides,
  };
}

describe("getBillingState", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    mocks.countMembers.mockResolvedValue(7);
    mocks.findSubscription.mockResolvedValue(subscription());
    mocks.getBillingUsageDays.mockReturnValue(USAGE_QUERY);
    mocks.getWorkspaceEntitlement.mockResolvedValue(entitlement());
    mocks.queryRawTyped.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("projects the entitlement, current subscription, member count and usage days", async () => {
    mocks.queryRawTyped.mockResolvedValue([
      { analyses: 4, date: "2026-11-02", tokens: 1200 },
      { analyses: null, date: "2026-11-03", tokens: 800 },
    ]);

    const state = await getBillingState(db, WORKSPACE_ID);

    expect(state).toEqual({
      activeMembers: 7,
      entitlement: {
        accessState: "ACTIVE",
        aiTokensPerMonth: 20_000_000,
        analysesPerMonth: 500,
        graceEndsAt: null,
        planCode: "PRO",
        seatLimit: 5,
        usedAnalyses: 12,
        usedTokens: 345_000,
      },
      subscription: {
        cancelAtPeriodEnd: false,
        currentPeriodEnd: new Date("2026-12-08T00:00:00.000Z"),
        quantity: 3,
        status: "active",
      },
      usage: {
        days: [
          { analyses: 4, date: "2026-11-02", tokens: 1200 },
          { analyses: 0, date: "2026-11-03", tokens: 800 },
        ],
        now: NOW,
        periodEnd: PERIOD_END,
        periodStart: PERIOD_START,
      },
    });
  });

  it("reads every source for the same workspace and the same instant", async () => {
    await getBillingState(db, WORKSPACE_ID);

    expect(mocks.getWorkspaceEntitlement).toHaveBeenCalledWith(db, WORKSPACE_ID, NOW);
    expect(mocks.findSubscription).toHaveBeenCalledWith({
      select: {
        cancelAtPeriodEnd: true,
        currentPeriodEnd: true,
        externalStatus: true,
        quantity: true,
      },
      where: { isCurrent: true, workspaceId: WORKSPACE_ID },
    });
    expect(mocks.countMembers).toHaveBeenCalledWith({ where: { workspaceId: WORKSPACE_ID } });
  });

  it("queries the daily series over the UTC month boundaries", async () => {
    await getBillingState(db, WORKSPACE_ID);

    expect(mocks.getBillingUsageDays).toHaveBeenCalledWith(WORKSPACE_ID, PERIOD_START, PERIOD_END);
    expect(mocks.queryRawTyped).toHaveBeenCalledWith(USAGE_QUERY);
  });

  it.each([
    ["2026-11-15T09:30:00.000Z", "2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"],
    ["2026-12-31T23:59:59.999Z", "2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"],
    ["2026-03-01T00:00:00.000Z", "2026-03-01T00:00:00.000Z", "2026-04-01T00:00:00.000Z"],
  ])("bounds the quota period for %s in UTC", async (instant, start, end) => {
    // breaks when: the period start stops snapping to the UTC month or the year rollover is lost.
    const now = new Date(instant);
    vi.setSystemTime(now);

    const state = await getBillingState(db, WORKSPACE_ID);

    expect(state.usage.periodStart).toEqual(new Date(start));
    expect(state.usage.periodEnd).toEqual(new Date(end));
    expect(state.usage.now).toEqual(now);
  });

  it("defaults a null usage row to zero without inventing a date", async () => {
    mocks.queryRawTyped.mockResolvedValue([{ analyses: null, date: null, tokens: null }]);

    const state = await getBillingState(db, WORKSPACE_ID);

    expect(state.usage.days).toEqual([{ analyses: 0, date: "", tokens: 0 }]);
  });

  it("returns an empty series when the month has no settled usage", async () => {
    const state = await getBillingState(db, WORKSPACE_ID);

    expect(state.usage.days).toEqual([]);
    expect(state.activeMembers).toBe(7);
  });

  it.each([
    ["HOBBY", "HOBBY"],
    ["PRO", "PRO"],
    ["TEAM", "TEAM"],
    ["ENTERPRISE", "HOBBY"],
  ])("maps the stored plan %s to %s", async (stored, expected) => {
    // breaks when: the fail-closed fallback is dropped and an unknown plan reaches the client.
    mocks.getWorkspaceEntitlement.mockResolvedValue(entitlement({ planCode: stored }));

    const state = await getBillingState(db, WORKSPACE_ID);

    expect(state.entitlement?.planCode).toBe(expected);
  });

  it("keeps an unlimited quota as null instead of zero", async () => {
    mocks.getWorkspaceEntitlement.mockResolvedValue(
      entitlement({ aiTokensPerMonth: null, analysesPerMonth: null }),
    );

    const state = await getBillingState(db, WORKSPACE_ID);

    expect(state.entitlement?.aiTokensPerMonth).toBeNull();
    expect(state.entitlement?.analysesPerMonth).toBeNull();
  });

  it("returns null projections for a workspace with no entitlement or subscription", async () => {
    mocks.getWorkspaceEntitlement.mockResolvedValue(null);
    mocks.findSubscription.mockResolvedValue(null);
    mocks.countMembers.mockResolvedValue(0);

    const state = await getBillingState(db, WORKSPACE_ID);

    expect(state.entitlement).toBeNull();
    expect(state.subscription).toBeNull();
    expect(state.activeMembers).toBe(0);
    expect(state.usage).toEqual({
      days: [],
      now: NOW,
      periodEnd: PERIOD_END,
      periodStart: PERIOD_START,
    });
  });

  it("keeps the grace deadline of a workspace in GRACE", async () => {
    const graceEndsAt = new Date("2026-11-20T00:00:00.000Z");
    mocks.getWorkspaceEntitlement.mockResolvedValue(
      entitlement({ accessState: "GRACE", graceEndsAt }),
    );

    const state = await getBillingState(db, WORKSPACE_ID);

    expect(state.entitlement).toMatchObject({ accessState: "GRACE", graceEndsAt });
  });
});
