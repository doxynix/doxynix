import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as EnvClient from "@/shared/config/env.client";

import { appLogger } from "@/server/core/app-logger";
import type { DbClient } from "@/server/core/db";

import { createCheckoutSession } from "./billing.checkout";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const OTHER_WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a60";
const REQUEST_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";
const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5f";
const CHECKOUT_URL = "https://checkout.stripe.com/c/pay/cs_new";

const appUrlMock = vi.hoisted(() => ({ url: "http://localhost:3000" }));

const stripeMock = vi.hoisted(() => ({
  checkout: { sessions: { create: vi.fn(), retrieve: vi.fn() } },
  customers: { create: vi.fn() },
}));

vi.mock("@/server/core/billing/stripe-client", () => ({
  getStripeClient: () => stripeMock,
  providerEnvironment: () => "test",
}));

const taxMock = vi.hoisted(() => ({
  preflight: vi.fn(),
  required: [] as string[],
}));

vi.mock("./billing.tax", () => ({
  requiredJurisdictions: () => taxMock.required,
  runTaxPreflight: taxMock.preflight,
}));

const envFlags = vi.hoisted(() => ({ prod: false }));

vi.mock("@/shared/config/env.flags", () => ({
  IS_ANALYZE: false,
  IS_CI: false,
  IS_DEV: false,
  get IS_PROD() {
    return envFlags.prod;
  },
  IS_RATE_LIMIT_ENABLED: true,
  IS_TEST: true,
}));

vi.mock("@/shared/config/env.client", async (importOriginal) => {
  const actual = await importOriginal<typeof EnvClient>();

  return {
    ...actual,
    get APP_URL() {
      return appUrlMock.url;
    },
  };
});

// The advisory lock key is only observable through the typed SQL the real client would run.
vi.mock("@prisma/client/sql", () => ({
  acquireAdvisoryLock: (key: string) => ({ key }),
}));

type OperationRow = {
  errorCode: null | string;
  id: string;
  requestHash: string;
  resultJson: unknown;
  status: string;
  externalObjectId: null | string;
};

type CustomerRow = {
  externalCustomerId: string;
  livemode: boolean;
  provider: string;
  workspaceId: string;
};

type SessionRow = {
  createdAt: Date;
  externalCheckoutSessionId: string;
  externalCustomerId: string;
  externalStatus: null | string;
  workspaceId: string;
};

type SubscriptionRow = {
  id: string;
  isCurrent: boolean;
  workspaceId: string;
};

type FakeDbOptions = {
  completeSession?: boolean;
  currentSubscription?: boolean;
  existingCustomerId?: string;
  failCleanup?: boolean;
  failSessionUpdate?: boolean;
  foreignCustomerId?: string;
  foreignMembers?: number;
  members?: number;
  openSession?: boolean;
  recentSession?: {
    createdAt: Date;
    externalCheckoutSessionId: string;
    externalStatus: string;
  };
  seedSessions?: Array<{
    createdAt: Date;
    externalCheckoutSessionId: string;
    externalCustomerId?: string;
    externalStatus: string;
    workspaceId: string;
  }>;
  subscriptionRows?: SubscriptionRow[];
};

type Select = Record<string, boolean>;

// Prisma validates the selection before it runs the query: an empty (or all-false) select throws
// instead of returning an empty object, so modelling that keeps select mutants observable.
function projectSelect(
  row: null | Record<string, unknown>,
  select: Select | undefined,
): null | Record<string, unknown> {
  if (select !== undefined) {
    const fields = Object.entries(select).filter(([, included]) => included);

    if (fields.length === 0) {
      throw new Error("The `select` statement must contain at least one truthy value");
    }

    if (row != null) {
      const projected: Record<string, unknown> = {};

      for (const [field] of fields) {
        projected[field] = row[field];
      }

      return projected;
    }
  }

  return row;
}

