import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

import { proPlan } from "./billing.catalog";
import { changeSeats, previewPlanChange } from "./billing.plan-changes";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const REQUEST_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";
const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5f";

const stripeMock = vi.hoisted(() => ({
  invoices: { createPreview: vi.fn() },
  subscriptions: { update: vi.fn() },
}));

vi.mock("@/server/core/billing/stripe-client", () => ({
  getStripeClient: () => stripeMock,
  providerEnvironment: () => "test",
}));

type OperationRow = {
  errorCode: null | string;
  id: string;
  requestHash: string;
  resultJson: unknown;
  status: string;
  externalObjectId: null | string;
};

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields", {
    clientVersion: Prisma.prismaVersion.client,
    code: "P2002",
  });
}

function mirror(overrides: Record<string, unknown> = {}) {
  return {
    currency: "usd",
    externalPriceId: proPlan().priceId,
    externalStatus: "active",
    externalSubscriptionId: "sub_1",
    externalSubscriptionItemId: "si_1",
    quantity: 2,
    ...overrides,
  };
}

function createFakeDb(
  options: {
    entitlementState?: string;
    lock?: boolean;
    members?: number;
    mirror?: unknown;
    noEntitlement?: boolean;
  } = {},
) {
  let members = options.members ?? 2;
  let currentMirror: unknown = options.mirror === undefined ? mirror() : options.mirror;
  let operationCount = 0;
  const operations = new Map<string, OperationRow>();
  const queryRaw = vi.fn(async () => [{ locked: options.lock ?? true }]);

  // Behaves like the scoped table: only the current subscription of this workspace is visible, and
  // only the selected columns come back, so a query that drifts from the contract cannot pass.
  const subscriptionFindFirst = vi.fn(
    async (args?: {
      select?: Record<string, boolean>;
      where?: { isCurrent?: boolean; workspaceId?: string };
    }) => {
      if (currentMirror == null) {
        return null;
      }

      if (args?.where?.isCurrent !== true || args.where.workspaceId !== WORKSPACE_ID) {
        return null;
      }

      const row = currentMirror as Record<string, unknown>;

      if (args.select == null) {
        return row;
      }

      const projected: Record<string, unknown> = {};

      for (const [field, selected] of Object.entries(args.select)) {
        if (selected) {
          projected[field] = row[field];
        }
      }

      return projected;
    },
  );

  const db = {
    billingOperation: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: { requestHash: string; requestId: string; status: string; workspaceId: string };
        }) => {
          const key = `${data.workspaceId}:${data.requestId}`;

          if (operations.has(key)) {
            throw uniqueViolation();
          }

          operationCount += 1;
          const row: OperationRow = {
            errorCode: null,
            externalObjectId: null,
            id: `op_${operationCount}`,
            requestHash: data.requestHash,
            resultJson: null,
            status: data.status,
          };
          operations.set(key, row);

          return row;
        },
      ),
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { workspaceId_requestId: { requestId: string; workspaceId: string } };
        }) => {
          return (
            operations.get(
              `${where.workspaceId_requestId.workspaceId}:${where.workspaceId_requestId.requestId}`,
            ) ?? null
          );
        },
      ),
      update: vi.fn(
        async ({ data, where }: { data: Partial<OperationRow>; where: { id: string } }) => {
          const row = [...operations.values()].find((candidate) => candidate.id === where.id);

          if (row == null) {
            throw new Error("operation not found");
          }

          Object.assign(row, data);

          return row;
        },
      ),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    billingSubscription: {
      findFirst: subscriptionFindFirst,
    },
    workspaceEntitlement: {
      findUnique: vi.fn(async () =>
        options.noEntitlement === true
          ? null
          : {
              accessState: options.entitlementState ?? "ACTIVE",
              aiTokensPerMonth: null,
              analysesPerMonth: null,
              autoResync: true,
              graceEndsAt: null,
              planCode: "PRO",
              privateReposAllowed: true,
              prReviews: true,
              reposLimit: null,
              revision: BigInt(1),
              seatLimit: 5,
            },
      ),
      upsert: vi.fn(),
    },
    workspaceMember: {
      count: vi.fn(async (args?: { where?: { workspaceId?: string } }) =>
        args?.where?.workspaceId === WORKSPACE_ID ? members : Number.MAX_SAFE_INTEGER,
      ),
    },
    workspaceUsage: { findUnique: vi.fn().mockResolvedValue(null) },
  };

  if (options.lock != null) {
    Object.assign(db, {
      $queryRawTyped: queryRaw,
      $transaction: vi.fn(async (fn: (client: typeof db) => unknown) => fn(db)),
    });
  }

  return {
    db: db as unknown as DbClient,
    operations,
    queryRaw,
    setMembers: (value: number) => {
      members = value;
    },
    setMirror: (value: unknown) => {
      currentMirror = value;
    },
    subscriptionFindFirst,
  };
}

