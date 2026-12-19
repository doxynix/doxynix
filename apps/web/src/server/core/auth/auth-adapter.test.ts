import { describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

import { createAdapterInstance } from "./auth-adapter";

vi.mock("@/server/core/db", () => ({ prisma: {} }));

type FakeFn = ReturnType<typeof vi.fn>;

interface FakeDelegate {
  count: FakeFn;
  create: FakeFn;
  delete: FakeFn;
  deleteMany: FakeFn;
  findFirst: FakeFn;
  findMany: FakeFn;
  update: FakeFn;
  updateMany: FakeFn;
  updateManyAndReturn: FakeFn;
}

interface FakeClient {
  account: FakeDelegate;
  session: FakeDelegate;
  twoFactor: FakeDelegate;
  user: FakeDelegate;
  verification: FakeDelegate;
}

const SHA256_HEX = /^[\da-f]{64}$/;
const EXPIRES_AT = new Date("2026-11-30T00:00:00.000Z");

const buildDelegate = (): FakeDelegate => ({
  count: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  deleteMany: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  updateManyAndReturn: vi.fn(),
});

const buildClient = (): FakeClient => ({
  account: buildDelegate(),
  session: buildDelegate(),
  twoFactor: buildDelegate(),
  user: buildDelegate(),
  verification: buildDelegate(),
});

const buildAdapter = (client: FakeClient) => createAdapterInstance(client as unknown as DbClient);

const callArg = <T>(fn: FakeFn, index = 0): T => fn.mock.calls[index]?.[0] as T;

const dataArg = (fn: FakeFn, index = 0): Record<string, unknown> =>
  callArg<{ data: unknown }>(fn, index).data as Record<string, unknown>;

const whereArg = (fn: FakeFn, index = 0): Record<string, unknown> =>
  callArg<{ where: unknown }>(fn, index).where as Record<string, unknown>;

async function captureEmailHash(email: string): Promise<unknown> {
  const client = buildClient();
  client.user.create.mockResolvedValue({ id: "user-1" });

  await buildAdapter(client).create({ data: { email, name: "Ada" }, model: "user" });

  return dataArg(client.user.create).emailHash;
}

describe("adapter model routing", () => {
  it("routes the legacy verification_tokens model to the verification delegate", async () => {
    const client = buildClient();
    client.verification.findFirst.mockResolvedValue(null);

    await buildAdapter(client).findOne({
      model: "verification_tokens",
      where: [{ field: "identifier", value: "ada@example.com" }],
    });

    expect(client.verification.findFirst).toHaveBeenCalledWith({
      where: { identifierHash: expect.stringMatching(SHA256_HEX) },
    });
  });

  it("passes a plugin model key straight to the matching prisma delegate", async () => {
    const client = buildClient();
    client.twoFactor.count.mockResolvedValue(1);

    await buildAdapter(client).count({
      model: "twoFactor",
      where: [{ field: "userId", value: "user-1" }],
    });

    expect(client.twoFactor.count).toHaveBeenCalledOnce();
  });
});

describe("adapter create", () => {
  it("writes the email hash next to the encrypted email", async () => {
    const client = buildClient();
    client.user.create.mockResolvedValue({ id: "user-1" });

    await buildAdapter(client).create({
      data: { email: "ada@example.com", name: "Ada" },
      model: "user",
    });

    expect(dataArg(client.user.create)).toStrictEqual({
      email: "ada@example.com",
      emailHash: expect.stringMatching(SHA256_HEX),
      name: "Ada",
    });
  });

  it("collapses case, provider subaddress and surrounding spaces into one email hash", async () => {
    const [tagged, plain, googlemail] = await Promise.all([
      captureEmailHash("  Ada+Lovelace@Gmail.com "),
      captureEmailHash("ada@gmail.com"),
      captureEmailHash("ada@googlemail.com"),
    ]);

    expect(tagged).toBe(plain);
    expect(googlemail).toBe(plain);
  });

  it("keeps a subaddress that a non-subaddress provider treats as a separate mailbox", async () => {
    const [tagged, plain] = await Promise.all([
      captureEmailHash("ada+news@example.com"),
      captureEmailHash("ada@example.com"),
    ]);

    expect(tagged).not.toBe(plain);
  });

  it("writes no email hash when the account has no email", async () => {
    const client = buildClient();
    client.user.create.mockResolvedValue({ id: "user-1" });

    await buildAdapter(client).create({ data: { email: null, name: "Ada" }, model: "user" });

    expect(dataArg(client.user.create)).toStrictEqual({ email: null, name: "Ada" });
  });

  it("keeps the session token for the encryption layer and hashes it for lookup", async () => {
    const client = buildClient();
    client.session.create.mockResolvedValue({ id: "session-1" });

    await buildAdapter(client).create({
      data: {
        expiresAt: EXPIRES_AT,
        ipAddress: "203.0.113.4",
        token: "session-token-abc",
        userAgent: "curl/8.4.0",
        userId: "user-1",
      },
      model: "session",
    });

    const data = dataArg(client.session.create);

    expect(data).toStrictEqual({
      expiresAt: EXPIRES_AT,
      ipAddress: "203.0.113.4",
      token: "session-token-abc",
      tokenHash: expect.stringMatching(SHA256_HEX),
      userAgent: "curl/8.4.0",
      userId: "user-1",
    });
    expect(data.expiresAt).toBe(EXPIRES_AT);
  });

  it("stores an empty avatar as null and keeps a real avatar url", async () => {
    const client = buildClient();
    client.user.create.mockResolvedValue({ id: "user-1" });
    const adapter = buildAdapter(client);

    await adapter.create({ data: { email: null, image: "", name: "Ada" }, model: "user" });
    await adapter.create({
      data: { email: null, image: "https://cdn.example.com/ada.png", name: "Grace" },
      model: "user",
    });

    expect(dataArg(client.user.create, 0).image).toBeNull();
    expect(dataArg(client.user.create, 1).image).toBe("https://cdn.example.com/ada.png");
  });

  it("returns the stored row including the database defaults", async () => {
    const client = buildClient();
    const row = { email: "ada@example.com", emailVerified: false, id: "user-1", role: "USER" };
    client.user.create.mockResolvedValue(row);

    await expect(
      buildAdapter(client).create({
        data: { email: "ada@example.com", name: "Ada" },
        model: "user",
      }),
    ).resolves.toBe(row);
  });

  it("propagates a unique constraint failure from the write", async () => {
    const client = buildClient();
    client.user.create.mockRejectedValue(
      new Error("Unique constraint failed on the fields: (`email_hash`)"),
    );

    await expect(
      buildAdapter(client).create({
        data: { email: "ada@example.com", name: "Ada" },
        model: "user",
      }),
    ).rejects.toThrow(/Unique constraint failed on the fields/);
  });
});

describe("adapter findOne", () => {
  it("filters users by the email hash and never by the encrypted email column", async () => {
    const client = buildClient();
    client.user.findFirst.mockResolvedValue(null);

    await buildAdapter(client).findOne({
      model: "user",
      where: [{ field: "email", value: "ada@example.com" }],
    });

    const where = whereArg(client.user.findFirst);

    expect(where).toStrictEqual({ emailHash: expect.stringMatching(SHA256_HEX) });
    expect(Object.keys(where)).toStrictEqual(["emailHash"]);
  });

  it("queries with the same email hash that create wrote, after normalization", async () => {
    const client = buildClient();
    client.user.create.mockResolvedValue({ id: "user-1" });
    client.user.findFirst.mockResolvedValue({ id: "user-1" });
    const adapter = buildAdapter(client);

    await adapter.create({ data: { email: "Ada@Example.com", name: "Ada" }, model: "user" });
    await adapter.findOne({
      model: "user",
      where: [{ field: "email", value: "  ADA@EXAMPLE.COM " }],
    });

    const written = dataArg(client.user.create).emailHash;

    expect(written).toMatch(SHA256_HEX);
    expect(whereArg(client.user.findFirst).emailHash).toBe(written);
  });

  it("looks sessions up by the same token hash create wrote", async () => {
    const client = buildClient();
    const session = {
      expiresAt: EXPIRES_AT,
      id: "session-1",
      token: "Session-Token-ABC",
      userId: "user-1",
    };
    client.session.create.mockResolvedValue(session);
    client.session.findFirst.mockResolvedValue(session);
    const adapter = buildAdapter(client);

    await adapter.create({
      data: { expiresAt: EXPIRES_AT, token: "Session-Token-ABC", userId: "user-1" },
      model: "session",
    });
    await adapter.findOne({
      model: "session",
      where: [{ field: "token", value: "Session-Token-ABC" }],
    });

    const written = dataArg(client.session.create).tokenHash;

    expect(written).toMatch(SHA256_HEX);
    expect(whereArg(client.session.findFirst).tokenHash).toBe(written);
  });

  it("hashes the token case-sensitively", async () => {
    const client = buildClient();
    client.session.findFirst.mockResolvedValue(null);
    const adapter = buildAdapter(client);

    await adapter.findOne({ model: "session", where: [{ field: "token", value: "abc123" }] });
    await adapter.findOne({ model: "session", where: [{ field: "token", value: "ABC123" }] });

    expect(whereArg(client.session.findFirst, 0).tokenHash).not.toBe(
      whereArg(client.session.findFirst, 1).tokenHash,
    );
  });

  it("merges several conditions into one prisma where clause", async () => {
    const client = buildClient();
    client.user.findFirst.mockResolvedValue(null);

    await buildAdapter(client).findOne({
      model: "user",
      where: [
        { field: "email", value: "ada@example.com" },
        { field: "emailVerified", value: false },
      ],
    });

    expect(whereArg(client.user.findFirst)).toStrictEqual({
      emailHash: expect.stringMatching(SHA256_HEX),
      emailVerified: false,
    });
  });

  it("keeps an id lookup as-is", async () => {
    const client = buildClient();
    client.session.findFirst.mockResolvedValue(null);

    await buildAdapter(client).findOne({
      model: "session",
      where: [{ field: "id", value: "a1b2c3d4" }],
    });

    expect(callArg<{ where: unknown }>(client.session.findFirst)).toStrictEqual({
      where: { id: "a1b2c3d4" },
    });
  });

  it("maps the in operator to the prisma in filter", async () => {
    const client = buildClient();
    client.session.findFirst.mockResolvedValue(null);

    await buildAdapter(client).findOne({
      model: "session",
      where: [{ field: "userId", operator: "in", value: ["user-1", "user-2"] }],
    });

    expect(whereArg(client.session.findFirst)).toStrictEqual({
      userId: { in: ["user-1", "user-2"] },
    });
  });

  it("returns null when no row matches", async () => {
    const client = buildClient();
    client.user.findFirst.mockResolvedValue(null);

    await expect(
      buildAdapter(client).findOne({
        model: "user",
        where: [{ field: "email", value: "nobody@example.com" }],
      }),
    ).resolves.toBeNull();
  });

  it("returns the matched row untouched", async () => {
    const client = buildClient();
    const row = { email: "ada@example.com", emailVerified: true, id: "user-1" };
    client.user.findFirst.mockResolvedValue(row);

    await expect(
      buildAdapter(client).findOne({ model: "user", where: [{ field: "id", value: "user-1" }] }),
    ).resolves.toBe(row);
  });
});

describe("adapter findMany", () => {
  it("forwards the limit and offset window and returns the rows unchanged", async () => {
    const client = buildClient();
    const rows = [{ id: "session-1" }, { id: "session-2" }];
    client.session.findMany.mockResolvedValue(rows);

    await expect(
      buildAdapter(client).findMany({
        limit: 2,
        model: "session",
        offset: 4,
        where: [{ field: "userId", value: "user-1" }],
      }),
    ).resolves.toBe(rows);

    expect(client.session.findMany).toHaveBeenCalledWith({
      skip: 4,
      take: 2,
      where: { userId: "user-1" },
    });
  });

  it("translates sortBy into a Prisma orderBy so the latest token wins", async () => {
    const client = buildClient();
    client.verification.findMany.mockResolvedValue([{ id: "token-2" }]);

    await expect(
      buildAdapter(client).findMany({
        limit: 1,
        model: "verification",
        sortBy: { direction: "desc", field: "createdAt" },
        where: [{ field: "identifier", value: "user@example.com" }],
      }),
    ).resolves.toEqual([{ id: "token-2" }]);

    expect(client.verification.findMany).toHaveBeenCalledWith({
      orderBy: { createdAt: "desc" },
      take: 1,
      where: { identifierHash: expect.stringMatching(SHA256_HEX) },
    });
  });

  it("omits take and skip when the caller asks for no window", async () => {
    const client = buildClient();
    client.session.findMany.mockResolvedValue([]);

    await buildAdapter(client).findMany({ model: "session" });

    expect(client.session.findMany).toHaveBeenCalledWith({ where: undefined });
  });

  it("hashes the filter on a paged read", async () => {
    const client = buildClient();
    client.user.findMany.mockResolvedValue([]);

    await buildAdapter(client).findMany({
      limit: 1,
      model: "user",
      where: [{ field: "email", value: "ada@example.com" }],
    });

    expect(callArg<{ take: number; where: unknown }>(client.user.findMany)).toStrictEqual({
      take: 1,
      where: { emailHash: expect.stringMatching(SHA256_HEX) },
    });
  });
});

describe("adapter update", () => {
  it("returns null and writes nothing when no row matches", async () => {
    const client = buildClient();
    client.user.findFirst.mockResolvedValue(null);

    await expect(
      buildAdapter(client).update({
        model: "user",
        update: { name: "Ada" },
        where: [{ field: "email", value: "ada@example.com" }],
      }),
    ).resolves.toBeNull();

    expect(client.user.update).not.toHaveBeenCalled();
  });

  it("targets the matched row id instead of the caller's filter", async () => {
    const client = buildClient();
    client.session.findFirst.mockResolvedValue({ id: "session-2" });
    client.session.update.mockResolvedValue({ id: "session-2" });

    await buildAdapter(client).update({
      model: "session",
      update: { ipAddress: "203.0.113.9" },
      where: [{ field: "userId", value: "user-1" }],
    });

    expect(client.session.update).toHaveBeenCalledWith({
      data: { ipAddress: "203.0.113.9" },
      where: { id: "session-2" },
    });
  });

  it("rehashes the email when the address changes", async () => {
    const client = buildClient();
    client.user.findFirst.mockResolvedValue({ id: "user-1" });
    client.user.update.mockResolvedValue({ id: "user-1" });

    await buildAdapter(client).update({
      model: "user",
      update: { email: "Grace@Example.com" },
      where: [{ field: "id", value: "user-1" }],
    });

    expect(dataArg(client.user.update)).toStrictEqual({
      email: "Grace@Example.com",
      emailHash: await captureEmailHash("grace@example.com"),
    });
    expect(client.user.findFirst).not.toHaveBeenCalled();
    expect(client.user.update).toHaveBeenCalledWith({
      data: {
        email: "Grace@Example.com",
        emailHash: expect.stringMatching(SHA256_HEX),
      },
      where: { id: "user-1" },
    });
  });

  it("leaves a profile update without an email untouched apart from the empty avatar", async () => {
    const client = buildClient();
    client.user.findFirst.mockResolvedValue({ id: "user-1" });
    client.user.update.mockResolvedValue({ id: "user-1" });

    await buildAdapter(client).update({
      model: "user",
      update: { emailVerified: true, image: "", name: "Ada" },
      where: [{ field: "id", value: "user-1" }],
    });

    expect(dataArg(client.user.update)).toStrictEqual({
      emailVerified: true,
      image: null,
      name: "Ada",
    });
    expect(client.user.findFirst).not.toHaveBeenCalled();
    expect(client.user.update).toHaveBeenCalledWith({
      data: {
        emailVerified: true,
        image: null,
        name: "Ada",
      },
      where: { id: "user-1" },
    });
  });

  it("returns null without a pre-read when a direct id update hits P2025", async () => {
    const client = buildClient();
    client.user.update.mockRejectedValue(
      Object.assign(new Error("record not found"), { code: "P2025" }),
    );

    await expect(
      buildAdapter(client).update({
        model: "user",
        update: { name: "Ada" },
        where: [{ field: "id", value: "missing" }],
      }),
    ).resolves.toBeNull();

    expect(client.user.findFirst).not.toHaveBeenCalled();
  });
});

describe("adapter bulk writes", () => {
  it("updateMany returns the affected count and hashes the filter", async () => {
    const client = buildClient();
    client.account.updateMany.mockResolvedValue({ count: 2 });

    await expect(
      buildAdapter(client).updateMany({
        model: "account",
        update: { name: "Ada" },
        where: [{ field: "email", value: "ada@example.com" }],
      }),
    ).resolves.toBe(2);

    expect(client.account.updateMany).toHaveBeenCalledWith({
      data: { name: "Ada" },
      where: { emailHash: expect.stringMatching(SHA256_HEX) },
    });
  });

  it("deleteMany returns the affected count", async () => {
    const client = buildClient();
    client.session.deleteMany.mockResolvedValue({ count: 3 });

    await expect(
      buildAdapter(client).deleteMany({
        model: "session",
        where: [{ field: "token", value: "session-token-abc" }],
      }),
    ).resolves.toBe(3);

    expect(whereArg(client.session.deleteMany)).toStrictEqual({
      tokenHash: expect.stringMatching(SHA256_HEX),
    });
  });

  it("count returns the delegate's total for the filter", async () => {
    const client = buildClient();
    client.user.count.mockResolvedValue(5);

    await expect(
      buildAdapter(client).count({
        model: "user",
        where: [{ field: "email", value: "ada@example.com" }],
      }),
    ).resolves.toBe(5);

    expect(client.user.count).toHaveBeenCalledWith({
      where: { emailHash: expect.stringMatching(SHA256_HEX) },
    });
  });

  it("counts every row when no condition is given", async () => {
    const client = buildClient();
    client.user.count.mockResolvedValue(9);

    await expect(buildAdapter(client).count({ model: "user" })).resolves.toBe(9);

    expect(client.user.count).toHaveBeenCalledWith({ where: {} });
  });
});

describe("adapter delete", () => {
  it("deletes the matched rows in one statement and resolves", async () => {
    const client = buildClient();
    client.session.deleteMany.mockResolvedValue({ count: 1 });

    await expect(
      buildAdapter(client).delete({
        model: "session",
        where: [{ field: "token", value: "session-token-abc" }],
      }),
    ).resolves.toBeUndefined();

    expect(client.session.deleteMany).toHaveBeenCalledWith({
      where: { tokenHash: expect.stringMatching(SHA256_HEX) },
    });
    expect(client.session.findFirst).not.toHaveBeenCalled();
    expect(client.session.delete).not.toHaveBeenCalled();
  });

  // breaks when: delete goes back to findFirst + delete, which throws P2025 when a concurrent
  // logout removes the session between the two statements.
  it("resolves when a concurrent delete already removed the row", async () => {
    const client = buildClient();
    client.session.deleteMany.mockResolvedValue({ count: 0 });

    await expect(
      buildAdapter(client).delete({
        model: "session",
        where: [{ field: "id", value: "missing" }],
      }),
    ).resolves.toBeUndefined();
  });
});

describe("adapter consumeOne", () => {
  it("returns the consumed verification token and deletes it by id", async () => {
    const client = buildClient();
    const row = { id: "verification-1", identifier: "ada@example.com", value: "code-1" };
    client.verification.findFirst.mockResolvedValue(row);

    await expect(
      buildAdapter(client).consumeOne({
        model: "verification",
        where: [{ field: "identifier", value: "ada@example.com" }],
      }),
    ).resolves.toBe(row);

    expect(client.verification.delete).toHaveBeenCalledWith({ where: { id: "verification-1" } });
  });

  it("returns null without deleting when the token was already consumed", async () => {
    const client = buildClient();
    client.verification.findFirst.mockResolvedValue(null);

    await expect(
      buildAdapter(client).consumeOne({
        model: "verification",
        where: [{ field: "value", value: "code-1" }],
      }),
    ).resolves.toBeNull();

    expect(client.verification.delete).not.toHaveBeenCalled();
  });

  it("returns null when a concurrent consumer deleted the row first", async () => {
    const client = buildClient();
    client.verification.findFirst.mockResolvedValue({ id: "verification-1" });
    client.verification.delete.mockRejectedValue(
      Object.assign(new Error("record not found"), { code: "P2025" }),
    );

    await expect(
      buildAdapter(client).consumeOne({
        model: "verification",
        where: [{ field: "value", value: "code-1" }],
      }),
    ).resolves.toBeNull();
  });
});

describe("adapter incrementOne", () => {
  it("returns null and writes nothing when no row matches", async () => {
    const client = buildClient();
    client.twoFactor.findFirst.mockResolvedValue(null);

    await expect(
      buildAdapter(client).incrementOne({
        increment: { attempts: 1 },
        model: "twoFactor",
        where: [{ field: "userId", value: "user-1" }],
      }),
    ).resolves.toBeNull();

    expect(client.twoFactor.updateMany).not.toHaveBeenCalled();
  });

  it("applies the increments and the hashed set in one update by id", async () => {
    const client = buildClient();
    client.twoFactor.findFirst.mockResolvedValue({ id: "two-factor-1" });
    client.twoFactor.updateMany.mockResolvedValue({ count: 1 });

    await buildAdapter(client).incrementOne({
      increment: { attempts: 1 },
      model: "twoFactor",
      set: { token: "next-token" },
      where: [{ field: "userId", value: "user-1" }],
    });

    expect(client.twoFactor.updateMany).toHaveBeenCalledWith({
      data: {
        attempts: { increment: 1 },
        token: "next-token",
        tokenHash: expect.stringMatching(SHA256_HEX),
      },
      where: { AND: [{ id: "two-factor-1" }, { userId: "user-1" }] },
    });
  });

  it("applies increments atomically in one update when the where names an id", async () => {
    const client = buildClient();
    client.twoFactor.updateManyAndReturn.mockResolvedValue([{ attempts: 3, id: "two-factor-1" }]);

    await expect(
      buildAdapter(client).incrementOne({
        increment: { attempts: 2 },
        model: "twoFactor",
        where: [{ field: "id", value: "two-factor-1" }],
      }),
    ).resolves.toStrictEqual({ attempts: 3, id: "two-factor-1" });

    expect(client.twoFactor.findFirst).not.toHaveBeenCalled();
    expect(client.twoFactor.updateMany).not.toHaveBeenCalled();
    expect(client.twoFactor.updateManyAndReturn).toHaveBeenCalledWith({
      data: { attempts: { increment: 2 } },
      where: { id: "two-factor-1" },
    });
  });

  it("applies an id-and-guard increment atomically and returns null on an empty result", async () => {
    const client = buildClient();
    client.twoFactor.updateManyAndReturn.mockResolvedValueOnce([]);

    await expect(
      buildAdapter(client).incrementOne({
        increment: { attempts: 1 },
        model: "twoFactor",
        where: [
          { field: "id", value: "two-factor-1" },
          { field: "attempts", operator: "lt", value: 5 },
        ],
      }),
    ).resolves.toBeNull();

    expect(client.twoFactor.updateManyAndReturn).toHaveBeenCalledWith({
      data: { attempts: { increment: 1 } },
      where: { attempts: { lt: 5 }, id: "two-factor-1" },
    });
    expect(client.twoFactor.updateMany).not.toHaveBeenCalled();
  });

  it("returns null when the guard no longer matches at update time", async () => {
    const client = buildClient();
    client.twoFactor.findFirst.mockResolvedValue({ id: "two-factor-1" });
    client.twoFactor.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      buildAdapter(client).incrementOne({
        increment: { attempts: 1 },
        model: "twoFactor",
        where: [{ field: "attempts", operator: "lt", value: 5 }],
      }),
    ).resolves.toBeNull();
  });
});

describe("adapter transaction", () => {
  it("binds the callback to the transaction client", async () => {
    const client = buildClient();
    const txClient = buildClient();
    const root = {
      ...client,
      $transaction: vi.fn((callback: (tx: FakeClient) => Promise<unknown>) => callback(txClient)),
    };

    const result = await buildAdapter(root).transaction(async (tx) => {
      await tx.findOne({ model: "user", where: [{ field: "id", value: "user-1" }] });
      return "committed";
    });

    expect(result).toBe("committed");
    expect(root.$transaction).toHaveBeenCalledOnce();
    expect(txClient.user.findFirst).toHaveBeenCalledOnce();
    expect(client.user.findFirst).not.toHaveBeenCalled();
  });

  it("runs inline when the client has no transaction support", async () => {
    const client = buildClient();
    client.user.count.mockResolvedValue(7);

    await expect(
      buildAdapter(client).transaction(async (tx) => tx.count({ model: "user" })),
    ).resolves.toBe(7);

    expect(client.user.count).toHaveBeenCalledWith({ where: {} });
  });
});
