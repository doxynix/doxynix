import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appLogger: { info: vi.fn() },
  deleteAnalyses: vi.fn(),
  deletePullRequestAnalyses: vi.fn(),
  findAnalyses: vi.fn(),
  findEntitlements: vi.fn(),
  findPullRequestAnalyses: vi.fn(),
}));

vi.mock("@trigger.dev/sdk", () => ({
  queue: (config: unknown) => config,
  schedules: { task: (config: unknown) => config },
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/db", () => ({
  prisma: {
    analysis: { deleteMany: mocks.deleteAnalyses, findMany: mocks.findAnalyses },
    pullRequestAnalysis: {
      deleteMany: mocks.deletePullRequestAnalyses,
      findMany: mocks.findPullRequestAnalyses,
    },
    workspaceEntitlement: { findMany: mocks.findEntitlements },
  },
}));

import { historyRetentionTask } from "./history-retention.task";

const NOW = new Date("2026-11-30T03:45:00.000Z");
const THIRTY_DAYS_AGO = new Date("2026-10-31T03:45:00.000Z");
const NINETY_DAYS_AGO = new Date("2026-09-01T03:45:00.000Z");
const WORKSPACE_ID = "018f0000-0000-7000-8000-0000000000ee";
const OTHER_WORKSPACE_ID = "018f0000-0000-7000-8000-0000000000ef";

type Summary = {
  analyses: number;
  pullRequestAnalyses: number;
  workspaces: number;
};

type SchedulePayload = { timestamp: Date };

type ScheduleShape = {
  cron: string;
  id: string;
  machine: { preset: string };
  maxDuration: number;
  run: (payload: SchedulePayload) => Promise<Summary>;
};

const task = historyRetentionTask as unknown as ScheduleShape;
const PAYLOAD: SchedulePayload = { timestamp: NOW };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findAnalyses.mockResolvedValue([]);
  mocks.findPullRequestAnalyses.mockResolvedValue([]);
  mocks.deleteAnalyses.mockResolvedValue({ count: 0 });
  mocks.deletePullRequestAnalyses.mockResolvedValue({ count: 0 });
});

describe("historyRetention schedule", () => {
  it("registers the daily 03:45 cron on the micro machine", () => {
    // breaks when: the retention run moves off its quiet-hour slot or changes machine size.
    expect(task.id).toBe("history-retention");
    expect(task.cron).toBe("45 3 * * *");
    expect(task.machine).toEqual({ preset: "micro" });
    expect(task.maxDuration).toBe(900);
  });

  it("looks up only workspaces that have a finite history window", async () => {
    // breaks when: the filter drops and unlimited-history workspaces start being purged.
    mocks.findEntitlements.mockResolvedValue([{ historyDays: 30, workspaceId: WORKSPACE_ID }]);

    await task.run(PAYLOAD);

    expect(mocks.findEntitlements).toHaveBeenCalledWith({
      select: { historyDays: true, workspaceId: true },
      where: { historyDays: { not: null } },
    });
  });

  it("targets analyses older than the workspace's own cutoff", async () => {
    // breaks when: the cutoff stops being derived from payload.timestamp and historyDays.
    mocks.findEntitlements.mockResolvedValue([{ historyDays: 30, workspaceId: WORKSPACE_ID }]);

    await task.run(PAYLOAD);

    expect(mocks.findAnalyses).toHaveBeenCalledWith({
      select: { id: true },
      take: 500,
      where: { createdAt: { lt: THIRTY_DAYS_AGO }, repo: { workspaceId: WORKSPACE_ID } },
    });
  });

  it("targets pull request analyses older than the workspace's own cutoff", async () => {
    // breaks when: the PR history uses a different cutoff than the repository history.
    mocks.findEntitlements.mockResolvedValue([{ historyDays: 30, workspaceId: WORKSPACE_ID }]);

    await task.run(PAYLOAD);

    expect(mocks.findPullRequestAnalyses).toHaveBeenCalledWith({
      select: { id: true },
      take: 500,
      where: { createdAt: { lt: THIRTY_DAYS_AGO }, repo: { workspaceId: WORKSPACE_ID } },
    });
  });

  it("deletes exactly the expired rows it selected and returns their counts", async () => {
    mocks.findEntitlements.mockResolvedValue([{ historyDays: 30, workspaceId: WORKSPACE_ID }]);
    mocks.findAnalyses.mockResolvedValue([{ id: "analysis-1" }, { id: "analysis-2" }]);
    mocks.findPullRequestAnalyses.mockResolvedValue([{ id: "pr-analysis-1" }]);
    mocks.deleteAnalyses.mockResolvedValue({ count: 2 });
    mocks.deletePullRequestAnalyses.mockResolvedValue({ count: 1 });

    await expect(task.run(PAYLOAD)).resolves.toStrictEqual({
      analyses: 2,
      pullRequestAnalyses: 1,
      workspaces: 1,
    });

    expect(mocks.deleteAnalyses).toHaveBeenCalledWith({
      where: { id: { in: ["analysis-1", "analysis-2"] } },
    });
    expect(mocks.deletePullRequestAnalyses).toHaveBeenCalledWith({
      where: { id: { in: ["pr-analysis-1"] } },
    });
  });

  it("applies each workspace's own history window", async () => {
    // breaks when: one cutoff is reused across every entitled workspace.
    mocks.findEntitlements.mockResolvedValue([
      { historyDays: 30, workspaceId: WORKSPACE_ID },
      { historyDays: 90, workspaceId: OTHER_WORKSPACE_ID },
    ]);
    mocks.findAnalyses.mockResolvedValue([]);

    await task.run(PAYLOAD);

    expect(mocks.findAnalyses.mock.calls.map(([args]) => args.where)).toStrictEqual([
      { createdAt: { lt: THIRTY_DAYS_AGO }, repo: { workspaceId: WORKSPACE_ID } },
      { createdAt: { lt: NINETY_DAYS_AGO }, repo: { workspaceId: OTHER_WORKSPACE_ID } },
    ]);
  });

  it("skips a history window of zero or no window at all", async () => {
    // breaks when: a non-positive window reads as "delete everything" and drains the whole tenant.
    mocks.findEntitlements.mockResolvedValue([
      { historyDays: 0, workspaceId: WORKSPACE_ID },
      { historyDays: null, workspaceId: OTHER_WORKSPACE_ID },
    ]);

    await expect(task.run(PAYLOAD)).resolves.toStrictEqual({
      analyses: 0,
      pullRequestAnalyses: 0,
      workspaces: 0,
    });

    expect(mocks.findAnalyses).not.toHaveBeenCalled();
    expect(mocks.findPullRequestAnalyses).not.toHaveBeenCalled();
  });

  it("logs the returned summary", async () => {
    mocks.findEntitlements.mockResolvedValue([{ historyDays: 30, workspaceId: WORKSPACE_ID }]);
    mocks.findAnalyses.mockResolvedValue([{ id: "analysis-1" }]);
    mocks.deleteAnalyses.mockResolvedValue({ count: 1 });

    await task.run(PAYLOAD);

    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      analyses: 1,
      msg: "History retention completed.",
      pullRequestAnalyses: 0,
      workspaces: 1,
    });
  });

  it("propagates a DB failure so the schedule records it", async () => {
    // breaks when: the task swallows the error and reports a completed run.
    mocks.findEntitlements.mockRejectedValue(new Error("database unavailable"));

    await expect(task.run(PAYLOAD)).rejects.toThrow("database unavailable");

    expect(mocks.appLogger.info).not.toHaveBeenCalled();
  });
});
