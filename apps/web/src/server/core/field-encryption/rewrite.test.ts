import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import { decryptString, encryptString, parseEncryptedString } from "./cipher";
import { hashValue } from "./config";
import { parseKey } from "./key-internal";
import { findKeyForMessage, makeKeychain } from "./keyring";
import { decryptOnRead, encryptOnWrite } from "./rewrite";

vi.mock("@/shared/config/env.server", () => ({
  PRISMA_FIELD_ENCRYPTION_HASH_SALT: "unit-test-salt",
}));

const KEY = `k1.aesgcm256.${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64url")}`;
const parsedKey = parseKey(KEY);

const at = (root: unknown, ...keys: string[]): Record<string, unknown> => {
  let cursor: unknown = root;
  for (const key of keys) {
    expect(cursor).toBeTypeOf("object");
    // nosemgrep: javascript.lang.security.audit.prototype-pollution.prototype-pollution-loop.prototype-pollution-loop — walks a local JSON fixture
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor as Record<string, unknown>;
};

// chai's `toThrow(regex)` only checks the message when an Error is thrown; a bare `throw undefined`
// would pass, so capture the value and assert its type before its message.
const thrown = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe("encryptOnWrite", () => {
  it("keeps Prisma null markers instead of collapsing them into empty JSON", () => {
    const out = encryptOnWrite({ data: { payload: Prisma.DbNull } }, "BillingEvent", parsedKey);

    expect((out.data as Record<string, unknown>).payload).toBe(Prisma.DbNull);
  });

  // An aliased payload is legal JSON input; encrypting only the first path would ship the second
  // alias as plaintext. The rewrite mutates in place, so every alias must observe the ciphertext.
  it("encrypts a field reached through two aliases of the same object", () => {
    const shared = { email: "user@example.com" };
    const out = encryptOnWrite({ create: shared, update: shared }, "User", parsedKey);

    const created = (out.create as Record<string, unknown>).email;
    const updated = (out.update as Record<string, unknown>).email;

    expect(created).not.toBe("user@example.com");
    expect(updated).toBe(created);
    expect(parseEncryptedString(created as string)).not.toBe(false);
  });

  it("encrypts a plaintext field on create", () => {
    const out = encryptOnWrite({ data: { email: "user@example.com" } }, "User", parsedKey);

    const value = (out.data as Record<string, unknown>).email;
    expect(typeof value).toBe("string");
    expect(parseEncryptedString(value as string)).not.toBe(false);
    expect(value).not.toBe("user@example.com");
  });

  it("also writes the hash field so lookups keep working", () => {
    const out = encryptOnWrite({ data: { email: "User@Example.com" } }, "User", parsedKey);

    expect((out.data as Record<string, unknown>).emailHash).toBe(
      hashValue("User@Example.com", ["lowercase", "trim"]),
    );
  });

  it("encrypts a field on update", () => {
    const out = encryptOnWrite({ data: { content: "notes" } }, "Document", parsedKey);

    expect(parseEncryptedString((out.data as Record<string, unknown>).content as string)).not.toBe(
      false,
    );
  });

  it("rewrites where.email.equals into where.emailHash.equals", () => {
    const out = encryptOnWrite(
      { where: { email: { equals: "user@example.com" } } },
      "User",
      parsedKey,
    );

    const where = out.where as Record<string, unknown>;
    expect(where.email).toBeUndefined();
    expect(where.emailHash).toEqual({
      equals: hashValue("user@example.com", ["lowercase", "trim"]),
    });
  });

  it("rewrites a bare where.email comparison too", () => {
    const out = encryptOnWrite({ where: { email: "user@example.com" } }, "User", parsedKey);

    expect((out.where as Record<string, unknown>).emailHash).toBe(
      hashValue("user@example.com", ["lowercase", "trim"]),
    );
  });

  it("rewrites an equality nested inside OR, which admin search relies on", () => {
    const out = encryptOnWrite(
      {
        where: {
          OR: [{ name: { contains: "karen" } }, { email: { equals: "karen@example.com" } }],
        },
      },
      "User",
      parsedKey,
    );

    const [first, second] = at(out, "where", "OR") as unknown as Array<Record<string, unknown>>;

    expect(first?.email).toBeUndefined();
    expect(second?.email).toBeUndefined();
    expect(second?.emailHash).toEqual({
      equals: hashValue("karen@example.com", ["lowercase", "trim"]),
    });
  });

  it("drops orderBy on an encrypted field because ciphertext cannot be sorted", () => {
    const out = encryptOnWrite({ orderBy: { email: "asc" } }, "User", parsedKey);

    // Removal leaves an empty but Prisma-valid `orderBy`, matching the previous object-path.del behavior.
    expect(out.orderBy).toEqual({});
  });

  it("drops a descending orderBy on an encrypted field too", () => {
    const out = encryptOnWrite({ orderBy: { email: "desc" } }, "User", parsedKey);

    expect(out.orderBy).toEqual({});
  });

  it("encrypts the literal value desc on an encrypted field instead of mistaking it for a sort direction", () => {
    const out = encryptOnWrite({ data: { email: "desc" } }, "User", parsedKey);
    const data = out.data as Record<string, unknown>;

    expect(parseEncryptedString(data.email as string)).not.toBe(false);
    expect(data.emailHash).toBe(hashValue("desc", ["lowercase", "trim"]));
  });

  it("leaves a null on an encrypted field so Prisma can write SQL NULL", () => {
    const out = encryptOnWrite({ data: { content: null } }, "Document", parsedKey);

    expect(out).toEqual({ data: { content: null } });
  });

  it("does not invent a hash column for an encrypted field that has none", () => {
    const out = encryptOnWrite({ data: { content: "notes" } }, "Document", parsedKey);
    const data = out.data as Record<string, unknown>;

    expect(parseEncryptedString(data.content as string)).not.toBe(false);
    expect(data.contentHash).toBeUndefined();
  });

  it("leaves the input object untouched", () => {
    const args = { data: { email: "user@example.com" } };

    encryptOnWrite(args, "User", parsedKey);

    expect(args.data.email).toBe("user@example.com");
  });

  it("clones null-prototype maps instead of mutating the caller's object", () => {
    const data = Object.assign(Object.create(null) as Record<string, unknown>, {
      email: "user@example.com",
    });

    const out = encryptOnWrite({ data }, "User", parsedKey) as {
      data: Record<string, unknown>;
    };

    expect(data.email).toBe("user@example.com");
    expect(out.data.email).not.toBe("user@example.com");
  });

  it("keeps class instances such as Buffer by reference", () => {
    const bytes = Buffer.from("abc");
    const out = encryptOnWrite(
      { data: { email: "user@example.com", resetToken: bytes } },
      "User",
      parsedKey,
    ) as {
      data: Record<string, unknown>;
    };

    expect(out.data.resetToken).toBe(bytes);
  });

  it("survives a cyclic args object", () => {
    const data: Record<string, unknown> = { email: "user@example.com" };
    data.self = data;

    const out = encryptOnWrite({ data }, "User", parsedKey) as {
      data: Record<string, unknown>;
    };

    expect(out.data.self).toBe(out.data);
  });

  it("ignores models with no encrypted fields", () => {
    const args = { data: { name: "Repo" } };

    expect(encryptOnWrite(args, "Repo", parsedKey)).toEqual(args);
  });

  it("leaves non-encrypted fields on a model that has encrypted fields untouched", () => {
    const args = { data: { name: "Karen" }, where: { id: "user-1" } };

    expect(encryptOnWrite(args, "User", parsedKey)).toEqual(args);
  });

  it("encrypts an encrypted field reached through a nested relation write", () => {
    // `Account` has no encrypted fields of its own, but `User` does, so the walk must follow `data.accounts.create`.
    const out = encryptOnWrite(
      { data: { accounts: { create: { accessToken: "tok", email: "acct@example.com" } } } },
      "User",
      parsedKey,
    );
    const account = at(out, "data", "accounts", "create");

    expect(parseEncryptedString(account.accessToken as string)).not.toBe(false);
    expect(parseEncryptedString(account.email as string)).not.toBe(false);
    expect(account.emailHash).toBe(hashValue("acct@example.com", ["lowercase", "trim"]));
  });

  it("follows a relation from a model with no encrypted fields of its own", () => {
    // `Analysis` has no encrypted fields, but `Document.content` is encrypted, so an early exit there would write the document in plaintext.
    const out = encryptOnWrite(
      { data: { documents: { create: { content: "secret body" } } } },
      "Analysis",
      parsedKey,
    );
    const document = at(out, "data", "documents", "create");

    expect(parseEncryptedString(document.content as string)).not.toBe(false);
  });

  it("rewrites a where clause nested under a relation", () => {
    const out = encryptOnWrite(
      { where: { accounts: { some: { email: "acct@example.com" } } } },
      "User",
      parsedKey,
    );
    const some = at(out, "where", "accounts", "some");

    expect(some.email).toBeUndefined();
    expect(some.emailHash).toBe(hashValue("acct@example.com", ["lowercase", "trim"]));
  });

  it("encrypts a Prisma `set` wrapper and keeps the hash sibling in sync", () => {
    const out = encryptOnWrite({ data: { email: { set: "user@example.com" } } }, "User", parsedKey);
    const data = out.data as Record<string, unknown>;

    expect(parseEncryptedString(data.email as string)).not.toBe(false);
    expect(data.emailHash).toBe(hashValue("user@example.com", ["lowercase", "trim"]));

    const read: { email: string } = { email: data.email as string };
    decryptOnRead(read, "User", true, makeKeychain([KEY]), () => {});

    expect(read.email).toBe("user@example.com");
  });

  it("ignores a set wrapper whose value is not a string", () => {
    const args = { data: { email: { set: 42 } } };

    expect(encryptOnWrite(args, "User", parsedKey)).toEqual(args);
  });

  it("does not treat a filter wrapper outside a where/connect/cursor clause as a filter", () => {
    const args = { data: { email: { equals: "user@example.com" } } };

    expect(encryptOnWrite(args, "User", parsedKey)).toEqual(args);
  });

  it("leaves a filter-shaped object outside a filter clause alone even for an unsupported operator", () => {
    const args = { data: { email: { contains: "user" } } };

    expect(encryptOnWrite(args, "User", parsedKey)).toEqual(args);
  });

  it("leaves a non-plain object on an encrypted field alone", () => {
    const value = new Date(0);
    const out = encryptOnWrite({ data: { email: value } }, "User", parsedKey) as {
      data: Record<string, unknown>;
    };

    expect(out.data.email).toBe(value);
  });

  it("clones an array that references itself without recursing forever", () => {
    const data: Record<string, unknown> = {};
    const list: unknown[] = [data];
    data.list = list;
    list.push(list);

    const out = encryptOnWrite({ data }, "User", parsedKey) as { data: Record<string, unknown> };
    const cloned = out.data.list as unknown[];

    expect(cloned[0]).toBe(out.data);
    expect(cloned[1]).toBe(cloned);
  });

  it("encrypts every element of a nested createMany array", () => {
    const out = encryptOnWrite(
      {
        data: {
          documents: { createMany: { data: [{ content: "one" }, { content: "two" }] } },
        },
      },
      "Analysis",
      parsedKey,
    );
    const documents = at(out, "data", "documents", "createMany", "data") as unknown as Array<
      Record<string, unknown>
    >;

    for (const document of documents) {
      expect(parseEncryptedString(document.content as string)).not.toBe(false);
    }

    const read = { documents: documents.map((doc) => ({ content: doc.content as string })) };
    decryptOnRead(read, "Analysis", true, makeKeychain([KEY]), () => {});

    expect(read.documents.map((doc) => doc.content)).toEqual(["one", "two"]);
  });
});

describe("encryptOnWrite hashed filters", () => {
  const hashOf = (value: string) => hashValue(value, ["lowercase", "trim"]);

  it("preserves not instead of turning it into equality", () => {
    const out = encryptOnWrite(
      { where: { email: { not: "user@example.com" } } },
      "User",
      parsedKey,
    );

    expect(out.where).toEqual({ emailHash: { not: hashOf("user@example.com") } });
  });

  it("keeps equals and not as siblings on the hash field", () => {
    const out = encryptOnWrite(
      { where: { email: { equals: "a@example.com", not: "b@example.com" } } },
      "User",
      parsedKey,
    );

    expect(out.where).toEqual({
      emailHash: { equals: hashOf("a@example.com"), not: hashOf("b@example.com") },
    });
  });

  it("flattens not: { equals } to a negated hash comparison", () => {
    const out = encryptOnWrite(
      { where: { email: { not: { equals: "user@example.com" } } } },
      "User",
      parsedKey,
    );

    expect(out.where).toEqual({ emailHash: { not: hashOf("user@example.com") } });
  });

  it("hashes every element of in and notIn", () => {
    const out = encryptOnWrite(
      { where: { email: { in: ["a@example.com", "b@example.com"] } } },
      "User",
      parsedKey,
    );

    expect(out.where).toEqual({
      emailHash: { in: [hashOf("a@example.com"), hashOf("b@example.com")] },
    });
  });

  it("flattens not: { in } to notIn and not: { notIn } to in", () => {
    const [a, b] = ["a@example.com", "b@example.com"];

    expect(
      encryptOnWrite({ where: { email: { not: { in: [a, b] } } } }, "User", parsedKey).where,
    ).toEqual({ emailHash: { notIn: [hashOf(a), hashOf(b)] } });

    expect(
      encryptOnWrite({ where: { email: { not: { notIn: [a, b] } } } }, "User", parsedKey).where,
    ).toEqual({ emailHash: { in: [hashOf(a), hashOf(b)] } });
  });

  it("allows mode: insensitive only when the hash is lowercase-normalized", () => {
    const out = encryptOnWrite(
      { where: { email: { equals: "USER@Example.com", mode: "insensitive" } } },
      "User",
      parsedKey,
    );

    expect(out.where).toEqual({ emailHash: { equals: hashOf("USER@Example.com") } });

    expect(() =>
      encryptOnWrite(
        { where: { token: { equals: "x", mode: "insensitive" } } },
        "Session",
        parsedKey,
      ),
    ).toThrow(/mode "insensitive"/);
  });

  it("rejects mode: insensitive on an encrypted field with no hash column", () => {
    expect(() =>
      encryptOnWrite(
        { where: { content: { equals: "x", mode: "insensitive" } } },
        "Document",
        parsedKey,
      ),
    ).toThrow(/hash is not lowercase-normalized/);
  });

  it("rewrites a cursor filter to the hash column", () => {
    const out = encryptOnWrite({ cursor: { email: "user@example.com" } }, "User", parsedKey);

    expect(out.cursor).toEqual({ emailHash: hashOf("user@example.com") });
  });

  it("rewrites a connect selector to the hash column", () => {
    const out = encryptOnWrite(
      { data: { accounts: { connect: { email: "acct@example.com" } } } },
      "User",
      parsedKey,
    );
    const connect = at(out, "data", "accounts", "connect");

    expect(connect.email).toBeUndefined();
    expect(connect.emailHash).toBe(hashOf("acct@example.com"));
  });

  it("throws a real Error naming operators a hash column cannot answer", () => {
    for (const operator of [
      "contains",
      "startsWith",
      "endsWith",
      "gt",
      "gte",
      "lt",
      "lte",
      "search",
    ]) {
      const error = thrown(() =>
        encryptOnWrite({ where: { email: { [operator]: "x" } } }, "User", parsedKey),
      );

      expect({ error, operator }).toEqual({ error: expect.any(Error), operator });
      expect({ message: (error as Error | undefined)?.message, operator }).toEqual({
        message: expect.stringContaining(`Unsupported filter operator "${operator}"`),
        operator,
      });
    }
  });

  it("names the filter operators a hash column can answer", () => {
    const error = thrown(() =>
      encryptOnWrite({ where: { email: { contains: "x" } } }, "User", parsedKey),
    );

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("Supported: equals, in, not, notIn");
  });

  it("throws instead of hashing a filter on a field without a hash column", () => {
    expect(() => encryptOnWrite({ where: { content: "secret" } }, "Document", parsedKey)).toThrow(
      /has no hash column; filtering by ciphertext cannot match/,
    );
  });

  it("leaves null filters on encrypted columns alone", () => {
    const args = { where: { accessToken: { not: null } } };

    expect(encryptOnWrite(args, "Account", parsedKey)).toEqual(args);
  });

  it("leaves equals: null on an encrypted column alone", () => {
    const args = { where: { email: { equals: null } } };

    expect(encryptOnWrite(args, "User", parsedKey)).toEqual(args);
  });

  it("rejects equals that is not a string", () => {
    expect(() => encryptOnWrite({ where: { email: { equals: 42 } } }, "User", parsedKey)).toThrow(
      /User\.email\.equals must be a string/,
    );
  });

  it("rejects a not filter that is neither a string nor a plain object", () => {
    expect(() => encryptOnWrite({ where: { email: { not: 42 } } }, "User", parsedKey)).toThrow(
      /User\.email\.not must be a string or a nested filter object/,
    );
    expect(() => encryptOnWrite({ where: { email: { not: [] } } }, "User", parsedKey)).toThrow(
      /User\.email\.not must be a string or a nested filter object/,
    );
  });

  it("recognizes a null-prototype filter wrapper as a plain record", () => {
    const wrapper = Object.assign(Object.create(null) as Record<string, unknown>, {
      equals: "user@example.com",
    });

    const out = encryptOnWrite({ where: { email: wrapper } }, "User", parsedKey);

    expect(out.where).toEqual({
      emailHash: { equals: hashOf("user@example.com") },
    });
  });

  it("ignores an unrecognized filter operator instead of corrupting the query", () => {
    const args = { where: { email: { unlikelyOperator: "x" } } };

    expect(encryptOnWrite(args, "User", parsedKey)).toEqual(args);
  });

  it("leaves in: null on an encrypted column alone", () => {
    const args = { where: { email: { in: null } } };

    expect(encryptOnWrite(args, "User", parsedKey)).toEqual(args);
  });

  it("rejects in and notIn values that are not arrays of strings", () => {
    expect(() => encryptOnWrite({ where: { email: { in: [1, 2] } } }, "User", parsedKey)).toThrow(
      /User\.email\.in must be an array of strings/,
    );
    expect(() =>
      encryptOnWrite({ where: { email: { notIn: ["a", 2] } } }, "User", parsedKey),
    ).toThrow(/User\.email\.notIn must be an array of strings/);
  });

  it("leaves an empty not object alone", () => {
    const args = { where: { email: { not: {} } } };

    expect(encryptOnWrite(args, "User", parsedKey)).toEqual(args);
  });

  it("rejects a not object that carries more than one operator", () => {
    expect(() =>
      encryptOnWrite(
        { where: { email: { not: { equals: "a@example.com", in: ["b@example.com"] } } } },
        "User",
        parsedKey,
      ),
    ).toThrow(/User\.email\.not must contain exactly one operator/);
  });

  it("leaves a nested not operator whose value is null alone", () => {
    const args = { where: { email: { not: { equals: null } } } };

    expect(encryptOnWrite(args, "User", parsedKey)).toEqual(args);
  });

  it("rejects the wrong value type inside a nested not filter", () => {
    expect(() =>
      encryptOnWrite({ where: { email: { not: { equals: 42 } } } }, "User", parsedKey),
    ).toThrow(/User\.email\.not\.equals must be a string/);
    expect(() =>
      encryptOnWrite({ where: { email: { not: { in: "a@example.com" } } } }, "User", parsedKey),
    ).toThrow(/User\.email\.not\.in must be an array of strings/);
    expect(() =>
      encryptOnWrite({ where: { email: { not: { notIn: "a@example.com" } } } }, "User", parsedKey),
    ).toThrow(/User\.email\.not\.notIn must be an array of strings/);
  });

  it("rejects a doubly nested not filter", () => {
    expect(() =>
      encryptOnWrite({ where: { email: { not: { not: "a@example.com" } } } }, "User", parsedKey),
    ).toThrow(/not\.not is not supported/);
  });

  it("rejects an unsupported operator inside a nested not filter", () => {
    expect(() =>
      encryptOnWrite({ where: { email: { not: { contains: "a" } } } }, "User", parsedKey),
    ).toThrow(/Unsupported filter operator "contains"/);
  });

  it("rejects an operator a nested not filter cannot carry", () => {
    expect(() =>
      encryptOnWrite({ where: { email: { not: { mode: "insensitive" } } } }, "User", parsedKey),
    ).toThrow(/not has unsupported operator "mode"/);
  });

  it("treats mode: default and mode: null as no mode", () => {
    const withDefault = encryptOnWrite(
      { where: { email: { equals: "USER@example.com", mode: "default" } } },
      "User",
      parsedKey,
    );
    const withNull = encryptOnWrite(
      { where: { email: { equals: "USER@example.com", mode: null } } },
      "User",
      parsedKey,
    );

    expect(withDefault.where).toEqual({ emailHash: { equals: hashOf("USER@example.com") } });
    expect(withNull.where).toEqual({ emailHash: { equals: hashOf("USER@example.com") } });
  });

  it("rejects an unknown mode", () => {
    expect(() =>
      encryptOnWrite({ where: { email: { mode: "bogus" } } }, "User", parsedKey),
    ).toThrow(/mode must be "insensitive" or "default"/);
  });

  it("refuses to treat a set wrapper under where as a filter", () => {
    expect(() =>
      encryptOnWrite({ where: { email: { set: "user@example.com" } } }, "User", parsedKey),
    ).toThrow(/set is not a filter operator/);
  });
});

describe("decryptOnRead", () => {
  const keychain = makeKeychain([KEY]);

  it("decrypts an encrypted field back to plaintext", () => {
    const value = encryptString("user@example.com", parsedKey.raw, parsedKey.fingerprint);
    const result = { email: value, id: "u1" };

    decryptOnRead(result, "User", true, keychain, () => {});

    expect(result.email).toBe("user@example.com");
    expect(result.id).toBe("u1");
  });

  it("decrypts a model's own encrypted field without an include or select", () => {
    const value = encryptString("plain-select@example.com", parsedKey.raw, parsedKey.fingerprint);
    const result = { email: value };

    decryptOnRead(result, "User", false, keychain, () => {});

    expect(result.email).toBe("plain-select@example.com");
  });

  it("leaves an encrypted-looking value on a key that is not an encrypted field", () => {
    const value = encryptString("not-a-field", parsedKey.raw, parsedKey.fingerprint);
    const result = { name: value };

    decryptOnRead(result, "User", true, keychain, () => {});

    expect(result.name).toBe(value);
  });

  it("leaves plaintext values alone instead of failing to decrypt them", () => {
    const result = { email: "already-plain@example.com" };
    const errors: string[] = [];

    decryptOnRead(result, "User", true, keychain, (message) => errors.push(message));

    expect(result.email).toBe("already-plain@example.com");
    expect(errors).toEqual([]);
  });

  it("skips work entirely when the model is untouched and nothing is included", () => {
    const result = { id: "r1" };

    decryptOnRead(result, "Repo", false, keychain, () => {});

    expect(result).toEqual({ id: "r1" });
  });

  it("reports a missing key instead of silently returning ciphertext", () => {
    const foreign = `k1.aesgcm256.${Buffer.from("ffffffffffffffffffffffffffffffff").toString("base64url")}`;
    const value = encryptString("secret", parseKey(foreign).raw, parseKey(foreign).fingerprint);
    const errors: string[] = [];

    decryptOnRead({ email: value }, "User", true, keychain, (m) => errors.push(m));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/No key available/);

    const held: { email: string } = { email: value };
    decryptOnRead(held, "User", true, keychain, () => {});
    expect(held.email).toBe(value);
  });

  it("decrypts through an included relation", () => {
    const result = {
      accounts: [{ accessToken: encryptString("tok", parsedKey.raw, parsedKey.fingerprint) }],
      email: encryptString("me@example.com", parsedKey.raw, parsedKey.fingerprint),
    };

    decryptOnRead(result, "User", true, keychain, () => {});

    const [firstAccount] = result.accounts;

    expect(result.email).toBe("me@example.com");
    expect(firstAccount?.accessToken).toBe("tok");
  });

  it("resolves the rotation key from the message fingerprint", () => {
    const oldKey = `k1.aesgcm256.${Buffer.from("11111111111111111111111111111111").toString("base64url")}`;
    const oldParsed = parseKey(oldKey);
    const rotated = makeKeychain([KEY, oldKey]);
    const value = encryptString("legacy", oldParsed.raw, oldParsed.fingerprint);
    const result = { email: value };

    decryptOnRead(result, "User", true, rotated, () => {});

    expect(result.email).toBe("legacy");
    expect(findKeyForMessage(oldParsed.fingerprint, rotated).fingerprint).toBe(
      oldParsed.fingerprint,
    );
  });

  it("decrypts a relation included from a model with no encrypted fields of its own", () => {
    const content = encryptString("body", parsedKey.raw, parsedKey.fingerprint);
    const result = { documents: [{ content }] };

    decryptOnRead(result, "Analysis", true, keychain, () => {});

    expect(result.documents[0]?.content).toBe("body");
  });

  it("leaves nested ciphertext untouched when the caller selected nothing", () => {
    const content = encryptString("body", parsedKey.raw, parsedKey.fingerprint);
    const result = { documents: [{ content }] };

    decryptOnRead(result, "Analysis", false, keychain, () => {});

    expect(result.documents[0]?.content).toBe(content);
  });
});

describe("key rotation", () => {
  const OLD_KEY = `k1.aesgcm256.${Buffer.from("11111111111111111111111111111111").toString("base64url")}`;
  const oldParsed = parseKey(OLD_KEY);

  it("reads under the old key and re-encrypts under the new one", () => {
    const legacy = encryptString("legacy@example.com", oldParsed.raw, oldParsed.fingerprint);
    const read = { email: legacy };

    decryptOnRead(read, "User", true, makeKeychain([KEY, OLD_KEY]), () => {});

    expect(read.email).toBe("legacy@example.com");

    const rewritten = encryptOnWrite({ data: { email: read.email } }, "User", parsedKey) as {
      data: Record<string, unknown>;
    };
    const envelope = rewritten.data.email as string;
    const parsed = parseEncryptedString(envelope);

    expect(parsed).not.toBe(false);
    if (parsed === false) {
      return;
    }

    expect(parsed.fingerprint).toBe(parsedKey.fingerprint);
    expect(decryptString(envelope, parsedKey.raw)).toBe("legacy@example.com");
    expect(() => decryptString(envelope, oldParsed.raw)).toThrow(/unable to authenticate/);
  });
});
