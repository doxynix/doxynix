import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as EmailGuard from "@/server/utils/email-guard";

const mocks = vi.hoisted(() => ({
  bannedEmailFindUnique: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  limit: vi.fn(),
  safe: vi.fn(),
  userFindUnique: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/server/core/db", () => ({
  prisma: {
    bannedEmail: { findUnique: mocks.bannedEmailFindUnique },
    user: { findUnique: mocks.userFindUnique },
  },
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { error: mocks.error, info: mocks.info, warn: mocks.warn },
}));

vi.mock("@/server/core/auth/auth-adapter", () => ({
  customAuthAdapter: {},
}));

vi.mock("@/server/core/ratelimit", () => ({
  emailSignInLimiter: { limit: mocks.limit },
}));

vi.mock("@/server/core/redis", () => ({
  redisService: { authStorage: {} },
}));

vi.mock("@/server/core/workspaces/personal-workspace", () => ({
  createPersonalWorkspace: vi.fn(),
}));

vi.mock("@/server/utils/email-guard", async (importOriginal) => {
  const actual = await importOriginal<typeof EmailGuard>();
  return { ...actual, validateEmailSafety: mocks.safe };
});

const { auth } = await import("./index");

type RequestContext = {
  session?: { user: { id: string } } | null;
};

type MiddlewareContext = {
  body?: unknown;
  context?: RequestContext;
  path: string;
  request?: Request;
};

const before = (
  auth.options as unknown as { hooks: { before: (ctx: MiddlewareContext) => Promise<unknown> } }
).hooks.before;

const MASKED_EMAIL = /^k\.\.\.[\da-f]{10}@gmail\.com$/;

function request(ip = "203.0.113.9") {
  return new Request("https://app.doxynix.space/api/auth/sign-in/email", {
    headers: { "x-forwarded-for": `${ip}, 10.0.0.1` },
  });
}

async function signIn(path = "/sign-in/email", body: unknown = { email: "karen@gmail.com" }) {
  return before({ body, context: {}, path, request: request() });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.bannedEmailFindUnique.mockResolvedValue(null);
  mocks.userFindUnique.mockResolvedValue(null);
  mocks.limit.mockResolvedValue({ reason: undefined, success: true });
  mocks.safe.mockResolvedValue({ safe: true });
});

