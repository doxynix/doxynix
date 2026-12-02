import crypto from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

// `db.ts` builds its client at import, so the Prisma boundary is faked here: the fake captures the
// two `$extends` calls so the audit hook can be driven directly, with no connection and no SQL.
const mockState = vi.hoisted(() => {
  const auditCreate = vi.fn();
  const publish = vi.fn();
  const logger = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
  const extensions: Array<Record<string, unknown>> = [];
  const flags = { IS_DEV: false, IS_TEST: false };
  const fieldEncryptionConfig: { decryptionKeys?: readonly string[]; encryptionKey?: string } = {};

  function makeClient(): Record<string, unknown> {
    const client: Record<string, unknown> = {
      $extends(extension: Record<string, unknown>) {
        extensions.push(extension);
        return client;
      },
      auditLog: { create: auditCreate },
    };
    return client;
  }

  return {
    auditCreate,
    extensions,
    fieldEncryptionConfig,
    flags,
    logger,
    makeClient,
    publish,
  };
});

vi.mock("@prisma/client", () => ({
  PrismaClient: function PrismaClient() {
    return mockState.makeClient();
  },
}));
vi.mock("@prisma/client/sql", () => ({ acquireAdvisoryLock: () => ({ sql: "", values: [] }) }));
vi.mock("@prisma/adapter-pg", () => ({ PrismaPg: class PrismaPg {} }));
vi.mock("@prisma/adapter-neon", () => ({ PrismaNeon: class PrismaNeon {} }));
vi.mock("pg", () => ({
  Pool: class Pool {
    on() {
      return undefined;
    }
  },
}));
vi.mock("./field-encryption", () => ({
  fieldEncryptionExtension: (config: {
    decryptionKeys?: readonly string[];
    encryptionKey?: string;
  }) => {
    mockState.fieldEncryptionConfig.decryptionKeys = config.decryptionKeys;
    mockState.fieldEncryptionConfig.encryptionKey = config.encryptionKey;
    return {};
  },
}));
vi.mock("./app-logger", () => ({ appLogger: mockState.logger }));
vi.mock("./realtime", () => ({
  realtimeService: { user: () => ({ publish: mockState.publish }) },
}));
// A node worker has `next/server` but no request store; the unrelated error forces the inline await.
vi.mock("next/server", () => ({
  after: () => {
    throw new Error("after is not available in a worker");
  },
}));
vi.mock("@/shared/config/env.flags", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get IS_DEV() {
    return mockState.flags.IS_DEV;
  },
  get IS_TEST() {
    return mockState.flags.IS_TEST;
  },
}));

// The edge branch builds a Neon adapter instead of a pg pool; it is drivable without a database.
(globalThis as { EdgeRuntime?: string }).EdgeRuntime = "edge-runtime";
// A retired key must reach the field-encryption extension as a split list, not one comma-joined blob.
process.env.PRISMA_FIELD_ENCRYPTION_DECRYPTION_KEYS = "k1.aesgcm256.retired,k2.aesgcm256.ephemeral";

const { requestContext } = await import("@/server/utils/request-context");
await import("./db");

type OperationParams = {
  args: unknown;
  model: string;
  operation: string;
  query: (args: unknown) => Promise<unknown>;
};
type AllOperations = (params: OperationParams) => Promise<unknown>;

const queryExtension = mockState.extensions[1] as unknown as {
  query: { $allModels: { $allOperations: AllOperations } };
};
const allOperations = queryExtension.query.$allModels.$allOperations;

type Store = NonNullable<Parameters<typeof requestContext.run>[0]>;

function makeStore(overrides: Partial<Store> = {}): Store {
  return {
    auditRealtime: { published: false },
    country: "LOCAL",
    ip: "203.0.113.7",
    method: "mutation",
    path: "/api/trpc",
    requestId: "req-1",
    userAgent: "vitest-agent",
    userId: "user-1",
    ...overrides,
  };
}

function auditEntry() {
  return mockState.auditCreate.mock.calls[0]?.[0] as { data: Record<string, unknown> };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockState.flags.IS_DEV = false;
  mockState.flags.IS_TEST = false;
  mockState.auditCreate.mockResolvedValue(undefined);
  mockState.publish.mockResolvedValue(undefined);
  delete (globalThis as { pgPool?: unknown }).pgPool;
  delete (globalThis as { pgPoolConnects?: number }).pgPoolConnects;
});

