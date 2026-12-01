import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/config/env.server", () => ({
  PRISMA_FIELD_ENCRYPTION_HASH_SALT: "unit-test-salt",
}));

import { decryptString, encryptString } from "./cipher";
import { buildFieldEncryptionExtension } from "./extension";
import { fieldEncryptionExtension } from "./index";
import { parseKey } from "./key-internal";

const KEY = `k1.aesgcm256.${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64url")}`;
const ROTATION_KEY = `k1.aesgcm256.${Buffer.from("fedcba9876543210fedcba9876543210").toString("base64url")}`;

type HandlerInput = {
  args: Record<string, unknown>;
  model?: null | string;
  operation: string;
  query: (args: Record<string, unknown>) => Promise<unknown>;
};

type Handler = (input: HandlerInput) => Promise<unknown>;

type ExtensionShape = {
  query: { $allModels: { $allOperations: Handler } };
};

// `Prisma.defineExtension` returns `(client) => client.$extends(config)`, so a client that echoes the
// config hands back the handler without mocking Prisma.
function configOf(encryptionKey: string, decryptionKeys?: readonly string[]): ExtensionShape {
  const { extension } = buildFieldEncryptionExtension(
    decryptionKeys == null ? { encryptionKey } : { decryptionKeys, encryptionKey },
  );
  const install = extension as unknown as (client: {
    $extends: (config: ExtensionShape) => ExtensionShape;
  }) => ExtensionShape;

  return install({ $extends: (config) => config });
}

function handlerFor(encryptionKey: string, decryptionKeys?: readonly string[]): Handler {
  return configOf(encryptionKey, decryptionKeys).query.$allModels.$allOperations;
}

function sentArgsOf(query: ReturnType<typeof vi.fn>): Record<string, unknown> {
  return query.mock.calls[0]?.[0] as Record<string, unknown>;
}

function dataOf(sent: Record<string, unknown>): Record<string, unknown> {
  return sent.data as Record<string, unknown>;
}

function analysisRow() {
  const key = parseKey(KEY);
  const ciphertext = encryptString("document body", key.raw, key.fingerprint);

  return { ciphertext, row: { documents: [{ content: ciphertext }] } };
}

describe("fieldEncryptionExtension", () => {
  it("throws a clear error when the encryption key is malformed", () => {
    expect(() => fieldEncryptionExtension({ encryptionKey: "not-a-key" })).toThrow(
      /Invalid encryption key/,
    );
  });

  it("rejects a key that is absent entirely", () => {
    expect(() => fieldEncryptionExtension({ encryptionKey: "" })).toThrow(
      /No encryption key configured/,
    );
  });

  it("accepts an explicit rotation key list", () => {
    const second = `k1.aesgcm256.${Buffer.from("11111111111111111111111111111111").toString("base64url")}`;

    expect(() =>
      fieldEncryptionExtension({ decryptionKeys: [second], encryptionKey: KEY }),
    ).not.toThrow();
  });

  it("builds without touching Prisma.dmmf", () => {
    // Regression guard: the retired library read `Prisma.dmmf`, which Prisma 7 removes, so the extension must construct with no DMMF access.
    expect(() => fieldEncryptionExtension({ encryptionKey: KEY })).not.toThrow();
  });

  it("round-trips a User email through the shared cipher and keyring", () => {
    const parsed = parseKey(KEY);
    const value = encryptString("user@example.com", parsed.raw, parsed.fingerprint);

    expect(value.startsWith("v1.aesgcm256.")).toBe(true);
    expect(decryptString(value, parsed.raw)).toBe("user@example.com");
  });
});