describe("sign-in request guard", () => {
  it("does not inspect requests outside the email and magic-link endpoints", async () => {
    await expect(signIn("/sign-in/social", {})).resolves.toBeUndefined();

    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.bannedEmailFindUnique).not.toHaveBeenCalled();
    expect(mocks.safe).not.toHaveBeenCalled();
  });

  it("requires an email on the body", async () => {
    await expect(signIn("/sign-in/email", {})).rejects.toMatchObject({
      body: { message: "Email is required" },
    });
    expect(mocks.limit).not.toHaveBeenCalled();
  });

  it("rejects a non-string email before normalizing it", async () => {
    await expect(signIn("/sign-in/email", { email: 123 })).rejects.toMatchObject({
      body: { message: "Email is required" },
    });
    expect(mocks.limit).not.toHaveBeenCalled();
  });

  it("rate-limits the normalized email against the forwarded client address", async () => {
    await signIn("/sign-in/email", { email: "  Karen+news@GoogleMail.com  " });

    expect(mocks.limit).toHaveBeenCalledWith("karen@gmail.com:203.0.113.9", {
      ip: "203.0.113.9",
    });
    expect(mocks.safe).toHaveBeenCalledWith("karen@gmail.com");
    expect(mocks.bannedEmailFindUnique).toHaveBeenCalledWith({
      select: { id: true },
      where: { emailHash: expect.stringMatching(/^[\da-f]{64}$/) },
    });
  });

  it("guards the magic-link endpoint with the same checks", async () => {
    await signIn("/sign-in/magic-link", { email: "karen@example.com" });

    expect(mocks.limit).toHaveBeenCalledWith("karen@example.com:203.0.113.9", {
      ip: "203.0.113.9",
    });
    expect(mocks.safe).toHaveBeenCalledWith("karen@example.com");
  });

  it("falls back to the loopback address when no request is available", async () => {
    await before({
      body: { email: "karen@example.com" },
      context: {},
      path: "/sign-in/email",
      request: undefined,
    });

    expect(mocks.limit).toHaveBeenCalledWith("karen@example.com:127.0.0.1", {
      ip: "127.0.0.1",
    });
  });

  // breaks when: a rejected limiter falls through to the banned-address check.
  it("rejects once the per-address limiter refuses the attempt", async () => {
    mocks.limit.mockResolvedValue({ reason: "rate-limit", success: false });

    await expect(signIn()).rejects.toMatchObject({
      body: { message: "RateLimitExceeded" },
    });
    expect(mocks.warn).toHaveBeenCalledWith({
      email: expect.stringMatching(MASKED_EMAIL),
      ip: "203.0.113.9",
      limitReason: "rate-limit",
      msg: "Rate limit hit on sign in",
    });
    expect(mocks.bannedEmailFindUnique).not.toHaveBeenCalled();
    expect(mocks.safe).not.toHaveBeenCalled();
  });

  it("rejects an address on the blocked list", async () => {
    mocks.bannedEmailFindUnique.mockResolvedValue({ id: "ban-1" });

    await expect(signIn()).rejects.toMatchObject({
      body: { message: "EmailBanned" },
    });
    expect(mocks.warn).toHaveBeenCalledWith({
      email: expect.stringMatching(MASKED_EMAIL),
      msg: "Blocked address tried to request a sign-in email",
    });
    expect(mocks.safe).not.toHaveBeenCalled();
  });

  it("rejects a permanently banned account", async () => {
    mocks.userFindUnique.mockResolvedValue({ banExpires: null, banned: true, id: "user-1" });

    await expect(signIn()).rejects.toMatchObject({
      body: { message: "BANNED_USER" },
    });
    expect(mocks.warn).toHaveBeenCalledWith({
      email: expect.stringMatching(MASKED_EMAIL),
      msg: "Banned account tried to request a sign-in email",
      userId: "user-1",
    });
    expect(mocks.safe).not.toHaveBeenCalled();
  });

  it("rejects a banned account until its ban expires", async () => {
    mocks.userFindUnique.mockResolvedValue({
      banExpires: new Date(Date.now() + 60_000),
      banned: true,
      id: "user-1",
    });

    await expect(signIn()).rejects.toMatchObject({
      body: { message: "BANNED_USER" },
    });
  });

  it("lets an expired ban reach the safety guard", async () => {
    mocks.userFindUnique.mockResolvedValue({
      banExpires: new Date(Date.now() - 60_000),
      banned: true,
      id: "user-1",
    });

    await expect(signIn()).resolves.toBeUndefined();
    expect(mocks.safe).toHaveBeenCalledWith("karen@gmail.com");
    expect(mocks.warn).not.toHaveBeenCalled();
  });

  it("ignores a user row that is not banned", async () => {
    mocks.userFindUnique.mockResolvedValue({ banExpires: null, banned: false, id: "user-1" });

    await expect(signIn()).resolves.toBeUndefined();
    expect(mocks.safe).toHaveBeenCalledOnce();
  });

  // breaks when: the safety verdict stops blocking sign-in.
  it("rejects an address the safety guard considers undeliverable", async () => {
    mocks.safe.mockResolvedValue({ reason: "invalid_domain", safe: false });

    await expect(signIn()).rejects.toMatchObject({
      body: { message: "EmailRejected" },
    });
    expect(mocks.warn).toHaveBeenCalledWith({
      email: expect.stringMatching(MASKED_EMAIL),
      ip: "203.0.113.9",
      msg: "Security guard blocked email",
      safetyReason: "invalid_domain",
    });
  });
});

describe("sign-out logging", () => {
  it("logs the signed-out user id from the session context", async () => {
    await before({
      context: { session: { user: { id: "user-1" } } },
      path: "/sign-out",
    });

    expect(mocks.info).toHaveBeenCalledWith({
      msg: "User signed out",
      type: "auth.signout",
      userId: "user-1",
    });
    expect(mocks.limit).not.toHaveBeenCalled();
  });

  it("logs an unknown id when there is no session", async () => {
    await before({ context: {}, path: "/sign-out" });

    expect(mocks.info).toHaveBeenCalledWith({
      msg: "User signed out",
      type: "auth.signout",
      userId: "unknown",
    });
  });
});
