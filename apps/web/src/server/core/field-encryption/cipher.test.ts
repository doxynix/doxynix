import { describe, expect, it } from "vitest";

import {
  decryptString,
  encodeEncryptedString,
  encryptString,
  looksEncrypted,
  parseEncryptedString,
} from "./cipher";
import { COMPAT_FIXTURE } from "./compat-fixture";

const RAW_KEY = Buffer.from("0123456789abcdef0123456789abcdef", "utf8");

const envelopeWith = (
  overrides: Partial<
    Record<"algorithm" | "ciphertext" | "fingerprint" | "iv" | "version", string>
  > = {},
): string => {
  const parts = {
    algorithm: "aesgcm256",
    ciphertext: "A".repeat(22),
    fingerprint: "deadbeef",
    iv: "AAAAAAAAAAAAAAAA",
    version: "v1",
    ...overrides,
  };

  return [parts.version, parts.algorithm, parts.fingerprint, parts.iv, parts.ciphertext].join(".");
};

describe("field-encryption cipher", () => {
  it("decrypts a ciphertext produced by prisma-field-encryption 1.6.0", () => {
    const parsed = parseEncryptedString(COMPAT_FIXTURE.ciphertext);

    expect(parsed).not.toBe(false);
    if (parsed === false) {
      return;
    }

    expect(decryptString(COMPAT_FIXTURE.ciphertext, RAW_KEY)).toBe(COMPAT_FIXTURE.plaintext);
  });

  it("encodes the same envelope shape the library produced", () => {
    const produced = encryptString(COMPAT_FIXTURE.plaintext, RAW_KEY, COMPAT_FIXTURE.fingerprint);
    const [version, algorithm, fingerprint, iv, ciphertext] = produced.split(".");

    expect(produced.split(".")).toHaveLength(5);
    expect(version).toBe("v1");
    expect(algorithm).toBe("aesgcm256");
    expect(fingerprint).toBe(COMPAT_FIXTURE.fingerprint);
    expect(iv).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(ciphertext).toMatch(/^[A-Za-z0-9_-]{22,}={0,2}$/);
  });

  it("round-trips arbitrary unicode payloads", () => {
    const plaintext = "Ünïcødé — 日本語 — emoji 🎯 — <script>alert(1)</script>";

    // nosemgrep: javascript.lang.security.audit.unknown-value-with-script-tag.unknown-value-with-script-tag — test fixture, RAW_KEY is a literal Buffer
    expect(decryptString(encryptString(plaintext, RAW_KEY, "deadbeef"), RAW_KEY)).toBe(plaintext);
  });

  it("round-trips an empty string", () => {
    const envelope = encryptString("", RAW_KEY, "deadbeef");

    expect(looksEncrypted(envelope)).toBe(true);
    expect(decryptString(envelope, RAW_KEY)).toBe("");
  });

  it("round-trips a single-byte payload", () => {
    const envelope = encryptString("a", RAW_KEY, "deadbeef");

    expect(looksEncrypted(envelope)).toBe(true);
    expect(decryptString(envelope, RAW_KEY)).toBe("a");
  });

  it("produces a distinct ciphertext each call (random IV)", () => {
    const a = encryptString("same", RAW_KEY, "deadbeef");
    const b = encryptString("same", RAW_KEY, "deadbeef");

    expect(a).not.toBe(b);
  });

  it("rejects a tampered ciphertext via the GCM auth tag", () => {
    const produced = encryptString("secret", RAW_KEY, "deadbeef");
    const parsed = parseEncryptedString(produced);
    if (parsed === false) {
      throw new Error("expected a valid envelope");
    }
    const bytes = Buffer.from(parsed.ciphertext, "base64url");
    bytes[0] = (bytes[0] ?? 0) ^ 0xff;
    const tampered = encodeEncryptedString(
      parsed.fingerprint,
      Buffer.from(parsed.iv, "base64url"),
      bytes,
    );

    expect(() => decryptString(tampered, RAW_KEY)).toThrow(/unable to authenticate/);
  });

  it("does not treat plain values as encrypted", () => {
    for (const plain of ["", "user@example.com", "a.b.c", "12345", "v1.aesgcm256.short"]) {
      expect(looksEncrypted(plain)).toBe(false);
    }

    expect(looksEncrypted(COMPAT_FIXTURE.ciphertext)).toBe(true);
    expect(looksEncrypted(42)).toBe(false);
    expect(looksEncrypted(null)).toBe(false);
  });

  it("round-trips a payload large enough to span the decipher chunk boundary", () => {
    const plaintext = "é".repeat(20_000);

    expect(decryptString(encryptString(plaintext, RAW_KEY, "deadbeef"), RAW_KEY)).toBe(plaintext);
  });

  it("rejects anything that is not a string", () => {
    for (const value of [null, undefined, 42, {}, []]) {
      expect(parseEncryptedString(value as string)).toBe(false);
    }
  });

  it("rejects an envelope written for another version or algorithm", () => {
    expect(parseEncryptedString(envelopeWith({ version: "v2" }))).toBe(false);
    expect(parseEncryptedString(envelopeWith({ algorithm: "aesgcm128" }))).toBe(false);
  });

  it("rejects a fingerprint that is not eight hex characters", () => {
    expect(parseEncryptedString(envelopeWith({ fingerprint: "deadbee" }))).toBe(false);
    expect(parseEncryptedString(envelopeWith({ fingerprint: "zzzzzzzz" }))).toBe(false);
  });

  it("rejects an iv outside the base64url alphabet or of the wrong length", () => {
    expect(parseEncryptedString(envelopeWith({ iv: "AAAA!AAAAAAAAAAA" }))).toBe(false);
    expect(parseEncryptedString(envelopeWith({ iv: "AAAAAAAAAAAAAAA" }))).toBe(false);
  });

  it("rejects a ciphertext outside the base64url alphabet or shorter than an auth tag", () => {
    expect(parseEncryptedString(envelopeWith({ ciphertext: "A".repeat(21) }))).toBe(false);
    expect(parseEncryptedString(envelopeWith({ ciphertext: `${"A".repeat(21)}!` }))).toBe(false);
  });

  it("throws a format error for a value it cannot parse", () => {
    expect(() => decryptString("not-an-envelope", RAW_KEY)).toThrow(/Unknown message format/);
  });

  it("throws a dedicated error when the ciphertext is shorter than the auth tag", () => {
    const envelope = envelopeWith({ ciphertext: `${"A".repeat(20)}==` });

    expect(parseEncryptedString(envelope)).not.toBe(false);
    expect(() => decryptString(envelope, RAW_KEY)).toThrow(/shorter than the auth tag/);
  });

  it("rejects a key that is not 32 bytes", () => {
    expect(() => encryptString("x", Buffer.alloc(31), "deadbeef")).toThrow(
      /Key must be 32 bytes, received 31/,
    );
    expect(() => decryptString(encryptString("x", RAW_KEY, "deadbeef"), Buffer.alloc(33))).toThrow(
      /Key must be 32 bytes, received 33/,
    );
  });

  it("fails authentication when the key does not match the one that encrypted", () => {
    const otherKey = Buffer.from("fedcba9876543210fedcba9876543210", "utf8");

    expect(() => decryptString(encryptString("secret", RAW_KEY, "deadbeef"), otherKey)).toThrow(
      /unable to authenticate/,
    );
  });
});
