import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appLogger } from "@/server/core/app-logger";
import { prisma, runAsBackgroundTask } from "@/server/core/db";
import { extractPayloadFromKey, generateApiKey, getApiKeyHash } from "@/server/utils/hash";

import { verifyAndUseApiKey } from "./verify-api-key";

vi.mock("@/server/core/db", () => ({
  prisma: {
    apiKey: {
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
  // Runs the scheduled task inline so the assertions below observe its effect.
  runAsBackgroundTask: vi.fn(async (task: () => Promise<void>) => {
    await task();
  }),
}));

const KEY_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

const TOKEN = generateApiKey();
const HASHED_KEY = getApiKeyHash(extractPayloadFromKey(TOKEN) as string);
const FIXED_NOW = new Date("2026-11-25T12:00:00.000Z");

const dbMock = prisma as unknown as {
  apiKey: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
};
const backgroundMock = runAsBackgroundTask as unknown as ReturnType<typeof vi.fn>;

function makeKeyRecord(overrides?: Record<string, unknown>) {
  return {
    expiresAt: null,
    id: KEY_ID,
    lastUsed: null,
    revoked: false,
    revokedAfter: null,
    ...overrides,
  };
}

describe("verifyAndUseApiKey", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbMock.apiKey.updateMany.mockResolvedValue({ count: 1 });
    dbMock.apiKey.update.mockResolvedValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should look the key up by its hash and select only what the gate reads", async () => {
    dbMock.apiKey.findUnique.mockResolvedValue(makeKeyRecord({ lastUsed: new Date() }));

    await verifyAndUseApiKey(TOKEN);

    const call = dbMock.apiKey.findUnique.mock.calls[0]?.[0] as {
      select: Record<string, unknown> & { user: { select: Record<string, true> } };
      where: { hashedKey: string };
    };

    expect(call.where).toEqual({ hashedKey: HASHED_KEY });
    expect(call.select).toStrictEqual({
      expiresAt: true,
      id: true,
      lastUsed: true,
      revoked: true,
      revokedAfter: true,
      scopes: true,
      user: {
        select: {
          banned: true,
          createdAt: true,
          email: true,
          emailVerified: true,
          id: true,
          image: true,
          name: true,
          role: true,
          twoFactorEnabled: true,
          updatedAt: true,
        },
      },
      userId: true,
      workspaceId: true,
    });
  });

  it("should return the key record with its owner and scopes", async () => {
    const record = makeKeyRecord({
      lastUsed: new Date(),
      scopes: ["MCP"],
      user: { email: "dev@example.com", id: "user-1", role: "USER" },
      userId: "user-1",
      workspaceId: "ws-1",
    });
    dbMock.apiKey.findUnique.mockResolvedValue(record);

    await expect(verifyAndUseApiKey(TOKEN)).resolves.toStrictEqual(record);
  });

  it("should stamp lastUsed when the key has never been used", async () => {
    dbMock.apiKey.findUnique.mockResolvedValue(makeKeyRecord({ lastUsed: null }));

    await verifyAndUseApiKey(TOKEN);

    expect(backgroundMock).toHaveBeenCalledOnce();
    expect(dbMock.apiKey.updateMany).toHaveBeenCalledWith({
      data: { lastUsed: expect.any(Date) },
      where: { id: KEY_ID },
    });
  });

  it("should skip the write while lastUsed is still fresh", async () => {
    dbMock.apiKey.findUnique.mockResolvedValue(
      makeKeyRecord({ lastUsed: new Date(Date.now() - 10 * 60 * 1000) }),
    );

    await verifyAndUseApiKey(TOKEN);

    expect(backgroundMock).not.toHaveBeenCalled();
    expect(dbMock.apiKey.updateMany).not.toHaveBeenCalled();
  });

  it("should stamp lastUsed again once the debounce window has passed", async () => {
    dbMock.apiKey.findUnique.mockResolvedValue(
      makeKeyRecord({ lastUsed: new Date(Date.now() - 2 * 60 * 60 * 1000) }),
    );

    await verifyAndUseApiKey(TOKEN);

    expect(backgroundMock).toHaveBeenCalledOnce();
    expect(dbMock.apiKey.updateMany).toHaveBeenCalledOnce();
  });

  it("should not stamp lastUsed again at the exact refresh boundary", async () => {
    vi.useFakeTimers({ now: FIXED_NOW });
    dbMock.apiKey.findUnique.mockResolvedValue(
      makeKeyRecord({ lastUsed: new Date(FIXED_NOW.getTime() - 60 * 60 * 1000) }),
    );

    await verifyAndUseApiKey(TOKEN);

    expect(dbMock.apiKey.updateMany).not.toHaveBeenCalled();
  });

  it("should return null when no key matches the hash", async () => {
    dbMock.apiKey.findUnique.mockResolvedValue(null);

    await expect(verifyAndUseApiKey(TOKEN)).resolves.toBeNull();
    expect(dbMock.apiKey.update).not.toHaveBeenCalled();
    expect(dbMock.apiKey.updateMany).not.toHaveBeenCalled();
  });

  it("should accept a key whose expiry is still in the future", async () => {
    const record = makeKeyRecord({
      expiresAt: new Date(Date.now() + 60_000),
      lastUsed: new Date(),
    });
    dbMock.apiKey.findUnique.mockResolvedValue(record);

    await expect(verifyAndUseApiKey(TOKEN)).resolves.toStrictEqual(record);
    expect(dbMock.apiKey.update).not.toHaveBeenCalled();
  });

  it("should reject a key at the exact expiry instant", async () => {
    vi.useFakeTimers({ now: FIXED_NOW });
    dbMock.apiKey.findUnique.mockResolvedValue(
      makeKeyRecord({ expiresAt: new Date(FIXED_NOW), lastUsed: new Date(FIXED_NOW) }),
    );

    await expect(verifyAndUseApiKey(TOKEN)).resolves.toBeNull();
    expect(dbMock.apiKey.update).toHaveBeenCalledWith({
      data: { revoked: true },
      where: { id: KEY_ID },
    });
  });

  it("should reject a revoked key at the exact grace-window instant", async () => {
    vi.useFakeTimers({ now: FIXED_NOW });
    dbMock.apiKey.findUnique.mockResolvedValue(
      makeKeyRecord({
        lastUsed: new Date(FIXED_NOW),
        revoked: true,
        revokedAfter: new Date(FIXED_NOW),
      }),
    );

    await expect(verifyAndUseApiKey(TOKEN)).resolves.toBeNull();
    expect(dbMock.apiKey.update).toHaveBeenCalledWith({
      data: { revoked: true },
      where: { id: KEY_ID },
    });
  });

  it("should reject a revoked key that has no rotation grace window", async () => {
    dbMock.apiKey.findUnique.mockResolvedValue(makeKeyRecord({ revoked: true }));

    await expect(verifyAndUseApiKey(TOKEN)).resolves.toBeNull();
    expect(dbMock.apiKey.update).not.toHaveBeenCalled();
    expect(dbMock.apiKey.updateMany).not.toHaveBeenCalled();
  });

  it("should accept a rotated key while its grace window is still open", async () => {
    const record = makeKeyRecord({
      lastUsed: new Date(),
      revoked: true,
      revokedAfter: new Date(Date.now() + 60_000),
    });
    dbMock.apiKey.findUnique.mockResolvedValue(record);

    await expect(verifyAndUseApiKey(TOKEN)).resolves.toStrictEqual(record);
    expect(dbMock.apiKey.update).not.toHaveBeenCalled();
  });

  it("should log and keep resolving when retiring an expired key fails", async () => {
    const error = new Error("db down");
    const log = vi.spyOn(appLogger, "error").mockImplementation(() => {});
    dbMock.apiKey.findUnique.mockResolvedValue(
      makeKeyRecord({ expiresAt: new Date(Date.now() - 1000) }),
    );
    dbMock.apiKey.update.mockRejectedValue(error);

    await expect(verifyAndUseApiKey(TOKEN)).resolves.toBeNull();

    expect(log).toHaveBeenCalledWith({
      error: { message: "db down", stack: error.stack },
      keyId: KEY_ID,
      msg: "Failed to revoke expired api key",
    });
  });

  it("should log and keep resolving when retiring a rotated key fails", async () => {
    const error = new Error("db down");
    const log = vi.spyOn(appLogger, "error").mockImplementation(() => {});
    dbMock.apiKey.findUnique.mockResolvedValue(
      makeKeyRecord({ revoked: true, revokedAfter: new Date(Date.now() - 1000) }),
    );
    dbMock.apiKey.update.mockRejectedValue(error);

    await expect(verifyAndUseApiKey(TOKEN)).resolves.toBeNull();

    expect(log).toHaveBeenCalledWith({
      error: { message: "db down", stack: error.stack },
      keyId: KEY_ID,
      msg: "Failed to retire a rotated api key past its grace window",
    });
  });

  it("should reject a key whose grace window has closed", async () => {
    dbMock.apiKey.findUnique.mockResolvedValue(
      makeKeyRecord({ revoked: true, revokedAfter: new Date(Date.now() - 1000) }),
    );

    await expect(verifyAndUseApiKey(TOKEN)).resolves.toBeNull();
    expect(dbMock.apiKey.update).toHaveBeenCalledWith({
      data: { revoked: true },
      where: { id: KEY_ID },
    });
  });

  it("should reject an expired key without stamping lastUsed", async () => {
    dbMock.apiKey.findUnique.mockResolvedValue(
      makeKeyRecord({ expiresAt: new Date(Date.now() - 1000) }),
    );

    await expect(verifyAndUseApiKey(TOKEN)).resolves.toBeNull();
    expect(dbMock.apiKey.updateMany).not.toHaveBeenCalled();
    expect(dbMock.apiKey.update).toHaveBeenCalledWith({
      data: { revoked: true },
      where: { id: KEY_ID },
    });
  });

  it("should ignore a token whose checksum does not validate", async () => {
    await expect(verifyAndUseApiKey("dxnx_not-a-real-token")).resolves.toBeNull();
    expect(dbMock.apiKey.findUnique).not.toHaveBeenCalled();
  });
});
