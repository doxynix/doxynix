import { getBillingUsageDays } from "@prisma/client/sql";
import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/core/db";

import { cleanupDatabase, createTestUser } from "../helpers";

const PERIOD_START = new Date("2026-11-01T00:00:00.000Z");
const PERIOD_END = new Date("2026-12-01T00:00:00.000Z");

async function runUsageDaysUnderTimeZone(workspaceId: string, timeZone: string) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SET LOCAL TimeZone = '${timeZone}'`);
    return tx.$queryRawTyped(getBillingUsageDays(workspaceId, PERIOD_START, PERIOD_END));
  });
}

async function seedEvent(
  workspaceId: string,
  idempotencyKey: string,
  kind: "ANALYSIS" | "SETTLE",
  occurredAt: Date,
  tokens = 0,
) {
  await prisma.usageEvent.create({
    data: {
      idempotencyKey,
      inputTokens: tokens,
      kind,
      occurredAt,
      workspaceId,
    },
  });
}

describe("getBillingUsageDays time zone handling", () => {
  beforeEach(cleanupDatabase);

  it("returns identical rows under every session TimeZone", async () => {
    const { workspace } = await createTestUser("UsageDaysTimeZone");

    // In-window rows at both UTC edges plus rows just outside them. A session-zone shift in the
    // bounds drops the in-window rows under Tokyo and pulls the outside rows in under Los Angeles.
    await seedEvent(workspace.id, "in-start", "ANALYSIS", new Date("2026-11-01T00:30:00.000Z"));
    await seedEvent(workspace.id, "in-end", "SETTLE", new Date("2026-11-30T23:30:00.000Z"), 120);
    await seedEvent(workspace.id, "before-start", "ANALYSIS", new Date("2026-10-31T20:00:00.000Z"));
    await seedEvent(workspace.id, "after-end", "SETTLE", new Date("2026-12-01T03:00:00.000Z"), 999);

    const utc = await runUsageDaysUnderTimeZone(workspace.id, "UTC");
    const tokyo = await runUsageDaysUnderTimeZone(workspace.id, "Asia/Tokyo");
    const losAngeles = await runUsageDaysUnderTimeZone(workspace.id, "America/Los_Angeles");

    expect(tokyo).toEqual(utc);
    expect(losAngeles).toEqual(utc);
    expect(utc).toEqual([
      { analyses: 1, date: "2026-11-01", tokens: 0 },
      { analyses: 0, date: "2026-11-30", tokens: 120 },
    ]);
  });
});