function changeInput(fake: ReturnType<typeof createFakeDb>, quantity: number) {
  return {
    actorUserId: USER_ID,
    db: fake.db,
    quantity,
    requestId: REQUEST_ID,
    workspaceId: WORKSPACE_ID,
  };
}

function previewInput(fake: ReturnType<typeof createFakeDb>, quantity: number) {
  return {
    actorUserId: USER_ID,
    db: fake.db,
    quantity,
    workspaceId: WORKSPACE_ID,
  };
}

function storedOperation(fake: ReturnType<typeof createFakeDb>) {
  const stored = fake.operations.get(`${WORKSPACE_ID}:${REQUEST_ID}`);

  if (stored == null) {
    throw new Error("fixture must persist the seat-change operation");
  }

  return stored;
}

describe("previewPlanChange", () => {
  beforeEach(() => {
    stripeMock.invoices.createPreview.mockReset().mockResolvedValue({
      amount_due: 1200,
      currency: "usd",
    });
    stripeMock.subscriptions.update.mockReset();
  });

  it("previews without mutating the subscription", async () => {
    const fake = createFakeDb();

    const preview = await previewPlanChange(previewInput(fake, 3));

    expect(preview).toEqual({
      amountDueCents: 1200,
      currency: "usd",
      prorationBehavior: "always_invoice",
      quantity: 3,
    });
    expect(stripeMock.invoices.createPreview).toHaveBeenCalledTimes(1);
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it("sends the existing item id and the requested quantity", async () => {
    const fake = createFakeDb();

    await previewPlanChange(previewInput(fake, 3));

    expect(stripeMock.invoices.createPreview).toHaveBeenCalledWith({
      subscription: "sub_1",
      subscription_details: {
        items: [{ id: "si_1", quantity: 3 }],
        proration_behavior: "always_invoice",
      },
    });
  });

  it("previews a downgrade with create_prorations", async () => {
    const fake = createFakeDb({ members: 1 });

    const preview = await previewPlanChange(previewInput(fake, 1));

    expect(preview.prorationBehavior).toBe("create_prorations");
    expect(stripeMock.invoices.createPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        subscription_details: expect.objectContaining({ proration_behavior: "create_prorations" }),
      }),
    );
  });

  it("previews an unchanged quantity as always_invoice", async () => {
    const fake = createFakeDb();

    const preview = await previewPlanChange(previewInput(fake, 2));

    expect(preview.prorationBehavior).toBe("always_invoice");
    expect(stripeMock.invoices.createPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        subscription_details: expect.objectContaining({ proration_behavior: "always_invoice" }),
      }),
    );
  });
});

