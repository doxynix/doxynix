import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockResolveMx, mockWarn } = vi.hoisted(() => ({
  mockResolveMx: vi.fn(),
  mockWarn: vi.fn(),
}));

vi.mock("node:dns/promises", () => ({ resolveMx: mockResolveMx }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: { warn: mockWarn } }));

import { maskEmail, normalizeEmail, validateEmailSafety } from "@/server/utils/email-guard";
import { hasText, isEmpty } from "@/server/utils/string-utils";

describe("String Utils (replacement validation)", () => {
  it("hasText correctly detects non-empty strings", () => {
    expect(hasText("hello")).toBe(true);
    expect(hasText("  hello  ")).toBe(true);
    expect(hasText("")).toBe(false);
    expect(hasText("   ")).toBe(false);
    expect(hasText(null)).toBe(false);
    expect(hasText(undefined)).toBe(false);
    expect(hasText(123)).toBe(false);
  });

  it("isEmpty correctly detects empty or whitespace strings", () => {
    expect(isEmpty("")).toBe(true);
    expect(isEmpty("   ")).toBe(true);
    expect(isEmpty(null)).toBe(true);
    expect(isEmpty(undefined)).toBe(true);
    expect(isEmpty("hello")).toBe(false);
    expect(isEmpty("  a  ")).toBe(false);
  });
});

describe("Email Normalization & Masking", () => {
  it("normalizes standard emails to lowercase and trims whitespace", () => {
    expect(normalizeEmail("  User@Example.COM  ")).toBe("user@example.com");
    expect(normalizeEmail("John.Doe@Company.org")).toBe("john.doe@company.org");
  });

  it("preserves dots in Gmail addresses (critical for Google OAuth)", () => {
    expect(normalizeEmail("john.doe@gmail.com")).toBe("john.doe@gmail.com");
    expect(normalizeEmail("J.O.H.N.doe@GMAIL.COM")).toBe("j.o.h.n.doe@gmail.com");
  });

  it("removes subaddress tags (+tag) for Gmail addresses", () => {
    expect(normalizeEmail("developer+test@gmail.com")).toBe("developer@gmail.com");
    expect(normalizeEmail("user+newsletter+promo@gmail.com")).toBe("user@gmail.com");
    expect(normalizeEmail("my.name+filter@googlemail.com")).toBe("my.name@gmail.com");
  });

  it.each([
    ["googlemail.com", "user@gmail.com"],
    ["outlook.com", "user@outlook.com"],
    ["hotmail.com", "user@hotmail.com"],
    ["live.com", "user@live.com"],
    ["icloud.com", "user@icloud.com"],
    ["proton.me", "user@proton.me"],
    ["protonmail.com", "user@protonmail.com"],
  ])("strips the +tag subaddress for %s", (domain, expected) => {
    expect(normalizeEmail(`user+newsletter@${domain}`)).toBe(expected);
  });

  it("keeps the +tag for domains that do not use subaddressing", () => {
    expect(normalizeEmail("user+newsletter@example.com")).toBe("user+newsletter@example.com");
    expect(normalizeEmail("dev+tag@doxynix.com")).toBe("dev+tag@doxynix.com");
  });

  it("unifies googlemail.com to gmail.com", () => {
    expect(normalizeEmail("test@googlemail.com")).toBe("test@gmail.com");
  });

  it("handles malformed or fallback strings gracefully", () => {
    expect(normalizeEmail("not-an-email")).toBe("not-an-email");
    expect(normalizeEmail("   ")).toBe("");
  });

  it("returns an @-prefixed fallback string lowercased, without domain rewriting", () => {
    expect(normalizeEmail("@GoogleMail.COM")).toBe("@googlemail.com");
  });

  it("correctly masks email for logging without revealing local part", () => {
    const masked = maskEmail("developer@doxynix.com");
    expect(masked).toMatch(/^d\.\.\.[a-f0-9]{10}@doxynix\.com$/);
    expect(maskEmail(null)).toBe("unknown@address");
    expect(maskEmail("invalid")).toBe("invalid-email");
  });
});

describe("validateEmailSafety", () => {
  beforeEach(() => {
    mockResolveMx.mockReset();
    mockWarn.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("rejects an address with no @ without consulting DNS", async () => {
    await expect(validateEmailSafety("not-an-email")).resolves.toEqual({
      reason: "invalid_format",
      safe: false,
    });
    expect(mockResolveMx).not.toHaveBeenCalled();
  });

  it("rejects a domain that publishes no MX records", async () => {
    mockResolveMx.mockResolvedValue([]);

    await expect(validateEmailSafety("user@no-mx.test")).resolves.toEqual({
      reason: "no_mx_records",
      safe: false,
    });
  });

  it("accepts a domain with MX records and lowercases the domain before lookup", async () => {
    mockResolveMx.mockResolvedValue([{ exchange: "mx.example.com", priority: 10 }]);

    await expect(validateEmailSafety("User@Example.COM")).resolves.toEqual({ safe: true });
    expect(mockResolveMx).toHaveBeenCalledWith("example.com");
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it.each(["ENOTFOUND", "ENODATA"])("rejects %s as a permanently invalid domain", async (code) => {
    mockResolveMx.mockRejectedValue(Object.assign(new Error(code), { code }));

    await expect(validateEmailSafety("user@missing.test")).resolves.toEqual({
      reason: "invalid_domain",
      safe: false,
    });
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it("fails open on a temporary DNS error and logs a warning", async () => {
    mockResolveMx.mockRejectedValue(
      Object.assign(new Error("temporary failure"), { code: "ESERVFAIL" }),
    );

    await expect(validateEmailSafety("user@flaky.test")).resolves.toEqual({ safe: true });
    expect(mockWarn).toHaveBeenCalledWith({
      domain: "flaky.test",
      error: "temporary failure",
      msg: "DNS check bypassed due to temporary error",
    });
  });

  it("treats a non-Error rejection as temporary and stringifies it", async () => {
    mockResolveMx.mockRejectedValue("socket hang up");

    await expect(validateEmailSafety("user@flaky.test")).resolves.toEqual({ safe: true });
    expect(mockWarn).toHaveBeenCalledWith({
      domain: "flaky.test",
      error: "socket hang up",
      msg: "DNS check bypassed due to temporary error",
    });
  });

  it("does not treat a non-Error object carrying a permanent code as invalid", async () => {
    mockResolveMx.mockRejectedValue({ code: "ENOTFOUND" });

    await expect(validateEmailSafety("user@flaky.test")).resolves.toEqual({ safe: true });
    expect(mockWarn).toHaveBeenCalled();
  });

  it("fails open when the DNS lookup exceeds the timeout", async () => {
    vi.useFakeTimers();
    mockResolveMx.mockReturnValue(new Promise(() => {}));

    const result = validateEmailSafety("user@slow.test");
    await vi.advanceTimersByTimeAsync(5000);

    await expect(result).resolves.toEqual({ safe: true });
    expect(mockWarn).toHaveBeenCalledWith({
      domain: "slow.test",
      error: "DNS_TIMEOUT",
      msg: "DNS check bypassed due to temporary error",
    });
  });
});