describe("$allOperations audit publishing", () => {
  it("writes one audit row with a sanitized payload and publishes the change", async () => {
    const store = makeStore();
    const args = {
      data: {
        email: "Alice@Example.com",
        emailHash: "abc123",
        name: "Alice",
        nickname: undefined,
        password: "hunter2",
      },
      select: { id: true },
      where: undefined,
    };
    const query = vi.fn(async () => ({ id: "row-1" }));

    const result = await requestContext.run(store, () =>
      allOperations({ args, model: "User", operation: "create", query }),
    );

    expect(result).toStrictEqual({ id: "row-1" });
    expect(query).toHaveBeenCalledWith(args);
    expect(auditEntry()).toStrictEqual({
      data: {
        ip: "203.0.113.7",
        model: "User",
        operation: "CREATE",
        payload: {
          data: {
            email: "[ENCRYPTED_MASKED]",
            emailHash: "[ENCRYPTED_MASKED]",
            name: "Alice",
            password: "[REDACTED]",
          },
          select: { id: true },
        },
        requestId: "req-1",
        userAgent: "vitest-agent",
        userId: "user-1",
      },
    });
    expect(mockState.publish).toHaveBeenCalledWith("audit-updated", {});
    expect(store.auditRealtime?.published).toBe(true);
    expect(mockState.logger.info).toHaveBeenCalledWith({
      model: "User",
      msg: "Audit: User.CREATE",
      operation: "CREATE",
      payload: {
        data: {
          email: "[ENCRYPTED_MASKED]",
          emailHash: "[ENCRYPTED_MASKED]",
          name: "Alice",
          password: "[REDACTED]",
        },
        select: { id: true },
      },
      requestId: "req-1",
      type: "audit.record",
    });
  });

  it("publishes auditUpdated once for every write in one request", async () => {
    const store = makeStore();
    const create = vi.fn(async () => ({ id: "row-1" }));

    await requestContext.run(store, async () => {
      await allOperations({
        args: { data: { name: "a" } },
        model: "User",
        operation: "create",
        query: create,
      });
      await allOperations({
        args: { data: { name: "b" } },
        model: "User",
        operation: "update",
        query: create,
      });
    });

    expect(mockState.auditCreate).toHaveBeenCalledTimes(2);
    expect(mockState.publish).toHaveBeenCalledTimes(1);
    expect(mockState.publish).toHaveBeenCalledWith("audit-updated", {});
  });

  it("writes a system audit row, with a generated request id, when there is no request store", async () => {
    const requestId = "00000000-0000-4000-8000-000000000000";
    const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValue(requestId);
    const query = vi.fn(async () => ({ id: "row-1" }));

    await allOperations({
      args: { data: { name: "a" } },
      model: "User",
      operation: "create",
      query,
    });

    expect(auditEntry()).toStrictEqual({
      data: {
        ip: null,
        model: "User",
        operation: "CREATE",
        payload: { data: { name: "a" } },
        requestId,
        userAgent: "internal",
        userId: null,
      },
    });
    expect(mockState.publish).not.toHaveBeenCalled();
    uuid.mockRestore();
  });

  it("audits a model that is not a business model but stays silent in realtime", async () => {
    const query = vi.fn(async () => ({ id: "n-1" }));

    await requestContext.run(makeStore(), () =>
      allOperations({
        args: { data: { title: "hi" } },
        model: "Notification",
        operation: "create",
        query,
      }),
    );

    expect(auditEntry().data.model).toBe("Notification");
    expect(mockState.publish).not.toHaveBeenCalled();
  });
});

describe("$allOperations audit exclusions", () => {
  it.each([
    ["a model outside the allow-list", "Workspace", "create"],
    ["the audit log itself", "AuditLog", "create"],
    ["a read", "User", "findMany"],
  ])("skips the audit write for %s", async (_label, model, operation) => {
    const query = vi.fn(async () => []);

    await requestContext.run(makeStore(), () =>
      allOperations({ args: {}, model, operation, query }),
    );

    expect(mockState.auditCreate).not.toHaveBeenCalled();
    expect(mockState.publish).not.toHaveBeenCalled();
  });

  it("skips a progress-only heartbeat on an audited business model", async () => {
    const query = vi.fn(async () => ({ id: "a-1" }));

    await requestContext.run(makeStore(), () =>
      allOperations({
        args: { data: { progress: 40 } },
        model: "Analysis",
        operation: "update",
        query,
      }),
    );

    expect(mockState.auditCreate).not.toHaveBeenCalled();
    expect(mockState.publish).not.toHaveBeenCalled();
  });

  it("still audits the same model when the write carries more than the bookkeeping field", async () => {
    const query = vi.fn(async () => ({ id: "a-1" }));

    await requestContext.run(makeStore(), () =>
      allOperations({
        args: { data: { progress: 40, status: "FAILED" } },
        model: "Analysis",
        operation: "update",
        query,
      }),
    );

    expect(auditEntry().data).toMatchObject({ model: "Analysis", operation: "UPDATE" });
  });
});

