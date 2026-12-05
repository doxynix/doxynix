import { describe, expect, it, vi } from "vitest";

import { hashValue } from "@/server/core/field-encryption/config";

import {
  extractPayloadFromKey,
  generateApiKey,
  getApiKeyHash,
  getNormalizedHash,
  getRawHash,
  validateApiKeyChecksum,
} from "./hash";

vi.mock("@/shared/config/env.server", () => ({
  API_KEY_CHECKSUM_SECRET: "test_checksum_hmac_secret_value_2026",
  API_KEY_PEPPER: "test_api_key_pepper_secret_value_2026",
  PRISMA_FIELD_ENCRYPTION_HASH_SALT: "test_prisma_field_salt_value_2026",
}));

describe("Cryptographic Hash & API Key Utilities", () => {
  describe("generateApiKey & validateApiKeyChecksum", () => {
    it("should generate a valid API key with correct format and length", () => {
      const apiKey = generateApiKey();

      expect(apiKey.startsWith("dxnx_")).toBe(true);
      expect(apiKey.length).toBe(45);
      expect(validateApiKeyChecksum(apiKey)).toBe(true);
    });

    it("should reject keys with tampered payloads", () => {
      const originalKey = generateApiKey();

      const originalChar = originalKey[10];
      const tamperedChar = originalChar === "X" ? "Y" : "X";
      const tamperedKey = originalKey.slice(0, 10) + tamperedChar + originalKey.slice(11);

      expect(validateApiKeyChecksum(tamperedKey)).toBe(false);
    });

    it("should reject keys with tampered checksums", () => {
      const originalKey = generateApiKey();

      const lastChar = originalKey.slice(-1);
      const tamperedChar = lastChar === "0" ? "1" : "0";
      const tamperedKey = originalKey.slice(0, -1) + tamperedChar;

      expect(validateApiKeyChecksum(tamperedKey)).toBe(false);
    });

    it("should reject keys with incorrect prefixes", () => {
      const originalKey = generateApiKey();
      const tamperedKey = `ghp_${originalKey.slice(5)}`;

      expect(validateApiKeyChecksum(tamperedKey)).toBe(false);
    });

    it("should reject keys with incorrect lengths", () => {
      const originalKey = generateApiKey();

      expect(validateApiKeyChecksum(`${originalKey}extra`)).toBe(false);
      expect(validateApiKeyChecksum(originalKey.slice(0, 40))).toBe(false);
    });

    it("should reject keys with non-hex checksum characters", () => {
      const originalKey = generateApiKey();
      const tamperedKey1 = `${originalKey.slice(0, 44)}g`;
      const tamperedKey2 = `${originalKey.slice(0, 43)}🚀`;

      expect(validateApiKeyChecksum(tamperedKey1)).toBe(false);
      expect(validateApiKeyChecksum(tamperedKey2)).toBe(false);
    });

    it("should handle non-string and nullish inputs gracefully without crashing", () => {
      expect(validateApiKeyChecksum(null as any)).toBe(false);
      expect(validateApiKeyChecksum(undefined as any)).toBe(false);
      expect(validateApiKeyChecksum(123_456 as any)).toBe(false);
      expect(validateApiKeyChecksum({} as any)).toBe(false);
      expect(validateApiKeyChecksum([] as any)).toBe(false);
    });

    it("should reject payload containing emojis but matching correct length structure", () => {
      const fakePayload = "🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀";
      const fakeChecksum = "abcdef12";
      const fakeKey = `dxnx_${fakePayload}${fakeChecksum}`;

      expect(validateApiKeyChecksum(fakeKey)).toBe(false);
    });
  });

  describe("extractPayloadFromKey", () => {
    it("should successfully extract 32-character payload from a valid key", () => {
      const apiKey = generateApiKey();
      const payload = extractPayloadFromKey(apiKey);

      expect(payload).not.toBeNull();
      expect(payload?.length).toBe(32);
      expect(apiKey.includes(payload!)).toBe(true);
    });

    it("should return null when trying to extract payload from a tampered key", () => {
      const originalKey = generateApiKey();

      const originalChar = originalKey[20];
      const tamperedChar = originalChar === "X" ? "Y" : "X";
      const tamperedKey = originalKey.slice(0, 20) + tamperedChar + originalKey.slice(21);

      expect(extractPayloadFromKey(tamperedKey)).toBeNull();
    });
  });

  describe("getApiKeyHash", () => {
    it("should generate a stable 64-character HMAC-SHA256 hash", () => {
      const payload = "test_random_payload_value_123";
      const hash = getApiKeyHash(payload);

      expect(hash.length).toBe(64);
      expect(/^[\da-f]{64}$/.test(hash)).toBe(true);
      expect(getApiKeyHash(payload)).toBe(hash);
    });

    it("computes a peppered HMAC-SHA256 of the payload", () => {
      // hmac-sha256("payload_A", "test_api_key_pepper_secret_value_2026"), via openssl dgst.
      expect(getApiKeyHash("payload_A")).toBe(
        "5eddc755150b85356a64e3e8acbd5b124be48f944264c2253c5caacf182819d3",
      );
    });

    it("should generate different hashes for different payloads", () => {
      const hash1 = getApiKeyHash("payload_A");
      const hash2 = getApiKeyHash("payload_B");

      expect(hash1).not.toBe(hash2);
    });
  });

  describe("getRawHash & getNormalizedHash (Prisma/Field-Encryption compatibility)", () => {
    it("should compute raw SHA-256 hash for any string with salt", () => {
      const val = "hello_world";
      const hash = getRawHash(val);

      expect(hash.length).toBe(64);
      expect(/^[\da-f]{64}$/.test(hash)).toBe(true);
      expect(hash).toBe(getRawHash(val));
    });

    it("computes sha256(value + salt) without normalizing the value", () => {
      // sha256("Hello_World" + "test_prisma_field_salt_value_2026"), via `printf ... | sha256sum`.
      expect(getRawHash("Hello_World")).toBe(
        "c40f010fed985d89f77730b257802601ba00bc7ccb4630558d63ca9eb7d10b4b",
      );
    });

    it("should trim and lower-case strings before hashing", () => {
      const rawInput1 = "   User@DOMAIN.com   ";
      const rawInput2 = "user@domain.com";

      const hash1 = getNormalizedHash(rawInput1);
      const hash2 = getNormalizedHash(rawInput2);

      const expectedHash = getRawHash("user@domain.com");

      expect(hash1).toBe(hash2);
      expect(hash1).toBe(expectedHash);
      expect(hash1).toMatch(/^[\da-f]{64}$/);
    });

    it("hashes the trimmed, lower-cased value with the field salt", () => {
      // sha256("user@domain.com" + "test_prisma_field_salt_value_2026"), via `printf ... | sha256sum`.
      expect(getNormalizedHash("   User@DOMAIN.com   ")).toBe(
        "376bd71789ed9eccb47f6be81c3dbde705821cc2eb8d91760e08df90e594ea6b",
      );
    });

    it("does not NFC-normalize, matching the stored field-encryption hash", () => {
      const nfcString = "\u00E9";
      const nfdString = "e\u0301";

      expect(getNormalizedHash(nfdString)).toBe(hashValue(nfdString, ["lowercase", "trim"]));
      expect(getNormalizedHash(nfcString)).toBe(hashValue(nfcString, ["lowercase", "trim"]));
      expect(getNormalizedHash(nfcString)).not.toBe(getNormalizedHash(nfdString));
    });
  });
});