describe("changeSeats", () => {
  beforeEach(() => {
    stripeMock.subscriptions.update.mockReset().mockResolvedValue({ id: "sub_1" });
    stripeMock.invoices.createPreview.mockReset();
  });

  it("upgrades with always_invoice and the existing item id", async () => {
    const fake = createFakeDb();

    const result = await changeSeats(changeInput(fake, 4));

    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith(
      "sub_1",
      {
        items: [{ id: "si_1", quantity: 4 }],
        proration_behavior: "always_invoice",
      },
      { idempotencyKey: expect.stringContaining(`:subscription:${WORKSPACE_ID}:${REQUEST_ID}`) },
    );
    expect(result).toMatchObject({
      operationId: "op_1",
      prorationBehavior: "always_invoice",
      quantity: 4,
      replayed: false,
    });
  });

  it("downgrades with create_prorations", async () => {
    const fake = createFakeDb({ members: 1 });

    const result = await changeSeats(changeInput(fake, 1));

    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith(
      "sub_1",
      {
        items: [{ id: "si_1", quantity: 1 }],
        proration_behavior: "create_prorations",
      },
      expect.anything(),
    );
    expect(result).toMatchObject({ prorationBehavior: "create_prorations" });
  });

  it("rejects a downgrade below the active member count before calling Stripe", async () => {
    const fake = createFakeDb({ members: 3, mirror: mirror({ quantity: 5 }) });

    await expect(changeSeats(changeInput(fake, 2))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "SEATS_BELOW_MEMBERS",
    });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it("only applies the seat floor to a downgrade", async () => {
    const fake = createFakeDb({ members: 5, mirror: mirror({ quantity: 2 }) });

    const result = await changeSeats(changeInput(fake, 3));

    expect(result).toEqual({
      changed: true,
      operationId: "op_1",
      prorationBehavior: "always_invoice",
      quantity: 3,
      replayed: false,
    });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
  });

  it("does not apply the floor when the locked re-read already matches the request", async () => {
    const fake = createFakeDb({ members: 6, mirror: mirror({ quantity: 4 }) });
    // The first read sees the old quantity; the read under the lock sees the concurrent update.
    fake.subscriptionFindFirst.mockResolvedValueOnce(mirror({ quantity: 3 }));

    const result = await changeSeats(changeInput(fake, 4));

    expect(result).toMatchObject({
      changed: true,
      prorationBehavior: "always_invoice",
      quantity: 4,
    });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
  });

  it("rejects a delinquent subscription", async () => {
    const fake = createFakeDb({ mirror: mirror({ externalStatus: "past_due" }) });

    await expect(changeSeats(changeInput(fake, 3))).rejects.toMatchObject({
      message: "BILLING_NOT_CHANGEABLE",
    });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it("rejects a workspace in REVIEW", async () => {
    const fake = createFakeDb({ entitlementState: "REVIEW" });

    await expect(changeSeats(changeInput(fake, 3))).rejects.toMatchObject({
      message: "BILLING_NOT_CHANGEABLE",
    });
  });

  it("rejects a workspace with no entitlement row", async () => {
    const fake = createFakeDb({ noEntitlement: true });

    await expect(changeSeats(changeInput(fake, 3))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "BILLING_NOT_CHANGEABLE",
    });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it("rejects a workspace with no current subscription row", async () => {
    const fake = createFakeDb({ mirror: null });

    await expect(changeSeats(changeInput(fake, 3))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "BILLING_NOT_CHANGEABLE",
    });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it("does not call Stripe twice for a repeated request id", async () => {
    const fake = createFakeDb();

    const first = await changeSeats(changeInput(fake, 3));
    const second = await changeSeats(changeInput(fake, 3));

    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({ replayed: false });
    expect(second).toMatchObject({ replayed: true });
  });

  // breaks when: the no-op check runs before replay detection, so a retry after the mirror
  // converged loses the completed operation and its stored proration.
  it("replays a completed seat change after the mirror has converged", async () => {
    const fake = createFakeDb({ members: 1 });

    const first = await changeSeats(changeInput(fake, 1));
    // The webhook projection catches up to the new quantity before the client retries.
    fake.setMirror(mirror({ quantity: 1 }));

    const replay = await changeSeats(changeInput(fake, 1));

    expect(first).toMatchObject({
      changed: true,
      prorationBehavior: "create_prorations",
      replayed: false,
    });
    expect(replay).toEqual({
      changed: true,
      operationId: "op_1",
      prorationBehavior: "create_prorations",
      quantity: 1,
      replayed: true,
    });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
  });

  // breaks when: the no-op check skips the request-hash comparison, so reusing a request id with a
  // different quantity is silently accepted instead of reported as an idempotency conflict.
  it("rejects a reused request id when the converged quantity differs from the stored request", async () => {
    const fake = createFakeDb({ members: 1 });

    await changeSeats(changeInput(fake, 1));
    fake.setMirror(mirror({ quantity: 3 }));

    await expect(changeSeats(changeInput(fake, 3))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "BILLING_IDEMPOTENCY_CONFLICT",
    });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
  });

  it("returns changed:false without calling Stripe when the quantity is unchanged", async () => {
    const fake = createFakeDb();

    const result = await changeSeats(changeInput(fake, 2));

    expect(result).toEqual({ changed: false, quantity: 2 });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
    expect(fake.operations.size).toBe(0);
  });

  it("never touches the entitlement projection", async () => {
    const fake = createFakeDb();

    await changeSeats(changeInput(fake, 3));

    expect(fake.db.workspaceEntitlement.upsert).not.toHaveBeenCalled();
  });

  it("takes the workspace advisory lock before calling Stripe", async () => {
    const fake = createFakeDb({ lock: true });

    const result = await changeSeats(changeInput(fake, 3));

    expect(fake.queryRaw).toHaveBeenCalledTimes(1);
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      changed: true,
      prorationBehavior: "always_invoice",
      quantity: 3,
    });
  });

  it("refuses the change when another request holds the workspace lock", async () => {
    const fake = createFakeDb({ lock: false });

    await expect(changeSeats(changeInput(fake, 3))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "CONCURRENT_SEAT_CHANGE",
    });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
    expect([...fake.operations.values()]).toEqual([
      expect.objectContaining({ errorCode: "CONCURRENT_SEAT_CHANGE", status: "FAILED" }),
    ]);
  });

  it("refuses the change when the advisory lock query returns no row", async () => {
    const fake = createFakeDb({ lock: true });
    fake.queryRaw.mockResolvedValueOnce([]);

    await expect(changeSeats(changeInput(fake, 3))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "CONCURRENT_SEAT_CHANGE",
    });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it("refuses a price that is not in the catalog", async () => {
    const fake = createFakeDb({ mirror: mirror({ externalPriceId: "price_unknown" }) });

    await expect(changeSeats(changeInput(fake, 3))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "BILLING_NOT_CHANGEABLE",
    });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
    expect(fake.operations.size).toBe(0);
  });

  it("recomputes the proration when a replay stored none", async () => {
    const fake = createFakeDb({ members: 1 });

    const first = await changeSeats(changeInput(fake, 1));
    const stored = fake.operations.get(`${WORKSPACE_ID}:${REQUEST_ID}`);

    if (stored == null) {
      throw new Error("fixture must persist the seat-change operation");
    }

    stored.resultJson = {};

    const replay = await changeSeats(changeInput(fake, 1));

    expect(first).toMatchObject({ prorationBehavior: "create_prorations", replayed: false });
    expect(replay).toEqual({
      changed: true,
      operationId: "op_1",
      prorationBehavior: "create_prorations",
      quantity: 1,
      replayed: true,
    });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
  });

  it("replays the stored always_invoice behavior instead of recomputing it", async () => {
    const fake = createFakeDb();

    const first = await changeSeats(changeInput(fake, 4));
    expect(first).toMatchObject({ prorationBehavior: "always_invoice", replayed: false });

    // Stripe has since moved past the requested quantity, so a recompute would flip the answer.
    fake.setMirror(mirror({ quantity: 5 }));

    const replay = await changeSeats(changeInput(fake, 4));

    expect(replay).toEqual({
      changed: true,
      operationId: "op_1",
      prorationBehavior: "always_invoice",
      quantity: 4,
      replayed: true,
    });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
  });

  it("replays the stored create_prorations behavior instead of recomputing it", async () => {
    const fake = createFakeDb({ members: 1, mirror: mirror({ quantity: 5 }) });

    const first = await changeSeats(changeInput(fake, 3));
    expect(first).toMatchObject({ prorationBehavior: "create_prorations", replayed: false });

    // Stripe has since dropped below the requested quantity, so a recompute would flip the answer.
    fake.setMirror(mirror({ quantity: 2 }));

    const replay = await changeSeats(changeInput(fake, 3));

    expect(replay).toEqual({
      changed: true,
      operationId: "op_1",
      prorationBehavior: "create_prorations",
      quantity: 3,
      replayed: true,
    });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
  });

  it("recomputes the behavior when a replay stored an unknown value", async () => {
    const fake = createFakeDb();
    await changeSeats(changeInput(fake, 3));

    storedOperation(fake).resultJson = { prorationBehavior: "sometimes", quantity: 3 };

    const replay = await changeSeats(changeInput(fake, 3));

    expect(replay).toEqual({
      changed: true,
      operationId: "op_1",
      prorationBehavior: "always_invoice",
      quantity: 3,
      replayed: true,
    });
  });

  it("recomputes the behavior when a replay stored null", async () => {
    const fake = createFakeDb();
    await changeSeats(changeInput(fake, 3));

    storedOperation(fake).resultJson = null;

    const replay = await changeSeats(changeInput(fake, 3));

    expect(replay).toEqual({
      changed: true,
      operationId: "op_1",
      prorationBehavior: "always_invoice",
      quantity: 3,
      replayed: true,
    });
  });

  it("recomputes the behavior when a replay stored a non-object", async () => {
    const fake = createFakeDb();
    await changeSeats(changeInput(fake, 3));

    storedOperation(fake).resultJson = "create_prorations";

    const replay = await changeSeats(changeInput(fake, 3));

    expect(replay).toEqual({
      changed: true,
      operationId: "op_1",
      prorationBehavior: "always_invoice",
      quantity: 3,
      replayed: true,
    });
  });

  it("rejects a replayed request id when the requested body changed", async () => {
    const fake = createFakeDb();
    await changeSeats(changeInput(fake, 3));

    await expect(changeSeats(changeInput(fake, 4))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "BILLING_IDEMPOTENCY_CONFLICT",
    });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledTimes(1);
  });
});
