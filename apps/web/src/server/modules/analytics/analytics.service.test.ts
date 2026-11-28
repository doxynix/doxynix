import { describe, expect, it } from "vitest";

import type { DbClient } from "@/server/core/db";

import { analyticsService } from "./analytics.service";

const BASE = new Date("2026-03-01T12:00:00Z");

describe("analyticsService.calculatePeriodStart", () => {
  it("subtracts 15 minutes for '15m'", () => {
    const result = analyticsService.calculatePeriodStart("15m", BASE);
    expect(result).toEqual(new Date("2026-03-01T11:45:00Z"));
  });

  it("subtracts 1 hour for '1h'", () => {
    const result = analyticsService.calculatePeriodStart("1h", BASE);
    expect(result).toEqual(new Date("2026-03-01T11:00:00Z"));
  });

  it("subtracts 1 day for '24h'", () => {
    const result = analyticsService.calculatePeriodStart("24h", BASE);
    expect(result).toEqual(new Date("2026-02-28T12:00:00Z"));
  });

  it("subtracts 7 days for '7d'", () => {
    const result = analyticsService.calculatePeriodStart("7d", BASE);
    expect(result).toEqual(new Date("2026-02-22T12:00:00Z"));
  });

  it("subtracts 30 days for '30d'", () => {
    const result = analyticsService.calculatePeriodStart("30d", BASE);
    expect(result).toEqual(new Date("2026-01-30T12:00:00Z"));
  });

  it("subtracts 90 days for '90d'", () => {
    const result = analyticsService.calculatePeriodStart("90d", BASE);
    expect(result).toEqual(new Date("2025-12-01T12:00:00Z"));
  });
});
/** Records the parameters the typed SQL receives, without touching a database. */
function recordingDb() {
  const calls: unknown[][] = [];
  const db = {
    $queryRawTyped: (query: { values: readonly unknown[] }) => {
      calls.push([...query.values]);
      return Promise.resolve([]);
    },
  };

  return { calls, db: db as unknown as DbClient };
}

describe("analyticsService workspace scoping", () => {
  const WORKSPACE_ID = "018f2b3c-4d5e-7f60-8123-456789abcdef";

  it("forwards the workspace id, not a user id, to getTrends", async () => {
    const { calls, db } = recordingDb();

    await analyticsService.getTrends(db, { period: "7d" }, WORKSPACE_ID);

    expect(calls[0]?.[0]).toBe(WORKSPACE_ID);
    expect(calls[0]).toHaveLength(4);
  });

  it("forwards the workspace id and the custom window to getDashboardStats", async () => {
    const { calls, db } = recordingDb();
    const from = new Date("2026-02-01T00:00:00Z");
    const to = new Date("2026-02-11T00:00:00Z");

    await analyticsService.getDashboardStats(db, { from, period: "custom", to }, WORKSPACE_ID);

    const [workspaceId, currentStart, previousStart, currentEnd] = calls[0] ?? [];

    expect(workspaceId).toBe(WORKSPACE_ID);
    expect(currentStart).toEqual(from);
    expect(currentEnd).toEqual(to);
    // Same-length previous window, so the deltas compare like with like.
    expect(previousStart).toEqual(new Date("2026-01-22T00:00:00Z"));
  });

  it("never puts the previous window after the current one on a zero-length range", async () => {
    const { calls, db } = recordingDb();
    const at = new Date("2026-02-11T00:00:00Z");

    await analyticsService.getDashboardStats(
      db,
      { from: at, period: "custom", to: at },
      WORKSPACE_ID,
    );

    const [, currentStart, previousStart] = calls[0] ?? [];

    expect(previousStart).toEqual(currentStart);
  });
});

function emptyStats() {
  return {
    analysisStats: { failed: 0, new: 0, pending: 0, success: 0, total: 0 },
    highlights: { mostCritical: null, topPerformer: null },
    languages: [],
    overview: {
      avgScores: { complexity: 0, health: 0, onboarding: 0, security: 0, techDebt: 0 },
      complexityDelta: 0,
      criticalRepoCount: 0,
      docsCount: 0,
      healthDelta: 0,
      onboardingDelta: 0,
      repoCount: 0,
      securityDelta: 0,
      techDebtDelta: 0,
      totalLoc: 0,
    },
    recentActivity: [],
    risks: { busFactorRepos: 0, topCoupling: [], topHotspots: [] },
  };
}

const ACTIVITY_ID = "018f2b3c-4d5e-7f60-8123-456789abcd01";
const WORKSPACE = "018f2b3c-4d5e-7f60-8123-456789abcdef";

function statsDb(rows: unknown[]) {
  const calls: unknown[][] = [];
  const db = {
    $queryRawTyped: (query: { values: readonly unknown[] }) => {
      calls.push([...query.values]);
      return Promise.resolve(rows);
    },
  };

  return { calls, db: db as unknown as DbClient };
}

