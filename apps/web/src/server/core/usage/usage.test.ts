import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

import {
  periodStartOf,
  recordAnalysisUsage,
  recordCacheHitUsage,
  releaseAnalysisUsage,
  releaseUsage,
  reserveUsage,
  settleUsage,
} from "./usage";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const MODEL = "gemini-3.5-flash-lite";
const JANUARY = new Date("2026-01-15T10:00:00.000Z");
const FEBRUARY = new Date("2026-02-02T10:00:00.000Z");

type EventRow = {
  analysisId?: null | string;
  costCents: bigint;
  id: string;
  idempotencyKey: string;
  inputTokens: number;
  kind: string;
  model?: null | string;
  occurredAt: Date;
};

type RollupRow = {
  aiTokensUsed: number;
  analysesCount: number;
  costCents: bigint;
};

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields", {
    clientVersion: Prisma.prismaVersion.client,
    code: "P2002",
  });
}

type CapturedStatement = { sql: string; values: unknown[] };

// The generated typed query carries the statement text and its positional values, so the fake keeps
// both and the assertions below still cover the SQL, not only the parameters.
function captureStatement(query: { sql: string; values: readonly unknown[] }): CapturedStatement {
  return { sql: query.sql, values: [...query.values] };
}

function statementAt(statements: CapturedStatement[], index: number): CapturedStatement {
  const statement = statements[index];

  if (statement == null) {
    throw new Error(`expected a captured statement at index ${index}`);
  }

  return statement;
}

function createFakeDb() {
  const events = new Map<string, EventRow>();
  const rollups = new Map<string, RollupRow>();
  const statements: CapturedStatement[] = [];
  let eventCount = 0;

  // Mirrors the single INSERT … ON CONFLICT in `prisma/sql/upsertWorkspaceUsage.sql`: both branches
  // clamp at zero. The SQL text is asserted here, the semantics in the integration suite.
  const queryRawTyped = vi.fn(
    async (query: { sql: string; values: readonly unknown[] }): Promise<unknown[]> => {
      statements.push(captureStatement(query));

      const [workspaceId, periodStart, tokens, analyses, costCents] = query.values as [
        string,
        string,
        number,
        number,
        bigint,
      ];
      const key = `${workspaceId}:${new Date(`${periodStart}T00:00:00.000Z`).toISOString()}`;
      const existing = rollups.get(key);

      if (existing == null) {
        rollups.set(key, {
          aiTokensUsed: Math.max(0, tokens),
          analysesCount: analyses,
          costCents: costCents > BigInt(0) ? costCents : BigInt(0),
        });

        return [];
      }

      existing.aiTokensUsed = Math.max(0, existing.aiTokensUsed + tokens);
      existing.analysesCount += analyses;
      const total = existing.costCents + costCents;
      existing.costCents = total > BigInt(0) ? total : BigInt(0);

      return [];
    },
  );

  const db = {
    $queryRawTyped: queryRawTyped,
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
    usageEvent: {
      create: vi.fn(async ({ data }: { data: Omit<EventRow, "id"> }) => {
        if (events.has(data.idempotencyKey)) {
          throw uniqueViolation();
        }

        eventCount += 1;
        const row = { ...data, id: `ue_${eventCount}` };
        events.set(data.idempotencyKey, row);

        return row;
      }),
      findUnique: vi.fn(
        async ({ where }: { where: { idempotencyKey: string } }) =>
          events.get(where.idempotencyKey) ?? null,
      ),
    },
  };

  return { db: db as unknown as DbClient, events, rollups, statements };
}

function rollupFor(rollups: Map<string, RollupRow>, at: Date): RollupRow | undefined {
  return rollups.get(`${WORKSPACE_ID}:${periodStartOf(at).toISOString()}`);
}

function createFailingDb(error: unknown) {
  const db = {
    $queryRawTyped: vi.fn(),
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
    usageEvent: {
      create: vi.fn().mockRejectedValue(error),
      findUnique: vi.fn().mockResolvedValue(null),
    },
  };

  return {
    db: db as unknown as DbClient,
    findUnique: db.usageEvent.findUnique,
    queryRaw: db.$queryRawTyped,
  };
}