function matchesCheckoutWhere(
  row: SessionRow,
  where: Record<string, unknown> | undefined,
): boolean {
  if (where == null) {
    return true;
  }

  if (typeof where.workspaceId === "string" && row.workspaceId !== where.workspaceId) {
    return false;
  }

  const status = where.externalStatus as undefined | { in?: unknown[] };

  if (status?.in != null && !status.in.includes(row.externalStatus)) {
    return false;
  }

  const createdAt = where.createdAt as undefined | { gte?: Date };

  if (createdAt?.gte instanceof Date && row.createdAt.getTime() < createdAt.gte.getTime()) {
    return false;
  }

  return true;
}

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields", {
    clientVersion: Prisma.prismaVersion.client,
    code: "P2002",
  });
}

// In-memory stand-in for the billing tables: the operation ledger is exercised for real, so the
// replay/conflict behaviour under test is the production one, not a stub.
function createFakeDb(options: FakeDbOptions = {}) {
  let operationCount = 0;
  const operations = new Map<string, OperationRow>();
  const customers: Array<CustomerRow> =
    options.existingCustomerId == null
      ? []
      : [
          {
            externalCustomerId: options.existingCustomerId,
            livemode: false,
            provider: "stripe",
            workspaceId: WORKSPACE_ID,
          },
        ];
  if (options.foreignCustomerId != null) {
    customers.push({
      externalCustomerId: options.foreignCustomerId,
      livemode: false,
      provider: "stripe",
      workspaceId: "ws_someone_else",
    });
  }

  const sessions: Array<SessionRow> = [];
  const seedSessions: Array<SessionRow> = [];
  const lockArgs: Array<unknown> = [];
  const sessionUpdates: Array<{
    data: Partial<SessionRow>;
    where: { externalCheckoutSessionId: string };
  }> = [];

  if (options.recentSession != null) {
    seedSessions.push({
      externalCustomerId: "",
      workspaceId: WORKSPACE_ID,
      ...options.recentSession,
    });
  }

  if (options.openSession === true) {
    seedSessions.push({
      createdAt: new Date(),
      externalCheckoutSessionId: "cs_open",
      externalCustomerId: "",
      externalStatus: "open",
      workspaceId: WORKSPACE_ID,
    });
  }

  if (options.completeSession === true) {
    seedSessions.push({
      createdAt: new Date(),
      externalCheckoutSessionId: "cs_done",
      externalCustomerId: "",
      externalStatus: "complete",
      workspaceId: WORKSPACE_ID,
    });
  }

  for (const row of options.seedSessions ?? []) {
    seedSessions.push({
      createdAt: row.createdAt,
      externalCheckoutSessionId: row.externalCheckoutSessionId,
      externalCustomerId: row.externalCustomerId ?? "",
      externalStatus: row.externalStatus,
      workspaceId: row.workspaceId,
    });
  }

  const subscriptions: Array<SubscriptionRow> = [
    ...(options.currentSubscription === true
      ? [{ id: "sub_current", isCurrent: true, workspaceId: WORKSPACE_ID }]
      : []),
    ...(options.subscriptionRows ?? []),
  ];

  const memberCounts = new Map<string, number>([[WORKSPACE_ID, options.members ?? 2]]);

  if (options.foreignMembers != null) {
    memberCounts.set(OTHER_WORKSPACE_ID, options.foreignMembers);
  }

  const findById = (id: string) => [...operations.values()].find((row) => row.id === id);

  const db = {
    $queryRawTyped: async (arg: unknown) => {
      lockArgs.push(arg);

      return [];
    },
    billingCheckoutSession: {
      create: vi.fn(async ({ data }: { data: Omit<SessionRow, "createdAt"> }) => {
        const row: SessionRow = { createdAt: new Date(), ...data };
        sessions.push(row);

        return row;
      }),
      delete: async ({ where }: { where: { externalCheckoutSessionId: string } }) => {
        const index = sessions.findIndex(
          (row) => row.externalCheckoutSessionId === where.externalCheckoutSessionId,
        );

        if (index >= 0) {
          sessions.splice(index, 1);
        }

        return {};
      },
      deleteMany: async ({ where }: { where: { externalCheckoutSessionId: string } }) => {
        if (options.failCleanup === true) {
          throw new Error("checkout session cleanup unavailable");
        }

        const before = sessions.length;

        for (let index = sessions.length - 1; index >= 0; index -= 1) {
          if (sessions[index]?.externalCheckoutSessionId === where.externalCheckoutSessionId) {
            sessions.splice(index, 1);
          }
        }

        return { count: before - sessions.length };
      },
      findFirst: async (
        args: {
          orderBy?: { createdAt?: string };
          select?: Select;
          where?: Record<string, unknown>;
        } = {},
      ) => {
        let rows = seedSessions.filter((row) => matchesCheckoutWhere(row, args.where));

        if (args.orderBy?.createdAt === "desc") {
          rows = [...rows].sort(
            (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
          );
        } else if (args.orderBy?.createdAt === "asc" || args.orderBy?.createdAt === "") {
          rows = [...rows].sort(
            (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
          );
        }

        return projectSelect(rows[0] ?? null, args.select);
      },
      update: async ({
        data,
        where,
      }: {
        data: Partial<SessionRow>;
        where: { externalCheckoutSessionId: string };
      }) => {
        const row = sessions.find(
          (session) => session.externalCheckoutSessionId === where.externalCheckoutSessionId,
        );

        if (row == null) {
          throw new Error("checkout session not found");
        }

        Object.assign(row, data);

        return row;
      },
      updateMany: async ({
        data,
        where,
      }: {
        data: Partial<SessionRow>;
        where: { externalCheckoutSessionId: string };
      }) => {
        sessionUpdates.push({ data, where });

        if (options.failSessionUpdate === true) {
          throw new Error("checkout session fallback unavailable");
        }

        let count = 0;

        for (const row of sessions) {
          if (row.externalCheckoutSessionId === where.externalCheckoutSessionId) {
            Object.assign(row, data);
            count += 1;
          }
        }

        return { count };
      },
    },
    billingCustomer: {
      findFirst: async (
        args: { select?: Select; where?: { provider?: string; workspaceId?: string } } = {},
      ) => {
        const found =
          customers.find(
            (row) =>
              (args.where?.provider == null || row.provider === args.where.provider) &&
              (args.where?.workspaceId == null || row.workspaceId === args.where.workspaceId),
          ) ?? null;

        return projectSelect(found, args.select);
      },
      upsert: async (args: {
        create: CustomerRow;
        select?: Select;
        where?: { workspaceId_provider?: { provider?: string; workspaceId?: string } };
      }) => {
        const key = args.where?.workspaceId_provider;

        if (key?.provider == null || key.workspaceId == null) {
          throw new Error("Argument `where` must include a full `workspaceId_provider` selector");
        }

        const existing = customers.find(
          (row) => row.provider === key.provider && row.workspaceId === key.workspaceId,
        );

        if (existing != null) {
          return projectSelect(existing, args.select);
        }

        customers.push(args.create);

        return projectSelect(args.create, args.select);
      },
    },
    billingOperation: {
      create: async ({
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
      findUnique: async ({
        where,
      }: {
        where: { workspaceId_requestId: { requestId: string; workspaceId: string } };
      }) =>
        operations.get(
          `${where.workspaceId_requestId.workspaceId}:${where.workspaceId_requestId.requestId}`,
        ) ?? null,
      update: async ({ data, where }: { data: Partial<OperationRow>; where: { id: string } }) => {
        const row = findById(where.id);

        if (row == null) {
          throw new Error("operation not found");
        }

        Object.assign(row, data);

        return row;
      },
      updateMany: async ({
        data,
        where,
      }: {
        data: Partial<OperationRow>;
        where: { id: string; status: string };
      }) => {
        const row = findById(where.id);

        if (row == null || row.status !== where.status) {
          return { count: 0 };
        }

        Object.assign(row, data);

        return { count: 1 };
      },
    },
    billingSubscription: {
      findFirst: async (
        args: { select?: Select; where?: { isCurrent?: boolean; workspaceId?: string } } = {},
      ) => {
        const found =
          subscriptions.find(
            (row) =>
              (args.where?.isCurrent == null || row.isCurrent === args.where.isCurrent) &&
              (args.where?.workspaceId == null || row.workspaceId === args.where.workspaceId),
          ) ?? null;

        return projectSelect(found, args.select);
      },
    },
    workspaceMember: {
      count: async (args: { where?: { workspaceId?: string } } = {}) => {
        if (args.where?.workspaceId != null) {
          return memberCounts.get(args.where.workspaceId) ?? 0;
        }

        return [...memberCounts.values()].reduce((sum, value) => sum + value, 0);
      },
    },
  };

  // The guard runs inside a transaction with an advisory lock; the fake just runs the callback.
  const transactional = {
    ...db,
    $transaction: async (fn: (client: typeof db) => unknown) => fn(db),
  };

  return {
    db: transactional as unknown as DbClient,
    lockArgs,
    operations,
    sessions,
    sessionUpdates,
    setMembers: (value: number) => {
      memberCounts.set(WORKSPACE_ID, value);
    },
  };
}

function checkoutCall() {
  const call = stripeMock.checkout.sessions.create.mock.calls.at(0);

  expect(call).toBeDefined();

  return call as [Record<string, unknown>, { idempotencyKey: string }];
}

function checkoutInput(fake: ReturnType<typeof createFakeDb>) {
  return {
    actorUserId: USER_ID,
    db: fake.db,
    requestId: REQUEST_ID,
    workspaceId: WORKSPACE_ID,
  };
}

describe("createCheckoutSession", () => {
  beforeEach(() => {
    stripeMock.customers.create.mockReset().mockResolvedValue({ id: "cus_new", livemode: false });
    stripeMock.checkout.sessions.create
      .mockReset()
      .mockResolvedValue({ id: "cs_new", status: "open", url: CHECKOUT_URL });
    stripeMock.checkout.sessions.retrieve.mockReset();
    taxMock.required = [];
    taxMock.preflight.mockReset();
    envFlags.prod = false;
    appUrlMock.url = "http://localhost:3000";
  });

  it("creates a classic subscription session with tax, address and seat quantity", async () => {
    const fake = createFakeDb();

    const result = await createCheckoutSession(checkoutInput(fake));

    const [params, options] = checkoutCall();

    expect(params).toMatchObject({
      automatic_tax: { enabled: true },
      billing_address_collection: "required",
      customer: "cus_new",
      customer_update: { address: "auto" },
      line_items: [{ price: expect.stringMatching(/^price_/), quantity: 2 }],
      mode: "subscription",
      subscription_data: { billing_mode: { type: "classic" } },
      tax_id_collection: { enabled: true, required: "never" },
    });
    expect(params).not.toHaveProperty("payment_method_types");
    expect(params).not.toHaveProperty("metadata");
    expect(params).not.toHaveProperty("subscription_data.trial_period_days");
    expect(params.success_url).toContain("/dashboard/settings/members?checkout=success");
    expect(params.cancel_url).toContain("/dashboard/settings/members?checkout=cancel");
    expect(options.idempotencyKey).toContain(":checkout:");
    expect(options.idempotencyKey).toContain(REQUEST_ID);
    expect(result).toEqual({ sessionId: "cs_new", url: CHECKOUT_URL });
    expect(fake.sessions).toHaveLength(1);
    expect(fake.sessions[0]?.externalCheckoutSessionId).toBe("cs_new");
    expect(fake.sessions).toEqual([
      {
        createdAt: expect.any(Date),
        externalCheckoutSessionId: "cs_new",
        externalCustomerId: "cus_new",
        externalStatus: "open",
        workspaceId: WORKSPACE_ID,
      },
    ]);
  });

  it("builds exact return URLs and strips every trailing slash from APP_URL", async () => {
    appUrlMock.url = "http://localhost:3000///";
    const fake = createFakeDb({ existingCustomerId: "cus_existing" });

    await createCheckoutSession(checkoutInput(fake));

    const [params] = checkoutCall();

    expect(params.success_url).toBe(
      "http://localhost:3000/en/dashboard/settings/members?checkout=success",
    );
    expect(params.cancel_url).toBe(
      "http://localhost:3000/en/dashboard/settings/members?checkout=cancel",
    );
  });

  // breaks when: the customer lookup drops its workspace filter and reuses another tenant's customer.
  it("never reuses a Stripe customer that belongs to another workspace", async () => {
    const fake = createFakeDb({ foreignCustomerId: "cus_other" });

    await createCheckoutSession(checkoutInput(fake));

    const [params] = checkoutCall();

    expect(stripeMock.customers.create).toHaveBeenCalledTimes(1);
    expect(params.customer).toBe("cus_new");
    expect(params.customer).not.toBe("cus_other");
  });

  it("creates the customer with its own idempotency key and no metadata", async () => {
    const fake = createFakeDb();

    await createCheckoutSession(checkoutInput(fake));

    const call = stripeMock.customers.create.mock.calls.at(0);

    expect(call).toEqual([
      {},
      { idempotencyKey: expect.stringContaining(`:customer:${WORKSPACE_ID}:${REQUEST_ID}`) },
    ]);
  });

  it("replays a completed request without calling Stripe again", async () => {
    const fake = createFakeDb();

    await createCheckoutSession(checkoutInput(fake));
    const replayed = await createCheckoutSession(checkoutInput(fake));

    expect(stripeMock.customers.create).toHaveBeenCalledTimes(1);
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
    expect(replayed).toEqual({ sessionId: "cs_new", url: null });
  });

  it("rejects the same request id when the seat quantity changed", async () => {
    const fake = createFakeDb();

    await createCheckoutSession(checkoutInput(fake));
    fake.setMembers(3);

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "BILLING_IDEMPOTENCY_CONFLICT",
    });
  });

  it("reuses an existing customer instead of creating a second one", async () => {
    const fake = createFakeDb({ existingCustomerId: "cus_existing" });

    await createCheckoutSession(checkoutInput(fake));

    const [params] = checkoutCall();

    expect(stripeMock.customers.create).not.toHaveBeenCalled();
    expect(params.customer).toBe("cus_existing");
  });

  it("refuses a second subscription for a workspace that already has a current one", async () => {
    const fake = createFakeDb({ currentSubscription: true, existingCustomerId: "cus_existing" });

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "ALREADY_SUBSCRIBED",
    });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    expect(fake.sessions).toHaveLength(0);
  });

  it("returns the url of an open checkout instead of blocking the purchase", async () => {
    const fake = createFakeDb({ existingCustomerId: "cus_existing", openSession: true });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({
      id: "cs_open",
      status: "open",
      url: "https://checkout.stripe.com/c/pay/cs_open",
    });

    await expect(createCheckoutSession(checkoutInput(fake))).resolves.toEqual({
      sessionId: "cs_open",
      url: "https://checkout.stripe.com/c/pay/cs_open",
    });
    expect(stripeMock.checkout.sessions.retrieve).toHaveBeenCalledWith("cs_open");
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    expect(fake.sessions).toHaveLength(0);
  });

  it("prices seats from this workspace only", async () => {
    const fake = createFakeDb({
      existingCustomerId: "cus_existing",
      foreignMembers: 3,
      members: 2,
    });

    await createCheckoutSession(checkoutInput(fake));

    const [params] = checkoutCall();

    expect(params.line_items).toEqual([{ price: expect.stringMatching(/^price_/), quantity: 2 }]);
  });

  it("allows checkout when only another workspace has a current subscription", async () => {
    const fake = createFakeDb({
      existingCustomerId: "cus_existing",
      subscriptionRows: [{ id: "sub_other", isCurrent: true, workspaceId: OTHER_WORKSPACE_ID }],
    });

    const result = await createCheckoutSession(checkoutInput(fake));

    expect(result).toEqual({ sessionId: "cs_new", url: CHECKOUT_URL });
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });

  it("refuses a second checkout while the paid one is still being projected", async () => {
    const fake = createFakeDb({ completeSession: true, existingCustomerId: "cus_existing" });

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "CHECKOUT_IN_PROGRESS",
    });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    expect(fake.sessions).toHaveLength(0);
  });

  it("refuses checkout when a required tax jurisdiction has no registration", async () => {
    taxMock.required = ["US"];
    taxMock.preflight.mockResolvedValue({
      activeJurisdictions: [],
      missingJurisdictions: ["US"],
      settingsActive: true,
    });
    const fake = createFakeDb({ existingCustomerId: "cus_existing" });

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "TAX_NOT_READY",
    });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    expect(fake.sessions).toHaveLength(0);
  });

  it("refuses to sell zero seats", async () => {
    const fake = createFakeDb({ members: 0 });

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "NO_ACTIVE_MEMBERS",
    });
    expect(stripeMock.customers.create).not.toHaveBeenCalled();
  });

  it("sells a single seat", async () => {
    const fake = createFakeDb({ existingCustomerId: "cus_existing", members: 1 });

    const result = await createCheckoutSession(checkoutInput(fake));

    const [params] = checkoutCall();

    expect(result).toEqual({ sessionId: "cs_new", url: CHECKOUT_URL });
    expect(params.line_items).toEqual([{ price: expect.stringMatching(/^price_/), quantity: 1 }]);
  });

  it("rejects a replayed operation whose stored result has no session", async () => {
    const fake = createFakeDb();

    await createCheckoutSession(checkoutInput(fake));
    const stored = fake.operations.get(`${WORKSPACE_ID}:${REQUEST_ID}`);

    if (stored == null) {
      throw new Error("fixture must persist the checkout operation");
    }

    stored.resultJson = null;

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "BILLING_CHECKOUT_RESULT_MISSING",
    });
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });

  // breaks when: the placeholder is created with any status other than "pending", so the
  // concurrent-tab guard no longer sees a live request and a second subscription can be opened.
  it("records the placeholder as pending so a concurrent tab is blocked", async () => {
    const fake = createFakeDb();

    await createCheckoutSession(checkoutInput(fake));

    expect(fake.db.billingCheckoutSession.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ externalStatus: "pending" }),
    });
  });

  it("replaces an abandoned pending placeholder before creating a session", async () => {
    const fake = createFakeDb({
      existingCustomerId: "cus_existing",
      recentSession: {
        createdAt: new Date(Date.now() - 11 * 60 * 1000),
        externalCheckoutSessionId: "pending:old",
        externalStatus: "pending",
      },
    });
    fake.sessions.push({
      createdAt: new Date(Date.now() - 11 * 60 * 1000),
      externalCheckoutSessionId: "pending:old",
      externalCustomerId: "",
      externalStatus: "pending",
      workspaceId: WORKSPACE_ID,
    });

    const result = await createCheckoutSession(checkoutInput(fake));

    expect(result).toEqual({ sessionId: "cs_new", url: CHECKOUT_URL });
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
    expect(fake.sessions.map((row) => row.externalCheckoutSessionId)).toEqual(["cs_new"]);
  });

  it("refuses a second checkout when the open session cannot be read", async () => {
    const fake = createFakeDb({ existingCustomerId: "cus_existing", openSession: true });
    stripeMock.checkout.sessions.retrieve.mockRejectedValue(new Error("stripe timeout"));

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "CHECKOUT_IN_PROGRESS",
    });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    expect(fake.sessions).toHaveLength(0);
  });

  it("blocks a fresh pending placeholder from another tab", async () => {
    const fake = createFakeDb({
      existingCustomerId: "cus_existing",
      recentSession: {
        createdAt: new Date(),
        externalCheckoutSessionId: "pending:other",
        externalStatus: "pending",
      },
    });

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "CHECKOUT_IN_PROGRESS",
    });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    expect(fake.sessions).toHaveLength(0);
  });

  it("keeps blocking on an open session inside the 24 hour window", async () => {
    const fake = createFakeDb({
      existingCustomerId: "cus_existing",
      recentSession: {
        createdAt: new Date(Date.now() - (24 * 60 * 60 * 1000 - 60 * 1000)),
        externalCheckoutSessionId: "cs_recent_open",
        externalStatus: "open",
      },
    });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({
      id: "cs_recent_open",
      status: "open",
      url: "https://checkout.stripe.com/c/pay/cs_recent_open",
    });

    await expect(createCheckoutSession(checkoutInput(fake))).resolves.toEqual({
      sessionId: "cs_recent_open",
      url: "https://checkout.stripe.com/c/pay/cs_recent_open",
    });
    expect(stripeMock.checkout.sessions.retrieve).toHaveBeenCalledWith("cs_recent_open");
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("allows a new session when the only open one is older than 24 hours", async () => {
    const fake = createFakeDb({
      existingCustomerId: "cus_existing",
      recentSession: {
        createdAt: new Date(Date.now() - (24 * 60 * 60 * 1000 + 60 * 1000)),
        externalCheckoutSessionId: "cs_stale_open",
        externalStatus: "open",
      },
    });
    // A session past its 24 hour window is expired on Stripe's side.
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({
      id: "cs_stale_open",
      status: "expired",
      url: null,
    });

    const result = await createCheckoutSession(checkoutInput(fake));

    expect(result).toEqual({ sessionId: "cs_new", url: CHECKOUT_URL });
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
    expect(stripeMock.checkout.sessions.retrieve).not.toHaveBeenCalled();
  });

  it("ignores a recent session whose status is not blocking", async () => {
    const fake = createFakeDb({
      existingCustomerId: "cus_existing",
      recentSession: {
        createdAt: new Date(Date.now() - 60 * 1000),
        externalCheckoutSessionId: "cs_canceled",
        externalStatus: "canceled",
      },
    });

    const result = await createCheckoutSession(checkoutInput(fake));

    expect(result).toEqual({ sessionId: "cs_new", url: CHECKOUT_URL });
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });

  it("keeps a one-second-old placeholder blocking the next request", async () => {
    const fake = createFakeDb({
      existingCustomerId: "cus_existing",
      recentSession: {
        createdAt: new Date(Date.now() - 1000),
        externalCheckoutSessionId: "pending:other",
        externalStatus: "pending",
      },
    });

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "CHECKOUT_IN_PROGRESS",
    });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("does not abandon an open session that is older than the placeholder TTL", async () => {
    const fake = createFakeDb({
      existingCustomerId: "cus_existing",
      recentSession: {
        createdAt: new Date(Date.now() - 11 * 60 * 1000),
        externalCheckoutSessionId: "cs_open",
        externalStatus: "open",
      },
    });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({
      id: "cs_open",
      status: "open",
      url: "https://checkout.stripe.com/c/pay/cs_open",
    });

    await expect(createCheckoutSession(checkoutInput(fake))).resolves.toEqual({
      sessionId: "cs_open",
      url: "https://checkout.stripe.com/c/pay/cs_open",
    });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("treats a placeholder older than exactly the placeholder TTL as abandoned", async () => {
    const now = new Date("2026-10-30T12:00:00.000Z");
    vi.useFakeTimers();
    vi.setSystemTime(now);

    try {
      const fake = createFakeDb({
        existingCustomerId: "cus_existing",
        recentSession: {
          createdAt: new Date(now.getTime() - 10 * 60 * 1000),
          externalCheckoutSessionId: "pending:edge",
          externalStatus: "pending",
        },
      });

      // Exactly 10 minutes old: the guard is `>`, so this must still block.
      await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
        code: "CONFLICT",
        message: "CHECKOUT_IN_PROGRESS",
      });
      expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("checks the newest stored session first", async () => {
    const fake = createFakeDb({
      existingCustomerId: "cus_existing",
      seedSessions: [
        {
          createdAt: new Date(Date.now() - 60 * 60 * 1000),
          externalCheckoutSessionId: "cs_old_open",
          externalStatus: "open",
          workspaceId: WORKSPACE_ID,
        },
        {
          createdAt: new Date(Date.now() - 60 * 1000),
          externalCheckoutSessionId: "cs_new_complete",
          externalStatus: "complete",
          workspaceId: WORKSPACE_ID,
        },
      ],
    });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({
      id: "cs_old_open",
      status: "open",
      url: "https://checkout.stripe.com/c/pay/cs_old_open",
    });

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "CHECKOUT_IN_PROGRESS",
    });
    expect(stripeMock.checkout.sessions.retrieve).not.toHaveBeenCalled();
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("serialises checkout on a per-workspace advisory lock", async () => {
    const fake = createFakeDb({ existingCustomerId: "cus_existing" });

    await createCheckoutSession(checkoutInput(fake));

    expect(fake.lockArgs).toContainEqual({ key: `checkout:${WORKSPACE_ID}` });
  });

  it("rejects a replayed operation whose stored session id is not a string", async () => {
    const fake = createFakeDb();

    await createCheckoutSession(checkoutInput(fake));
    const stored = fake.operations.get(`${WORKSPACE_ID}:${REQUEST_ID}`);

    if (stored == null) {
      throw new Error("fixture must persist the checkout operation");
    }

    stored.resultJson = { sessionId: 42, url: CHECKOUT_URL };

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "BILLING_CHECKOUT_RESULT_MISSING",
    });
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });

  it("refuses to reuse an open session that has no url", async () => {
    const fake = createFakeDb({ existingCustomerId: "cus_existing", openSession: true });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({
      id: "cs_open",
      status: "open",
      url: null,
    });

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "CONFLICT",
      message: "CHECKOUT_IN_PROGRESS",
    });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("refuses to sell in production when no tax jurisdiction is configured", async () => {
    envFlags.prod = true;
    const fake = createFakeDb({ existingCustomerId: "cus_existing" });

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "TAX_NOT_CONFIGURED",
    });
    expect(taxMock.preflight).not.toHaveBeenCalled();
    expect(stripeMock.customers.create).not.toHaveBeenCalled();
    expect(fake.sessions).toHaveLength(0);
  });

  it("sells when every required tax jurisdiction is registered", async () => {
    taxMock.required = ["US"];
    taxMock.preflight.mockResolvedValue({
      activeJurisdictions: ["US"],
      missingJurisdictions: [],
      settingsActive: true,
    });
    const fake = createFakeDb({ existingCustomerId: "cus_existing" });

    await expect(createCheckoutSession(checkoutInput(fake))).resolves.toEqual({
      sessionId: "cs_new",
      url: CHECKOUT_URL,
    });
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });

  it("refuses checkout when Stripe Tax settings are inactive", async () => {
    taxMock.required = ["US"];
    taxMock.preflight.mockResolvedValue({
      activeJurisdictions: ["US"],
      missingJurisdictions: [],
      settingsActive: false,
    });
    const fake = createFakeDb({ existingCustomerId: "cus_existing" });

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "TAX_NOT_READY",
    });
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  // breaks when: a failed placeholder delete leaves a "pending" row that blocks the next attempt
  // for the whole placeholder TTL even though nothing is in flight.
  it("marks the leftover placeholder failed when its delete fails", async () => {
    const fake = createFakeDb({ existingCustomerId: "cus_existing", failCleanup: true });
    stripeMock.checkout.sessions.create.mockRejectedValueOnce(new Error("checkout unavailable"));

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toThrow(
      "checkout unavailable",
    );

    expect(fake.sessionUpdates).toEqual([
      {
        data: { externalStatus: "failed" },
        where: { externalCheckoutSessionId: `pending:${REQUEST_ID}` },
      },
    ]);
    expect(fake.sessions).toMatchObject([
      {
        externalCheckoutSessionId: `pending:${REQUEST_ID}`,
        externalCustomerId: "",
        externalStatus: "failed",
        workspaceId: WORKSPACE_ID,
      },
    ]);
  });

  it("logs the placeholder id when both the delete and the fallback update fail", async () => {
    const warn = vi.spyOn(appLogger, "warn").mockImplementation(() => undefined);
    const fake = createFakeDb({
      existingCustomerId: "cus_existing",
      failCleanup: true,
      failSessionUpdate: true,
    });
    stripeMock.checkout.sessions.create.mockRejectedValueOnce(new Error("checkout unavailable"));

    try {
      await expect(createCheckoutSession(checkoutInput(fake))).rejects.toThrow(
        "checkout unavailable",
      );

      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ checkoutSessionId: `pending:${REQUEST_ID}` }),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("stores a null status when Stripe omits it", async () => {
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_new", url: CHECKOUT_URL });
    const fake = createFakeDb();

    await createCheckoutSession(checkoutInput(fake));

    expect(fake.sessions[0]?.externalStatus).toBeNull();
  });
});