describe("analyticsService.getDashboardStats mapping", () => {
  it("returns the zeroed dashboard when the query yields no row", async () => {
    const { db } = statsDb([]);

    await expect(
      analyticsService.getDashboardStats(db, { period: "7d" }, WORKSPACE),
    ).resolves.toStrictEqual(emptyStats());
  });

  it("maps every column, rounds the averages and defaults the missing counters", async () => {
    const { db } = statsDb([
      {
        avgComplexity: 12.4,
        avgHealth: 80.5,
        avgOnboarding: 55.6,
        avgSecurity: 70.2,
        avgTechDebt: 9.5,
        bestRepo: { name: "best", score: 90 },
        busFactorRepos: 2,
        complexityDelta: 3,
        criticalRepoCount: 1,
        docCount: 4,
        failedCount: 5,
        healthDelta: 6,
        languages: [{ color: "#fff", name: "TypeScript", value: 10 }],
        newCount: 1,
        onboardingDelta: 7,
        pendingCount: 2,
        recentActivity: [
          {
            createdAt: new Date("2026-02-01T10:00:00Z"),
            id: ACTIVITY_ID,
            progress: 40,
            repoName: "repo",
            repoOwner: "acme",
            status: "DONE",
          },
        ],
        repoCount: 8,
        securityDelta: 9,
        successCount: 3,
        techDebtDelta: 10,
        topCoupling: [{ commits: 2, from_path: "a", repo_name: "repo", to_path: "b" }],
        topHotspots: [{ path: "src", repo_name: "repo", score: 0.9 }],
        totalCount: 11,
        totalLoc: 12_000,
        worstRepo: { name: "worst", score: 20 },
      },
    ]);

    const result = await analyticsService.getDashboardStats(db, { period: "7d" }, WORKSPACE);

    expect(result.analysisStats).toStrictEqual({
      failed: 5,
      new: 1,
      pending: 2,
      success: 3,
      total: 11,
    });
    expect(result.overview.avgScores).toStrictEqual({
      complexity: 12,
      health: 81,
      onboarding: 56,
      security: 70,
      techDebt: 10,
    });
    expect(result.overview).toMatchObject({
      complexityDelta: 3,
      criticalRepoCount: 1,
      docsCount: 4,
      healthDelta: 6,
      onboardingDelta: 7,
      repoCount: 8,
      securityDelta: 9,
      techDebtDelta: 10,
      totalLoc: 12_000,
    });
    expect(result.highlights).toStrictEqual({
      mostCritical: { name: "worst", score: 20 },
      topPerformer: { name: "best", score: 90 },
    });
    expect(result.languages).toStrictEqual([{ color: "#fff", name: "TypeScript", value: 10 }]);
    expect(result.risks).toStrictEqual({
      busFactorRepos: 2,
      topCoupling: [{ commits: 2, from_path: "a", repo_name: "repo", to_path: "b" }],
      topHotspots: [{ path: "src", repo_name: "repo", score: 0.9 }],
    });
    expect(result.recentActivity).toStrictEqual([
      {
        createdAt: new Date("2026-02-01T10:00:00Z"),
        id: ACTIVITY_ID,
        progress: 40,
        repoName: "repo",
        repoOwner: "acme",
        status: "DONE",
      },
    ]);
  });

  it("defaults every absent counter instead of emitting undefined", async () => {
    const { db } = statsDb([{ bestRepo: null, recentActivity: [], worstRepo: null }]);

    const result = await analyticsService.getDashboardStats(db, { period: "7d" }, WORKSPACE);

    expect(result).toStrictEqual(emptyStats());
  });

  it("uses the preset window instead of the supplied end date", async () => {
    const to = new Date("2020-01-01T00:00:00Z");
    const { calls, db } = statsDb([]);

    await analyticsService.getDashboardStats(db, { period: "7d", to }, WORKSPACE);

    const [workspaceId, currentStart, previousStart, currentEnd] = calls[0] ?? [];
    expect(workspaceId).toBe(WORKSPACE);
    expect(currentEnd).not.toEqual(to);
    expect((currentEnd as Date).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect((currentEnd as Date).getTime() - (currentStart as Date).getTime()).toBe(7 * 86_400_000);
    expect((currentStart as Date).getTime() - (previousStart as Date).getTime()).toBe(
      7 * 86_400_000,
    );
  });
});

describe("analyticsService.getTrends window and mapping", () => {
  it("ends at now, starts one day back and passes null when no repo is selected", async () => {
    const { calls, db } = statsDb([]);

    await analyticsService.getTrends(db, { period: "24h" }, WORKSPACE);

    const [workspaceId, start, end, repoId] = calls[0] ?? [];
    expect(workspaceId).toBe(WORKSPACE);
    expect(end).toBeInstanceOf(Date);
    expect((end as Date).getTime() - (start as Date).getTime()).toBe(86_400_000);
    expect(repoId).toBeNull();
  });

  it("forwards the selected repo id", async () => {
    const { calls, db } = statsDb([]);

    await analyticsService.getTrends(
      db,
      { period: "7d", repoId: "018f2b3c-4d5e-7f60-8123-456789abcdea" },
      WORKSPACE,
    );

    expect(calls[0]?.[3]).toBe("018f2b3c-4d5e-7f60-8123-456789abcdea");
  });

  it("falls back to a 30-day custom window when only the end is supplied", async () => {
    const to = new Date("2026-02-11T00:00:00Z");
    const { calls, db } = statsDb([]);

    await analyticsService.getTrends(db, { period: "custom", to }, WORKSPACE);

    const [, start, end] = calls[0] ?? [];
    expect(end).toEqual(to);
    expect(start).toEqual(new Date("2026-01-12T00:00:00Z"));
  });

  it("maps each trend row and defaults the missing scores", async () => {
    const { db } = statsDb([
      {
        complexity: 1.4,
        dateKey: new Date("2026-02-01T00:00:00Z"),
        health: null,
        onboarding: null,
        security: 2,
        techDebt: null,
      },
    ]);

    const result = await analyticsService.getTrends(db, { period: "7d" }, WORKSPACE);

    expect(result).toStrictEqual([
      {
        complexity: 1.4,
        date: expect.any(String),
        fullDate: "2026-02-01",
        health: 0,
        onboarding: 0,
        security: 2,
        techDebt: 0,
      },
    ]);
  });
});