describe("buildFieldEncryptionExtension", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects an empty key with the documented message", () => {
    // breaks when: the empty-key guard is removed or its message changes.
    expect(() => buildFieldEncryptionExtension({ encryptionKey: "" })).toThrow(
      /No encryption key configured\. Set PRISMA_FIELD_ENCRYPTION_KEY\./,
    );
  });

  it("exposes the parsed primary key and a keychain covering every rotation key", () => {
    const { keys } = buildFieldEncryptionExtension({
      decryptionKeys: [ROTATION_KEY],
      encryptionKey: KEY,
    });
    const primary = parseKey(KEY);
    const rotation = parseKey(ROTATION_KEY);

    expect(keys.key.fingerprint).toBe(primary.fingerprint);
    expect(keys.key.raw).toEqual(primary.raw);
    expect(keys.keychain[primary.fingerprint]?.raw).toEqual(primary.raw);
    expect(keys.keychain[rotation.fingerprint]?.raw).toEqual(rotation.raw);
    expect(Object.keys(keys.keychain)).toHaveLength(2);
  });

  it("passes args through untouched and never decrypts when the model is null", async () => {
    const handler = handlerFor(KEY);
    const foreign = parseKey(ROTATION_KEY);
    const ciphertext = encryptString("user@example.com", foreign.raw, foreign.fingerprint);
    const args = { data: { email: "user@example.com" } };
    const returned = { email: ciphertext };
    const query = vi.fn(async (_args: Record<string, unknown>) => returned);

    const result = await handler({ args, model: null, operation: "create", query });

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]?.[0]).toBe(args);
    expect(result).toBe(returned);
    expect((result as { email: string }).email).toBe(ciphertext);
    expect(args.data.email).toBe("user@example.com");
  });

  it("encrypts the configured field before query runs and leaves other fields alone", async () => {
    const handler = handlerFor(KEY);
    const args = { data: { email: "User@Example.com ", name: "Ada" } };
    const query = vi.fn(async (_args: Record<string, unknown>) => ({ id: "user_1" }));

    await handler({ args, model: "User", operation: "create", query });

    const sent = sentArgsOf(query);
    const data = dataOf(sent);

    // breaks when: encryption moves after `query`, or the clone is dropped and the caller's args are mutated.
    expect(sent).not.toBe(args);
    expect(args.data.email).toBe("User@Example.com ");
    expect(data.name).toBe("Ada");
    expect(typeof data.email).toBe("string");
    expect(data.email).not.toBe("User@Example.com ");
    expect(decryptString(data.email as string, parseKey(KEY).raw)).toBe("User@Example.com ");
  });

  it("writes the same hash for values that differ only by case and padding", async () => {
    const handler = handlerFor(KEY);

    const hashFor = async (email: string) => {
      const query = vi.fn(async (_args: Record<string, unknown>) => null);

      await handler({ args: { data: { email } }, model: "User", operation: "create", query });

      return dataOf(sentArgsOf(query)).emailHash;
    };

    const padded = await hashFor(" User@Example.com ");
    const normalized = await hashFor("user@example.com");

    expect(typeof padded).toBe("string");
    expect(padded).toMatch(/^[\da-f]{64}$/);
    expect(padded).toBe(normalized);
  });

  it("returns the decrypted row the query resolved", async () => {
    const key = parseKey(KEY);
    const ciphertext = encryptString("user@example.com", key.raw, key.fingerprint);
    const handler = handlerFor(KEY);
    const row = { email: ciphertext, id: "user_1" };
    const result = (await handler({
      args: {},
      model: "User",
      operation: "findUnique",
      query: vi.fn(async () => row),
    })) as { email: string; id: string };

    expect(result).toBe(row);
    expect(result.id).toBe("user_1");
    expect(result.email).toBe("user@example.com");
  });

  it("decrypts nested relations when the args carry an include", async () => {
    const { row } = analysisRow();
    const handler = handlerFor(KEY);
    const result = (await handler({
      args: { include: { documents: true } },
      model: "Analysis",
      operation: "findUnique",
      query: vi.fn(async () => row),
    })) as { documents: Array<{ content: string }> };

    expect(result.documents[0]?.content).toBe("document body");
  });

  it("decrypts nested relations when the args carry a select", async () => {
    const { row } = analysisRow();
    const handler = handlerFor(KEY);
    const result = (await handler({
      args: { select: { documents: true } },
      model: "Analysis",
      operation: "findUnique",
      query: vi.fn(async () => row),
    })) as { documents: Array<{ content: string }> };

    expect(result.documents[0]?.content).toBe("document body");
  });

  it("leaves nested ciphertext alone when there is neither include nor select", async () => {
    const { ciphertext, row } = analysisRow();
    const handler = handlerFor(KEY);
    const result = (await handler({
      args: {},
      model: "Analysis",
      operation: "findUnique",
      query: vi.fn(async () => row),
    })) as { documents: Array<{ content: string }> };

    // breaks when: `hasIncludeOrSelect` is hardcoded true, which would traverse a model with no fields.
    expect(result.documents[0]?.content).toBe(ciphertext);
  });

  it("logs a failed decryption with the operation and model and keeps the ciphertext", async () => {
    const handler = handlerFor(KEY);
    const foreign = parseKey(ROTATION_KEY);
    const ciphertext = encryptString("user@example.com", foreign.raw, foreign.fingerprint);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const row = { email: ciphertext };
    const result = (await handler({
      args: {},
      model: "User",
      operation: "findUnique",
      query: vi.fn(async () => row),
    })) as { email: string };

    // breaks when: the error callback throws instead of logging, or writes the ciphertext away.
    expect(result.email).toBe(ciphertext);
    expect(logged).toHaveBeenCalledTimes(1);
    const message = String(logged.mock.calls[0]?.[0]);

    expect(message).toContain("findUnique");
    expect(message).toContain("User");
    expect(message).toContain(foreign.fingerprint);
  });
});