describe("$allOperations failure handling", () => {
  it("does not resolve the write until the inline audit row is persisted", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockState.auditCreate.mockReturnValueOnce(gate);
    let settled = false;
    const query = vi.fn(async () => ({ id: "row-1" }));

    const call = requestContext
      .run(makeStore(), () =>
        allOperations({ args: { data: { name: "a" } }, model: "User", operation: "create", query }),
      )
      .then(() => {
        settled = true;
      });

    await vi.waitFor(() => {
      expect(mockState.auditCreate).toHaveBeenCalledOnce();
    });
    expect(settled).toBe(false);

    release();
    await call;

    expect(settled).toBe(true);
    expect(mockState.publish).toHaveBeenCalledWith("audit-updated", {});
  });

  it("returns the query result even when the audit write fails", async () => {
    const failure = new Error("audit table is read-only");
    mockState.auditCreate.mockRejectedValue(failure);
    const query = vi.fn(async () => ({ id: "row-1" }));

    const result = await requestContext.run(makeStore(), () =>
      allOperations({ args: { data: { name: "a" } }, model: "User", operation: "create", query }),
    );

    expect(result).toStrictEqual({ id: "row-1" });
    expect(mockState.publish).not.toHaveBeenCalled();
    expect(mockState.logger.error).toHaveBeenCalledWith({
      error: failure,
      msg: "AUDIT LOG WRITE FAILED",
    });
    expect(mockState.logger.info).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "audit.record" }),
    );
  });

  it("logs and rethrows a failed query so the caller sees the database error", async () => {
    const failure = new Error("deadlock detected");
    const query = vi.fn(async () => {
      throw failure;
    });

    await expect(
      allOperations({ args: {}, model: "User", operation: "create", query }),
    ).rejects.toThrow("deadlock detected");

    expect(mockState.logger.error).toHaveBeenCalledWith({
      error: "deadlock detected",
      model: "User",
      msg: "DB Error: User.create",
      operation: "create",
    });
    expect(mockState.auditCreate).not.toHaveBeenCalled();
  });

  it("stringifies a non-Error query failure for the log", async () => {
    const query = vi.fn(async () => {
      throw "connection reset";
    });

    await expect(
      allOperations({ args: {}, model: "User", operation: "create", query }),
    ).rejects.toBe("connection reset");

    expect(mockState.logger.error).toHaveBeenCalledWith({
      error: "connection reset",
      model: "User",
      msg: "DB Error: User.create",
      operation: "create",
    });
  });

  it("logs a slow unaudited query with the pool snapshot omitted on the edge runtime", async () => {
    const now = vi.spyOn(performance, "now").mockReturnValueOnce(100).mockReturnValueOnce(350);
    const query = vi.fn(async () => []);

    await allOperations({ args: {}, model: "Workspace", operation: "findMany", query });

    expect(mockState.logger.warn).toHaveBeenCalledWith({
      durationMs: 250,
      model: "Workspace",
      msg: "Slow DB Query",
      operation: "findMany",
      type: "db.slow",
    });
    expect(mockState.auditCreate).not.toHaveBeenCalled();
    now.mockRestore();
  });

  it("attaches the pool snapshot to a slow query when a pool exists", async () => {
    (globalThis as { pgPool?: unknown }).pgPool = {
      idleCount: 2,
      totalCount: 5,
      waitingCount: 1,
    };
    (globalThis as { pgPoolConnects?: number }).pgPoolConnects = 7;
    const now = vi.spyOn(performance, "now").mockReturnValueOnce(100).mockReturnValueOnce(350);

    await allOperations({
      args: {},
      model: "Workspace",
      operation: "findMany",
      query: vi.fn(async () => []),
    });

    expect(mockState.logger.warn).toHaveBeenCalledWith({
      durationMs: 250,
      model: "Workspace",
      msg: "Slow DB Query",
      operation: "findMany",
      poolConnects: 7,
      poolIdle: 2,
      poolTotal: 5,
      poolWaiting: 1,
      type: "db.slow",
    });
    now.mockRestore();
  });

  it("still writes the audit row while suppressing audit logging under test", async () => {
    mockState.flags.IS_TEST = true;
    const query = vi.fn(async () => ({ id: "row-1" }));

    await requestContext.run(makeStore(), () =>
      allOperations({ args: { data: { name: "a" } }, model: "User", operation: "create", query }),
    );

    expect(mockState.auditCreate).toHaveBeenCalledOnce();
    expect(mockState.logger.info).not.toHaveBeenCalled();
  });
});

describe("client construction", () => {
  it("passes every rotation key to the field-encryption extension as a list", () => {
    expect(mockState.fieldEncryptionConfig.decryptionKeys).toStrictEqual([
      "k1.aesgcm256.retired",
      "k2.aesgcm256.ephemeral",
    ]);
    expect(mockState.fieldEncryptionConfig.encryptionKey).toBe(
      process.env.PRISMA_FIELD_ENCRYPTION_KEY,
    );
  });
});
