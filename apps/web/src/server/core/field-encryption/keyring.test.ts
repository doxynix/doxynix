import { describe, expect, it } from "vitest";

import { COMPAT_FIXTURE } from "./compat-fixture";
import { parseKey } from "./key-internal";
import { findKeyForMessage, makeKeychain } from "./keyring";

describe("field-encryption keyring", () => {
  it("derives the same fingerprint the library reported", () => {
    const parsed = parseKey(COMPAT_FIXTURE.KEY);

    expect(parsed.fingerprint).toBe(COMPAT_FIXTURE.fingerprint);
  });

  it("decodes the same raw key bytes the library decoded", () => {
    const parsed = parseKey(COMPAT_FIXTURE.KEY);

    expect(parsed.raw.toString("base64url")).toBe(COMPAT_FIXTURE.rawKey);
    expect(parsed.raw).toHaveLength(32);
  });

  it("rejects a key that is not a 32-byte k1.aesgcm256 string", () => {
    for (const bad of ["", "nope", "k1.aesgcm256.short", "k2.aesgcm256.abcdefgh"]) {
      expect(() => parseKey(bad)).toThrow(/Invalid encryption key/);
    }
  });

  it("resolves a message fingerprint against the keychain", () => {
    const keychain = makeKeychain([COMPAT_FIXTURE.KEY]);

    expect(findKeyForMessage(COMPAT_FIXTURE.fingerprint, keychain).raw.toString("base64url")).toBe(
      COMPAT_FIXTURE.rawKey,
    );
  });

  it("throws rather than silently skipping an unknown fingerprint", () => {
    const keychain = makeKeychain([COMPAT_FIXTURE.KEY]);

    expect(() => findKeyForMessage("00000000", keychain)).toThrow(/No key available/);
  });

  // breaks when: the failure stops naming the env var an operator has to change, leaving a
  // decryption failure with no remediation.
  it("names the env var that must gain the missing key", () => {
    const keychain = makeKeychain([COMPAT_FIXTURE.KEY]);

    expect(() => findKeyForMessage("00000000", keychain)).toThrow(
      /Add it to PRISMA_FIELD_ENCRYPTION_DECRYPTION_KEYS\./,
    );
  });

  it("de-duplicates repeated keys and keeps insertion order", () => {
    const keychain = makeKeychain([COMPAT_FIXTURE.KEY, COMPAT_FIXTURE.KEY]);

    expect(Object.keys(keychain)).toEqual([COMPAT_FIXTURE.fingerprint]);
  });
});
