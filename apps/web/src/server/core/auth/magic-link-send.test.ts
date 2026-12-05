import { beforeEach, describe, expect, it, vi } from "vitest";

import enMessages from "../../../../messages/en.json";

const AUTH_MESSAGES = enMessages.Auth;

const mocks = vi.hoisted(() => ({
  error: vi.fn(),
  getTranslations: vi.fn(),
  info: vi.fn(),
  resolveRequestLocale: vi.fn(),
  send: vi.fn(),
  userFindUnique: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("better-auth", () => ({
  betterAuth: (config: unknown) => config,
}));

vi.mock("better-auth/plugins", () => ({
  admin: (options: unknown) => options,
  captcha: (options: unknown) => options,
  genericOAuth: (options: unknown) => options,
  lastLoginMethod: (options: unknown) => options,
  magicLink: (options: unknown) => options,
  twoFactor: (options: unknown) => options,
}));

vi.mock("@better-auth/passkey", () => ({
  passkey: (options: unknown) => options,
}));

vi.mock("next/server", () => ({
  after: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: mocks.getTranslations,
}));

vi.mock("resend", () => ({
  Resend: class Resend {
    emails = { send: mocks.send };
  },
}));

vi.mock("@/shared/config/env.server", () => ({
  API_KEY_CHECKSUM_SECRET: "test-api-key-checksum-secret",
  API_KEY_PEPPER: "test-api-key-pepper",
  APP_VERSION: "test",
  AUTH_PROVIDERS: {
    github: { id: "test-github-id", secret: "test-github-secret" },
    google: { id: "test-google-id", secret: "test-google-secret" },
    yandex: { id: "test-yandex-id", secret: "test-yandex-secret" },
  },
  BETTER_AUTH_SECRET: "test-better-auth-secret",
  BETTER_AUTH_URL: "http://localhost:3000",
  LOG_SALT_SECRET: "test-log-salt-secret",
  PRISMA_FIELD_ENCRYPTION_HASH_SALT: "test-hash-salt",
  RESEND_API_KEY: "test-resend-key",
  TURNSTILE_SECRET_KEY: "test-turnstile-key",
}));

vi.mock("@/shared/i18n/resolve-request-locale", () => ({
  parseAcceptLanguage: vi.fn(),
  resolveRequestLocale: mocks.resolveRequestLocale,
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: {
    debug: vi.fn(),
    error: mocks.error,
    flush: vi.fn(),
    info: mocks.info,
    warn: mocks.warn,
  },
}));

vi.mock("@/server/core/db", () => ({
  prisma: {
    bannedEmail: { findUnique: vi.fn() },
    user: { findUnique: mocks.userFindUnique },
  },
}));

vi.mock("@/server/core/ratelimit", () => ({
  emailSignInLimiter: { limit: vi.fn() },
}));

vi.mock("@/server/core/redis", () => ({
  redisService: { authStorage: {} },
}));

vi.mock("@/server/core/workspaces/personal-workspace", () => ({
  createPersonalWorkspace: vi.fn(),
}));

vi.mock("@/server/core/auth/auth-adapter", () => ({
  customAuthAdapter: {},
}));

const { auth } = await import("./index");

type MagicLinkPlugin = {
  sendMagicLink: (input: { email: string; token: string; url: string }) => Promise<void>;
};

const magicLinkPlugin = (auth as unknown as { plugins: MagicLinkPlugin[] }).plugins.find(
  (plugin) => typeof plugin.sendMagicLink === "function",
);

if (magicLinkPlugin == null) {
  throw new Error("magic-link plugin options were not captured from the auth config");
}

const sendMagicLink = magicLinkPlugin.sendMagicLink;

type UpdateBeforeHook = (
  user: Record<string, unknown>,
) => Promise<{ data: Record<string, unknown> } | void>;

const updateBefore = (
  auth as unknown as {
    databaseHooks: { user: { update: { before: UpdateBeforeHook } } };
  }
).databaseHooks.user.update.before;

const EMAIL_INPUT = "  Karen+news@GoogleMail.com  ";
const NORMALIZED_EMAIL = "karen@gmail.com";
const MASKED_EMAIL = /^k\.\.\.[\da-f]{10}@gmail\.com$/;
const MAGIC_LINK_URL = "https://app.doxynix.space/api/auth/magic-link/verify?token=test-token";
const PROVIDER_MESSAGE = "The doxynix.space domain is not verified";

function send(overrides: Partial<{ email: string; token: string; url: string }> = {}) {
  return sendMagicLink({
    email: EMAIL_INPUT,
    token: "test-token",
    url: MAGIC_LINK_URL,
    ...overrides,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getTranslations.mockResolvedValue((key: keyof typeof AUTH_MESSAGES) => AUTH_MESSAGES[key]);
  mocks.resolveRequestLocale.mockResolvedValue("en");
  mocks.userFindUnique.mockResolvedValue({ emailVerified: true });
  mocks.send.mockResolvedValue({ data: { id: "email-1" }, error: null });
});

describe("sendMagicLink", () => {
  // breaks when: the send call drops the from/replyTo/tag literal, stops normalizing `to`, or swaps the verified subject.
  it("sends the login email to the normalized address of a verified user", async () => {
    await send();

    expect(mocks.send).toHaveBeenCalledWith({
      from: "Doxynix Auth <auth@doxynix.space>",
      html: expect.stringContaining(MAGIC_LINK_URL),
      replyTo: "support@doxynix.space",
      subject: AUTH_MESSAGES.email_subject_login,
      tags: [{ name: "category", value: "authentication" }],
      to: NORMALIZED_EMAIL,
    });
  });

  // breaks when: the verified flag stops selecting the activation subject.
  it("sends the activation subject when the user has not verified their email", async () => {
    mocks.userFindUnique.mockResolvedValue({ emailVerified: false });

    await send();

    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({ subject: AUTH_MESSAGES.email_subject_activation }),
    );
    expect(mocks.send).not.toHaveBeenCalledWith(
      expect.objectContaining({ subject: AUTH_MESSAGES.email_subject_login }),
    );
  });

  it("looks the user up by a normalized hash rather than the raw address", async () => {
    await send();

    expect(mocks.userFindUnique).toHaveBeenCalledWith({
      select: { emailVerified: true },
      where: { emailHash: expect.stringMatching(/^[\da-f]{64}$/) },
    });
  });

  // breaks when: a resolved `{ error }` from Resend is treated as success.
  it("rejects and logs auth.email_error when the provider resolves an error", async () => {
    mocks.send.mockResolvedValue({
      data: null,
      error: { message: PROVIDER_MESSAGE, name: "validation_error" },
    });

    const attempt = send();

    await expect(attempt).rejects.toThrow("Failed to send verification email");
    await expect(attempt).rejects.toMatchObject({
      cause: expect.objectContaining({ message: PROVIDER_MESSAGE }),
    });
    expect(mocks.error).toHaveBeenCalledWith({
      email: expect.stringMatching(MASKED_EMAIL),
      error: PROVIDER_MESSAGE,
      msg: "Failed to send verification email",
      type: "auth.email_error",
    });
    expect(mocks.info).not.toHaveBeenCalled();
  });

  // breaks when: a rejected send promise escapes the callback without the auth.email_error log.
  it("rejects and logs when the provider promise rejects", async () => {
    mocks.send.mockRejectedValue(new Error("socket hang up"));

    const attempt = send();

    await expect(attempt).rejects.toThrow("Failed to send verification email");
    expect(mocks.error).toHaveBeenCalledWith({
      email: expect.stringMatching(MASKED_EMAIL),
      error: "socket hang up",
      msg: "Failed to send verification email",
      type: "auth.email_error",
    });
    expect(mocks.info).not.toHaveBeenCalled();
  });

  // breaks when: the log path assumes `error instanceof Error` and loses non-Error rejections.
  it("stringifies a non-Error rejection in the log and still rejects", async () => {
    mocks.send.mockRejectedValue("mailbox unavailable");

    const attempt = send();

    await expect(attempt).rejects.toThrow("Failed to send verification email");
    expect(mocks.error).toHaveBeenCalledWith({
      email: expect.stringMatching(MASKED_EMAIL),
      error: "mailbox unavailable",
      msg: "Failed to send verification email",
      type: "auth.email_error",
    });
    expect(mocks.info).not.toHaveBeenCalled();
  });

  it("logs the success marker with a masked address and never the raw one", async () => {
    await send();

    expect(mocks.info).toHaveBeenCalledWith({
      email: expect.stringMatching(MASKED_EMAIL),
      msg: "Verification email sent",
      type: "auth.email_sent",
    });
    expect(JSON.stringify(mocks.info.mock.calls)).not.toContain(NORMALIZED_EMAIL);
  });
});

describe("databaseHooks.user.update.before", () => {
  it("normalizes an email update so the recomputed hash matches lookups", async () => {
    await expect(updateBefore({ email: EMAIL_INPUT, name: "Ada" })).resolves.toEqual({
      data: { email: NORMALIZED_EMAIL, name: "Ada" },
    });
  });

  it("leaves a profile-only update untouched", async () => {
    await expect(updateBefore({ name: "Ada" })).resolves.toBeUndefined();
  });
});
