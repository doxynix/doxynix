import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";
import { getNormalizedHash } from "@/server/utils/hash";

import { revokeAccessForEmail, revokeUserSessions } from "./access-revocation";

const { authContext, deleteUserSessions, logError } = vi.hoisted(() => ({
  authContext: { current: Promise.resolve({}) as Promise<unknown> },
  deleteUserSessions: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/server/core/auth", () => ({
  auth: {
    get $context() {
      return authContext.current;
    },
  },
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: { error: logError } }));

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

function makeDb(options: { userId?: string } = {}) {
  const findUser = vi
    .fn()
    .mockResolvedValue(options.userId == null ? null : { id: options.userId });
  const deleteSessions = vi.fn().mockResolvedValue({ count: 1 });
  const revokeKeys = vi.fn().mockResolvedValue({ count: 2 });

  const db = {
    apiKey: { updateMany: revokeKeys },
    session: { deleteMany: deleteSessions },
    user: { findUnique: findUser },
  } as unknown as DbClient;

  return { db, deleteSessions, findUser, revokeKeys };
}

beforeEach(() => {
  vi.clearAllMocks();
  deleteUserSessions.mockResolvedValue(undefined);
  authContext.current = Promise.resolve({ internalAdapter: { deleteUserSessions } });
});

describe("revokeUserSessions", () => {
  it("clears the secondary storage and the database rows for the same user", async () => {
    const { db, deleteSessions } = makeDb();

    await expect(revokeUserSessions(db, USER_ID)).resolves.toBeUndefined();

    expect(deleteUserSessions).toHaveBeenCalledWith(USER_ID);
    expect(deleteSessions).toHaveBeenCalledWith({ where: { userId: USER_ID } });
    expect(logError).not.toHaveBeenCalled();
  });

  // breaks when: the database delete is moved inside the try, so a storage outage leaves sessions live
  it("still deletes the database sessions when secondary storage is unreachable", async () => {
    const failure = new Error("Session store unavailable");
    authContext.current = Promise.reject(failure);
    const { db, deleteSessions } = makeDb();

    await expect(revokeUserSessions(db, USER_ID)).resolves.toBeUndefined();

    expect(deleteSessions).toHaveBeenCalledWith({ where: { userId: USER_ID } });
    expect(logError).toHaveBeenCalledWith({
      error: failure,
      msg: "Session secondary storage could not be cleared",
      userId: USER_ID,
    });
  });
});

describe("revokeAccessForEmail", () => {
  it("revokes sessions and API keys for the account behind the normalized address", async () => {
    const { db, deleteSessions, findUser, revokeKeys } = makeDb({ userId: USER_ID });

    await expect(revokeAccessForEmail(db, "  User@Example.COM ")).resolves.toBe(1);

    expect(findUser).toHaveBeenCalledWith({
      select: { id: true },
      where: { emailHash: getNormalizedHash("user@example.com") },
    });
    expect(deleteUserSessions).toHaveBeenCalledWith(USER_ID);
    expect(deleteSessions).toHaveBeenCalledWith({ where: { userId: USER_ID } });
    expect(revokeKeys).toHaveBeenCalledWith({
      data: { revoked: true },
      where: { userId: USER_ID },
    });
  });

  it("reports zero and touches nothing when no account owns the address", async () => {
    const { db, deleteSessions, revokeKeys } = makeDb();

    await expect(revokeAccessForEmail(db, "nobody@example.com")).resolves.toBe(0);

    expect(deleteUserSessions).not.toHaveBeenCalled();
    expect(deleteSessions).not.toHaveBeenCalled();
    expect(revokeKeys).not.toHaveBeenCalled();
  });

  // breaks when: a storage failure aborts the revoke, leaving the banned address with a usable API key
  it("still revokes API keys when secondary storage is unreachable", async () => {
    authContext.current = Promise.reject(new Error("Session store unavailable"));
    const { db, revokeKeys } = makeDb({ userId: USER_ID });

    await expect(revokeAccessForEmail(db, "banned@example.com")).resolves.toBe(1);

    expect(revokeKeys).toHaveBeenCalledWith({
      data: { revoked: true },
      where: { userId: USER_ID },
    });
  });
});
