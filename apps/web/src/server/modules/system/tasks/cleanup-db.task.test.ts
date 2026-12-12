import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appLogger: { error: vi.fn(), info: vi.fn() },
  deleteSessions: vi.fn(),
  deleteTokens: vi.fn(),
  deleteWebhooks: vi.fn(),
  purgeBillingPayloads: vi.fn(),
}));

vi.mock("@trigger.dev/sdk", () => ({
  queue: (config: unknown) => config,
  schedules: { task: (config: unknown) => config },
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/db", () => ({
  prisma: {
    billingEvent: { updateMany: mocks.purgeBillingPayloads },
    session: { deleteMany: mocks.deleteSessions },
    verification: { deleteMany: mocks.deleteTokens },
    webhookDelivery: { deleteMany: mocks.deleteWebhooks },
  },
}));

import { dailyDatabaseMaintenance } from "./cleanup-db.task";

const NOW = new Date("2026-11-30T03:00:00.000Z");
const FOURTEEN_DAYS_AGO = new Date("2026-11-16T03:00:00.000Z");
const NINETY_DAYS_AGO = new Date("2026-09-01T03:00:00.000Z");

type CleanupSummary = {
  deletedSessions: number;
  deletedTokens: number;
  deletedWebhooks: number;
  purgedBillingPayloads: number;
  success: boolean;
};

type SchedulePayload = { timestamp: Date };

type ScheduleShape = {
  cron: string;
  id: string;
  machine: { preset: string };
  maxDuration: number;
  run: (payload: SchedulePayload) => Promise<CleanupSummary>;
};

const task = dailyDatabaseMaintenance as unknown as ScheduleShape;
const PAYLOAD: SchedulePayload = { timestamp: NOW };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  mocks.deleteTokens.mockResolvedValue({ count: 3 });
  mocks.deleteSessions.mockResolvedValue({ count: 5 });
  mocks.deleteWebhooks.mockResolvedValue({ count: 2 });
  mocks.purgeBillingPayloads.mockResolvedValue({ count: 4 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("dailyDatabaseMaintenance schedule", () => {
  it("registers the daily 03:00 cron on the micro machine", () => {
    // breaks when: the maintenance run moves out of the quiet-hour slot or its machine changes.
    expect(task.id).toBe("daily-database-maintenance");
    expect(task.cron).toBe("0 3 * * *");
    expect(task.machine).toEqual({ preset: "micro" });
    expect(task.maxDuration).toBe(300);
  });

  it("logs the scheduled timestamp before deleting anything", async () => {
    await task.run(PAYLOAD);

    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      msg: "Starting global database maintenance...",
      timestamp: NOW,
    });
  });

  it("deletes only verification tokens that already expired", async () => {
    // breaks when: the cutoff shifts, or lt becomes lte and a live token is deleted.
    await task.run(PAYLOAD);

    expect(mocks.deleteTokens).toHaveBeenCalledWith({ where: { expiresAt: { lt: NOW } } });
  });

  it("deletes only sessions that already expired", async () => {
    // breaks when: the cutoff shifts, or lt becomes lte and a live session is deleted.
    await task.run(PAYLOAD);

    expect(mocks.deleteSessions).toHaveBeenCalledWith({ where: { expiresAt: { lt: NOW } } });
  });

  it("deletes webhook deliveries older than fourteen days", async () => {
    // breaks when: the retention window drifts off 14 days, or the comparison stops being strict.
    await task.run(PAYLOAD);

    expect(mocks.deleteWebhooks).toHaveBeenCalledWith({
      where: { createdAt: { lt: FOURTEEN_DAYS_AGO } },
    });
  });

  it("purges billing payloads older than ninety days without deleting the event row", async () => {
    // breaks when: the purge starts deleting rows instead of nulling the PII-bearing payload.
    await task.run(PAYLOAD);

    expect(mocks.purgeBillingPayloads).toHaveBeenCalledWith({
      data: { payload: Prisma.DbNull },
      where: {
        payload: { not: Prisma.DbNull },
        receivedAt: { lt: NINETY_DAYS_AGO },
      },
    });
  });

  it("returns the deletion counts and the purged payload count", async () => {
    await expect(task.run(PAYLOAD)).resolves.toStrictEqual({
      deletedSessions: 5,
      deletedTokens: 3,
      deletedWebhooks: 2,
      purgedBillingPayloads: 4,
      success: true,
    });
  });

  it("logs the completed run with every count", async () => {
    await task.run(PAYLOAD);

    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      deletedSessionsCount: 5,
      deletedTokensCount: 3,
      deletedWebhookLogsCount: 2,
      msg: "Database cleanup completed successfully.",
      purgedBillingPayloads: 4,
    });
  });

  it("logs a DB failure and rethrows so the schedule records a failed run", async () => {
    // breaks when: the catch reports success after the first delete failed.
    const failure = new Error("database unavailable");
    mocks.deleteTokens.mockRejectedValue(failure);

    await expect(task.run(PAYLOAD)).rejects.toThrow("database unavailable");

    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      error: "database unavailable",
      msg: "Failed to execute database cleanup task",
    });
    expect(mocks.deleteSessions).not.toHaveBeenCalled();
  });

  it("stringifies a non-Error rejection in the failure log", async () => {
    mocks.deleteTokens.mockRejectedValue("connection reset");

    await expect(task.run(PAYLOAD)).rejects.toBe("connection reset");

    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      error: "connection reset",
      msg: "Failed to execute database cleanup task",
    });
  });
});