describe("reserve and settle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reserves the estimate before the call", async () => {
    const fake = createFakeDb();

    const reservation = await reserveUsage(fake.db, {
      analysisId: "analysis_1",
      estimatedTokens: 1200,
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });

    expect(reservation.reservedTokens).toBe(1200);
    expect(fake.events.get("call-1")?.kind).toBe("RESERVE");
    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(1200);
  });

  it("settles the fact and releases the unused reservation", async () => {
    const fake = createFakeDb();

    await reserveUsage(fake.db, {
      estimatedTokens: 1200,
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    const settled = await settleUsage(fake.db, {
      idempotencyKey: "call-1",
      model: MODEL,
      now: JANUARY,
      provider: "google",
      usage: { cachedInputTokens: 100, inputTokens: 500, outputTokens: 100 },
      workspaceId: WORKSPACE_ID,
    });

    expect(settled.tokens).toBe(700);
    expect(settled.releasedTokens).toBe(500);
    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(700);
    // A 500-input-token call is worth a fraction of a cent, and rounding must not inflate it.
    expect(rollupFor(fake.rollups, JANUARY)?.costCents).toBe(BigInt(0));
  });

  it("charges whole cents once a call costs more than one", async () => {
    const fake = createFakeDb();

    await reserveUsage(fake.db, {
      estimatedTokens: 1200,
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    const settled = await settleUsage(fake.db, {
      idempotencyKey: "call-1",
      model: MODEL,
      now: JANUARY,
      provider: "google",
      usage: { cachedInputTokens: 0, inputTokens: 1_000_000, outputTokens: 0 },
      workspaceId: WORKSPACE_ID,
    });

    // 7.5 cents at the input rate, rounded to the nearest cent instead of up.
    expect(settled.costCents).toBe(BigInt(8));
    expect(rollupFor(fake.rollups, JANUARY)?.costCents).toBe(BigInt(8));
  });

  it("does not double count a duplicate reservation", async () => {
    const fake = createFakeDb();

    await reserveUsage(fake.db, {
      estimatedTokens: 1000,
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    const duplicate = await reserveUsage(fake.db, {
      estimatedTokens: 1000,
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });

    expect(duplicate.reservedTokens).toBe(1000);
    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(1000);
    expect(fake.events.size).toBe(1);
  });

  it("does not double count a duplicate settlement", async () => {
    const fake = createFakeDb();
    const usage = { cachedInputTokens: 0, inputTokens: 400, outputTokens: 100 };

    await reserveUsage(fake.db, {
      estimatedTokens: 1000,
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    await settleUsage(fake.db, {
      idempotencyKey: "call-1",
      model: MODEL,
      now: JANUARY,
      provider: "google",
      usage,
      workspaceId: WORKSPACE_ID,
    });
    const duplicate = await settleUsage(fake.db, {
      idempotencyKey: "call-1",
      model: MODEL,
      now: JANUARY,
      provider: "google",
      usage,
      workspaceId: WORKSPACE_ID,
    });

    expect(duplicate.tokens).toBe(0);
    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(500);
  });

  it("releases a failed call without a stuck reservation", async () => {
    const fake = createFakeDb();

    await reserveUsage(fake.db, {
      estimatedTokens: 900,
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    await releaseUsage(fake.db, {
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });

    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(0);
    expect(fake.events.get("call-1:release")?.kind).toBe("SETTLE");
  });

  it("writes the rollup with one clamped statement per event", async () => {
    const fake = createFakeDb();

    await reserveUsage(fake.db, {
      estimatedTokens: 900,
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    await releaseUsage(fake.db, {
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });

    // One statement per event, not an upsert followed by a clamp UPDATE.
    expect(fake.statements).toHaveLength(2);
    const reserve = statementAt(fake.statements, 0);
    const release = statementAt(fake.statements, 1);

    // Both paths clamp: the insert at zero, the conflict branch on the running total.
    expect(reserve.sql).toContain("GREATEST(0, $3::int)");
    expect(reserve.sql).toContain("GREATEST(0, $5::bigint)");
    expect(reserve.sql).toContain(
      '"ai_tokens_used" = GREATEST(0, "workspace_usage"."ai_tokens_used" + $3::int)',
    );
    expect(reserve.sql).toContain(
      '"cost_cents" = GREATEST(0, "workspace_usage"."cost_cents" + $5::bigint)',
    );
    // The regression this guards: `EXCLUDED."ai_tokens_used"` is already GREATEST(0, …), so a
    // negative release would be added as 0 and never come off the total.
    expect(reserve.sql).not.toContain('EXCLUDED."ai_tokens_used"');
    expect(release.sql).toBe(reserve.sql);

    expect(reserve.values).toEqual([WORKSPACE_ID, "2026-01-01", 900, 0, BigInt(0)]);
    expect(release.values).toEqual([WORKSPACE_ID, "2026-01-01", -900, 0, BigInt(0)]);
    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(0);
  });

  it("keeps separate rollups per calendar month", async () => {
    const fake = createFakeDb();

    await reserveUsage(fake.db, {
      estimatedTokens: 100,
      idempotencyKey: "period-jan",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    await reserveUsage(fake.db, {
      estimatedTokens: 200,
      idempotencyKey: "period-feb",
      now: FEBRUARY,
      workspaceId: WORKSPACE_ID,
    });

    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(100);
    expect(rollupFor(fake.rollups, FEBRUARY)?.aiTokensUsed).toBe(200);
  });
});

describe("cache hits and analyses", () => {
  it("records a zero-cost event for a cached analysis without touching the quota", async () => {
    const fake = createFakeDb();

    await recordCacheHitUsage(fake.db, {
      analysisId: "analysis_1",
      idempotencyKey: "cache:repo:sha",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });

    const event = fake.events.get("cache:repo:sha");

    expect(event?.kind).toBe("CACHE_HIT");
    expect(event?.costCents).toBe(BigInt(0));
    expect(event?.inputTokens).toBe(0);
    expect(fake.rollups.size).toBe(0);
  });

  it("consumes one quota unit for a fresh analysis", async () => {
    const fake = createFakeDb();

    await recordAnalysisUsage(fake.db, {
      analysisId: "analysis_1",
      idempotencyKey: "analysis:1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    await recordAnalysisUsage(fake.db, {
      analysisId: "analysis_1",
      idempotencyKey: "analysis:1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });

    expect(rollupFor(fake.rollups, JANUARY)?.analysesCount).toBe(1);
  });
});

describe("releasing an analysis", () => {
  it("writes an ANALYSIS_RELEASE event and returns the quota unit", async () => {
    const fake = createFakeDb();

    await recordAnalysisUsage(fake.db, {
      analysisId: "analysis_1",
      idempotencyKey: "analysis:1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    await releaseAnalysisUsage(fake.db, {
      idempotencyKey: "analysis:1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });

    const event = fake.events.get("analysis:1:release");

    // breaks when: the `:release` suffix or the ANALYSIS_RELEASE kind changes, or the counter moves up.
    expect(event?.kind).toBe("ANALYSIS_RELEASE");
    expect(event?.analysisId).toBeNull();
    expect(event?.costCents).toBe(BigInt(0));
    expect(event?.inputTokens).toBe(0);
    expect(rollupFor(fake.rollups, JANUARY)?.analysesCount).toBe(0);
  });

  it("keeps the analysis id on the release event when one is given", async () => {
    const fake = createFakeDb();

    await releaseAnalysisUsage(fake.db, {
      analysisId: "analysis_9",
      idempotencyKey: "analysis:9",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });

    expect(fake.events.get("analysis:9:release")?.analysisId).toBe("analysis_9");
    expect(rollupFor(fake.rollups, JANUARY)?.analysesCount).toBe(-1);
  });

  it("does not write or decrement twice when the release already exists", async () => {
    const fake = createFakeDb();

    await recordAnalysisUsage(fake.db, {
      analysisId: "analysis_1",
      idempotencyKey: "analysis:1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    await releaseAnalysisUsage(fake.db, {
      idempotencyKey: "analysis:1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    await releaseAnalysisUsage(fake.db, {
      idempotencyKey: "analysis:1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });

    // breaks when: the duplicate release still runs the rollup statement.
    expect(fake.events.size).toBe(2);
    expect(fake.statements).toHaveLength(2);
    expect(rollupFor(fake.rollups, JANUARY)?.analysesCount).toBe(0);
  });
});

describe("usage transaction failures", () => {
  const RESERVE = {
    estimatedTokens: 100,
    idempotencyKey: "call-1",
    now: JANUARY,
    workspaceId: WORKSPACE_ID,
  };

  it("rethrows a plain error from the transaction", async () => {
    const failing = createFailingDb(new Error("connection reset"));

    await expect(reserveUsage(failing.db, RESERVE)).rejects.toThrow(/connection reset/);
    expect(failing.queryRaw).not.toHaveBeenCalled();
  });

  it("rethrows a Prisma error whose code is not P2002", async () => {
    // breaks when: the guard drops the code check and treats every Prisma error as a duplicate.
    const foreignKey = new Prisma.PrismaClientKnownRequestError("Foreign key constraint failed", {
      clientVersion: Prisma.prismaVersion.client,
      code: "P2003",
    });
    const failing = createFailingDb(foreignKey);

    await expect(reserveUsage(failing.db, RESERVE)).rejects.toThrow(
      /Foreign key constraint failed/,
    );
    expect(failing.findUnique).not.toHaveBeenCalled();
  });

  it("rethrows a P2002-shaped object that is not a Prisma error", async () => {
    // breaks when: the guard matches on `code` alone instead of `instanceof PrismaClientKnownRequestError`.
    const shaped = Object.assign(new Error("unique constraint"), { code: "P2002" });
    const failing = createFailingDb(shaped);

    await expect(reserveUsage(failing.db, RESERVE)).rejects.toThrow(/unique constraint/);
    expect(failing.findUnique).not.toHaveBeenCalled();
  });
});

describe("defaults, missing reservations, and boundaries", () => {
  type DefaultClockCase = {
    eventKey: (key: string) => string;
    name: string;
    run: (db: DbClient, key: string) => Promise<unknown>;
    seedReservation: boolean;
  };

  const KEY = "call-1";

  const DEFAULT_CLOCK_CASES: DefaultClockCase[] = [
    {
      eventKey: (key) => key,
      name: "reserveUsage",
      run: (db, key) =>
        reserveUsage(db, { estimatedTokens: 50, idempotencyKey: key, workspaceId: WORKSPACE_ID }),
      seedReservation: false,
    },
    {
      eventKey: (key) => `${key}:settle`,
      name: "settleUsage",
      run: (db, key) =>
        settleUsage(db, {
          idempotencyKey: key,
          model: MODEL,
          provider: "google",
          usage: { cachedInputTokens: 0, inputTokens: 300, outputTokens: 100 },
          workspaceId: WORKSPACE_ID,
        }),
      seedReservation: true,
    },
    {
      eventKey: (key) => `${key}:release`,
      name: "releaseUsage",
      run: (db, key) => releaseUsage(db, { idempotencyKey: key, workspaceId: WORKSPACE_ID }),
      seedReservation: true,
    },
    {
      eventKey: (key) => key,
      name: "recordCacheHitUsage",
      run: (db, key) => recordCacheHitUsage(db, { idempotencyKey: key, workspaceId: WORKSPACE_ID }),
      seedReservation: false,
    },
    {
      eventKey: (key) => key,
      name: "recordAnalysisUsage",
      run: (db, key) => recordAnalysisUsage(db, { idempotencyKey: key, workspaceId: WORKSPACE_ID }),
      seedReservation: false,
    },
    {
      eventKey: (key) => `${key}:release`,
      name: "releaseAnalysisUsage",
      run: (db, key) =>
        releaseAnalysisUsage(db, { idempotencyKey: key, workspaceId: WORKSPACE_ID }),
      seedReservation: false,
    },
  ];

  beforeEach(() => {
    vi.useFakeTimers({ now: JANUARY });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // breaks when: an entrypoint ignores the clock fallback, or defaults a missing analysis id to
  // anything other than null.
  it.each(DEFAULT_CLOCK_CASES)(
    "$name stamps the current clock and a null analysis id when omitted",
    async (testCase) => {
      const fake = createFakeDb();

      if (testCase.seedReservation) {
        await reserveUsage(fake.db, {
          estimatedTokens: 1000,
          idempotencyKey: KEY,
          workspaceId: WORKSPACE_ID,
        });
      }

      await testCase.run(fake.db, KEY);

      const event = fake.events.get(testCase.eventKey(KEY));
      expect(event?.occurredAt).toEqual(JANUARY);
      expect(event?.analysisId).toBeNull();
    },
  );

  it("settles against a reservation that does not exist", async () => {
    const fake = createFakeDb();

    // breaks when: a missing reservation is treated as an error or as a negative release.
    const settled = await settleUsage(fake.db, {
      idempotencyKey: "never-reserved",
      model: MODEL,
      now: JANUARY,
      provider: "google",
      usage: { cachedInputTokens: 0, inputTokens: 300, outputTokens: 100 },
      workspaceId: WORKSPACE_ID,
    });

    expect(settled).toEqual({ costCents: BigInt(0), releasedTokens: 0, tokens: 400 });
    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(400);
  });

  it("releases nothing when there is no reservation to release", async () => {
    const fake = createFakeDb();

    // breaks when: the missing-row fallback stops at `undefined` and `-undefined` turns into NaN.
    await releaseUsage(fake.db, {
      idempotencyKey: "never-reserved",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });

    const release = statementAt(fake.statements, 0);
    expect(Math.abs(Number(release.values[2]))).toBe(0);
    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(0);
  });

  it.each([0, -25])("clamps a %i-token estimate to a zero reservation", async (estimate) => {
    const fake = createFakeDb();

    const reservation = await reserveUsage(fake.db, {
      estimatedTokens: estimate,
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });

    expect(reservation.reservedTokens).toBe(0);
    expect(fake.events.get("call-1")?.inputTokens).toBe(0);
    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(0);
  });

  it("records a zero-token settlement without moving the rollup", async () => {
    const fake = createFakeDb();

    const settled = await settleUsage(fake.db, {
      idempotencyKey: "call-1",
      model: MODEL,
      now: JANUARY,
      provider: "google",
      usage: { cachedInputTokens: 0, inputTokens: 0, outputTokens: 0 },
      workspaceId: WORKSPACE_ID,
    });

    expect(settled).toEqual({ costCents: BigInt(0), releasedTokens: 0, tokens: 0 });
    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(0);
  });

  it("releases nothing when the fact costs more than the estimate", async () => {
    const fake = createFakeDb();

    await reserveUsage(fake.db, {
      estimatedTokens: 100,
      idempotencyKey: "call-1",
      now: JANUARY,
      workspaceId: WORKSPACE_ID,
    });
    const settled = await settleUsage(fake.db, {
      idempotencyKey: "call-1",
      model: MODEL,
      now: JANUARY,
      provider: "google",
      usage: { cachedInputTokens: 0, inputTokens: 600, outputTokens: 100 },
      workspaceId: WORKSPACE_ID,
    });

    // breaks when: the release is `reservedTokens - tokens` instead of `max(0, …)`; it would go negative.
    expect(settled.releasedTokens).toBe(0);
    expect(settled.tokens).toBe(700);
    expect(rollupFor(fake.rollups, JANUARY)?.aiTokensUsed).toBe(700);
  });

  it("assigns a reservation to the UTC calendar month of its own clock", async () => {
    const fake = createFakeDb();

    // breaks when: the period comes from the caller's clock zone or from the last day of the month.
    await reserveUsage(fake.db, {
      estimatedTokens: 10,
      idempotencyKey: "end-of-january",
      now: new Date("2026-01-31T23:59:59.999Z"),
      workspaceId: WORKSPACE_ID,
    });
    await reserveUsage(fake.db, {
      estimatedTokens: 20,
      idempotencyKey: "start-of-month",
      now: new Date("2026-02-01T00:00:00.000Z"),
      workspaceId: WORKSPACE_ID,
    });

    expect(fake.statements.map((statement) => statement.values[1])).toEqual([
      "2026-01-01",
      "2026-02-01",
    ]);
  });
});
