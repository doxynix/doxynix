import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

import { createCheckoutSession } from "./billing.checkout";

const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const REQUEST_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5e";
const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5f";
const CHECKOUT_URL = "https://checkout.stripe.com/c/pay/cs_new";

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
  externalCheckoutSessionId: string;
  externalCustomerId: string;
  externalStatus: null | string;
  workspaceId: string;
};

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed on the fields", {
    clientVersion: Prisma.prismaVersion.client,
    code: "P2002",
  });
}

// In-memory stand-in for the billing tables: the operation ledger is exercised for real, so the
// replay/conflict behaviour under test is the production one, not a stub.
function createFakeDb(
  options: {
    completeSession?: boolean;
    currentSubscription?: boolean;
    existingCustomerId?: string;
    failCleanup?: boolean;
    members?: number;
    openSession?: boolean;
    recentSession?: {
      createdAt: Date;
      externalCheckoutSessionId: string;
      externalStatus: string;
    };
  } = {},
) {
  let members = options.members ?? 2;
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
  const sessions: Array<SessionRow> = [];

  const findById = (id: string) => [...operations.values()].find((row) => row.id === id);

  const db = {
    $queryRawTyped: async () => [],
    billingCheckoutSession: {
      create: async ({ data }: { data: SessionRow }) => {
        sessions.push(data);

        return data;
      },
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
      findFirst: async () =>
        options.recentSession ??
        (options.openSession === true
          ? { createdAt: new Date(), externalCheckoutSessionId: "cs_open", externalStatus: "open" }
          : options.completeSession === true
            ? {
                createdAt: new Date(),
                externalCheckoutSessionId: "cs_done",
                externalStatus: "complete",
              }
            : null),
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
    },
    billingCustomer: {
      findFirst: async ({ where }: { where: { provider: string; workspaceId: string } }) =>
        customers.find(
          (row) => row.provider === where.provider && row.workspaceId === where.workspaceId,
        ) ?? null,
      upsert: async ({
        create,
        where,
      }: {
        create: CustomerRow;
        where: { workspaceId_provider: { provider: string; workspaceId: string } };
      }) => {
        const existing = customers.find(
          (row) =>
            row.provider === where.workspaceId_provider.provider &&
            row.workspaceId === where.workspaceId_provider.workspaceId,
        );

        if (existing != null) {
          return existing;
        }

        customers.push(create);

        return create;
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
      findFirst: async () => (options.currentSubscription === true ? { id: "sub_current" } : null),
    },
    workspaceMember: { count: async () => members },
  };

  // The guard runs inside a transaction with an advisory lock; the fake just runs the callback.
  const transactional = {
    ...db,
    $transaction: async (fn: (client: typeof db) => unknown) => fn(db),
  };

  return {
    db: transactional as unknown as DbClient,
    operations,
    sessions,
    setMembers: (value: number) => {
      members = value;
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
        externalCheckoutSessionId: "cs_new",
        externalCustomerId: "cus_new",
        externalStatus: "open",
        workspaceId: WORKSPACE_ID,
      },
    ]);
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
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    expect(fake.sessions).toHaveLength(0);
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
      message: "NO_ACTIVE_MEMBERS",
    });
    expect(stripeMock.customers.create).not.toHaveBeenCalled();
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

  it("propagates the Stripe failure even when placeholder cleanup fails", async () => {
    const fake = createFakeDb({ existingCustomerId: "cus_existing", failCleanup: true });
    stripeMock.checkout.sessions.create.mockRejectedValue(new Error("checkout unavailable"));

    await expect(createCheckoutSession(checkoutInput(fake))).rejects.toThrow(
      "checkout unavailable",
    );
    expect(fake.sessions.map((row) => row.externalCheckoutSessionId)).toEqual([
      `pending:${REQUEST_ID}`,
    ]);
  });

  it("stores a null status when Stripe omits it", async () => {
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_new", url: CHECKOUT_URL });
    const fake = createFakeDb();

    await createCheckoutSession(checkoutInput(fake));

    expect(fake.sessions[0]?.externalStatus).toBeNull();
  });
});
