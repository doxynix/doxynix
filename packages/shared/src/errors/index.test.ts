import { describe, expect, it } from "vitest";

import { MessageCode, MessageCodeSchema } from "./index";

describe("MessageCode", () => {
  it("maps every key to itself so the wire value is stable", () => {
    for (const [key, value] of Object.entries(MessageCode)) {
      expect(value).toBe(key);
    }
  });

  it("has no duplicate values", () => {
    const values = Object.values(MessageCode);
    expect(new Set(values).size).toBe(values.length);
  });

  it("keeps the codes the web client and CLI branch on", () => {
    expect(MessageCode).toMatchObject({
      ACCOUNT_BANNED: "ACCOUNT_BANNED",
      ADMIN_2FA_REQUIRED: "ADMIN_2FA_REQUIRED",
      AI_LIMIT_EXCEEDED: "AI_LIMIT_EXCEEDED",
      ANALYSIS_NOT_FOUND: "ANALYSIS_NOT_FOUND",
      API_KEY_INVALID: "API_KEY_INVALID",
      BILLING_OPERATION_IN_PROGRESS: "BILLING_OPERATION_IN_PROGRESS",
      FIELD_REQUIRED: "FIELD_REQUIRED",
      GITHUB_AUTH_EXPIRED: "GITHUB_AUTH_EXPIRED",
    });
  });

  it("accepts every code through the schema", () => {
    for (const value of Object.values(MessageCode)) {
      expect(MessageCodeSchema.safeParse(value).success).toBe(true);
    }
  });

  it("uses SCREAMING_SNAKE_CASE only", () => {
    for (const value of Object.values(MessageCode)) {
      expect(value).toMatch(/^[A-Z][A-Z0-9_]*$/);
    }
  });
});
