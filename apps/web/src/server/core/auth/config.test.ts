import { afterEach, describe, expect, it, vi } from "vitest";

const sentinels = vi.hoisted(() => ({
  adapter: { kind: "custom-auth-adapter" },
  after: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  redisStorage: { kind: "auth-secondary-storage" },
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
  after: sentinels.after,
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(),
}));

vi.mock("resend", () => ({
  Resend: class Resend {
    emails = { send: vi.fn() };
  },
}));

vi.mock("@/shared/config/env.server", () => ({
  API_KEY_CHECKSUM_SECRET: "test-api-key-checksum-secret",
  API_KEY_PEPPER: "test-api-key-pepper",
  AUTH_PROVIDERS: {
    github: { id: "test-github-id", secret: "test-github-secret" },
    google: { id: "test-google-id", secret: "test-google-secret" },
    yandex: { id: "test-yandex-id", secret: "test-yandex-secret" },
  },
  BETTER_AUTH_SECRET: "test-better-auth-secret",
  BETTER_AUTH_URL: "https://app.doxynix.space",
  LOG_SALT_SECRET: "test-log-salt-secret",
  PRISMA_FIELD_ENCRYPTION_HASH_SALT: "test-hash-salt",
  RESEND_API_KEY: "test-resend-key",
  TURNSTILE_SECRET_KEY: "test-turnstile-secret",
}));

vi.mock("@/shared/i18n/resolve-request-locale", () => ({
  parseAcceptLanguage: vi.fn(),
  resolveRequestLocale: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: {
    debug: vi.fn(),
    error: sentinels.error,
    flush: vi.fn(),
    info: sentinels.info,
    warn: sentinels.warn,
  },
}));

vi.mock("@/server/core/auth/auth-adapter", () => ({
  customAuthAdapter: sentinels.adapter,
}));

vi.mock("@/server/core/db", () => ({
  prisma: {},
}));

vi.mock("@/server/core/ratelimit", () => ({
  emailSignInLimiter: { limit: vi.fn() },
}));

vi.mock("@/server/core/redis", () => ({
  redisService: { authStorage: sentinels.redisStorage },
}));

vi.mock("@/server/core/workspaces/personal-workspace", () => ({
  createPersonalWorkspace: vi.fn(),
}));

type PluginOptions = Record<string, unknown>;

type AuthConfig = {
  account: Record<string, unknown>;
  advanced: {
    backgroundTasks: { handler: (promise: Promise<unknown>) => void };
    cookiePrefix: string;
    database: { generateId: boolean };
    ipAddress: { ipAddressHeaders: string[]; ipv6Subnet: number };
    useSecureCookies: boolean;
  };
  appName: string;
  baseURL: string;
  database: () => unknown;
  onAPIError: { errorURL: string };
  plugins: PluginOptions[];
  rateLimit: Record<string, unknown>;
  secondaryStorage: unknown;
  secret: string;
  session: Record<string, unknown>;
  socialProviders: Record<string, unknown>;
  telemetry: { enabled: boolean };
  trustedOrigins: string[];
  user: Record<string, unknown>;
  verification: Record<string, unknown>;
};

async function loadConfig(nodeEnv: "production" | "test") {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", nodeEnv);
  const loaded = await import("./index");
  return loaded.auth as unknown as AuthConfig;
}

function findPlugin(config: AuthConfig, prop: string): PluginOptions {
  const plugin = config.plugins.find((candidate) => prop in candidate);
  if (plugin == null) {
    throw new Error(`plugin exposing ${prop} was not registered`);
  }
  return plugin;
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("auth identity", () => {
  it("identifies the app and reads the secret, base URL and storage from env", async () => {
    const config = await loadConfig("test");

    expect(config.appName).toBe("Doxynix");
    expect(config.baseURL).toBe("https://app.doxynix.space");
    expect(config.secret).toBe("test-better-auth-secret");
    expect(config.secondaryStorage).toBe(sentinels.redisStorage);
    expect(config.database()).toBe(sentinels.adapter);
    expect(config.onAPIError).toStrictEqual({ errorURL: "/auth/error" });
    expect(config.telemetry).toStrictEqual({ enabled: false });
  });

  it("trusts the app origin and local development", async () => {
    const config = await loadConfig("test");

    expect(config.trustedOrigins).toStrictEqual([
      "https://app.doxynix.space",
      "http://localhost:3000",
    ]);
  });
});

describe("session and cookie policy", () => {
  it("keeps a 30-day DB-backed session that refreshes once a day", async () => {
    const config = await loadConfig("test");

    expect(config.session).toStrictEqual({
      cookieCache: { enabled: true, maxAge: 300, strategy: "compact", version: "1" },
      expiresIn: 2_592_000,
      preserveSessionInDatabase: false,
      storeSessionInDatabase: true,
      updateAge: 86_400,
    });
  });

  it("uses insecure doxynix-prefixed cookies and no generated ids outside production", async () => {
    const config = await loadConfig("test");

    expect(config.advanced.cookiePrefix).toBe("doxynix");
    expect(config.advanced.database).toStrictEqual({ generateId: false });
    expect(config.advanced.useSecureCookies).toBe(false);
  });

  it("forces secure cookies in production", async () => {
    const config = await loadConfig("production");

    expect(config.advanced.useSecureCookies).toBe(true);
  });

  it("reads the client address from the proxy headers and subnets IPv6 at /56", async () => {
    const config = await loadConfig("test");

    expect(config.advanced.ipAddress).toStrictEqual({
      ipAddressHeaders: ["x-forwarded-for", "x-vercel-forwarded-for"],
      ipv6Subnet: 56,
    });
  });

  it("hands background work to Next's after()", async () => {
    const config = await loadConfig("test");
    const work = Promise.resolve("done");

    config.advanced.backgroundTasks.handler(work);

    expect(sentinels.after).toHaveBeenCalledTimes(1);
    const thunk = sentinels.after.mock.calls[0]?.[0] as () => Promise<unknown>;
    await expect(thunk()).resolves.toBe("done");
  });
});

describe("rate limiting", () => {
  it("keeps every custom sign-in rule", async () => {
    const config = await loadConfig("test");

    expect(config.rateLimit).toStrictEqual({
      customRules: {
        "/passkey/register": { max: 5, window: 60 },
        "/sign-in/email": { max: 5, window: 60 },
        "/sign-in/magic-link": { max: 3, window: 60 },
        "/sign-up/email": { max: 5, window: 60 },
        "/two-factor/verify": { max: 5, window: 30 },
      },
      enabled: false,
      max: 100,
      storage: "memory",
      window: 10,
    });
  });

  it("turns the limiter on and moves it to secondary storage in production", async () => {
    const config = await loadConfig("production");

    expect(config.rateLimit).toMatchObject({ enabled: true, storage: "secondary-storage" });
  });
});

describe("account and user fields", () => {
  it("links trusted yandex/github accounts and keeps the state in a cookie", async () => {
    const config = await loadConfig("test");

    expect(config.account).toStrictEqual({
      accountLinking: { enabled: true, trustedProviders: ["yandex", "github"] },
      additionalFields: {
        email: { type: "string" },
        emailHash: { type: "string" },
        image: { type: "string" },
        name: { type: "string" },
      },
      storeStateStrategy: "cookie",
    });
  });

  it("defaults new users to the USER role", async () => {
    const config = await loadConfig("test");

    expect(config.user).toStrictEqual({
      additionalFields: { role: { defaultValue: "USER", type: "string" } },
    });
  });

  it("registers only GitHub as a built-in social provider", async () => {
    const config = await loadConfig("test");

    expect(config.socialProviders).toStrictEqual({
      github: { clientId: "test-github-id", clientSecret: "test-github-secret" },
    });
  });

  it("stores no verification rows and leaves cleanup to the caller", async () => {
    const config = await loadConfig("test");

    expect(config.verification).toStrictEqual({
      disableCleanup: true,
      storeInDatabase: false,
    });
  });
});

describe("plugin wiring", () => {
  it("registers exactly the seven intended plugins", async () => {
    const config = await loadConfig("test");

    expect(config.plugins).toHaveLength(7);
    expect(config.plugins.map((plugin) => Object.keys(plugin).sort().join(","))).toStrictEqual([
      "expiresIn,sendMagicLink",
      "endpoints,provider,secretKey",
      "customResolveMethod,storeInDatabase",
      "origin,rpID,rpName",
      "adminRoles,defaultRole",
      "allowPasswordless,backupCodes,issuer,trustDeviceMaxAge",
      "config",
    ]);
  });

  it("expires magic links after ten minutes", async () => {
    const config = await loadConfig("test");

    expect(findPlugin(config, "sendMagicLink")).toStrictEqual({
      expiresIn: 600,
      sendMagicLink: expect.any(Function),
    });
  });

  it("guards the password and magic-link endpoints with Turnstile", async () => {
    const config = await loadConfig("test");

    expect(findPlugin(config, "provider")).toStrictEqual({
      endpoints: ["/sign-in/magic-link", "/sign-in/email"],
      provider: "cloudflare-turnstile",
      secretKey: "test-turnstile-secret",
    });
  });

  it("records the login method in the database", async () => {
    const config = await loadConfig("test");

    expect(findPlugin(config, "customResolveMethod")).toMatchObject({ storeInDatabase: true });
  });

  it("treats the magic-link callback as a magic-link sign-in and everything else as unknown", async () => {
    const config = await loadConfig("test");
    const resolve = findPlugin(config, "customResolveMethod").customResolveMethod as (ctx: {
      path: string;
    }) => string | null;

    expect(resolve({ path: "/magic-link/verify" })).toBe("magic-link");
    expect(resolve({ path: "/sign-in/email" })).toBeNull();
    expect(resolve({ path: "/magic-link/verify/extra" })).toBeNull();
  });

  it("scopes passkeys to localhost outside production", async () => {
    const config = await loadConfig("test");

    expect(findPlugin(config, "rpID")).toStrictEqual({
      origin: "http://localhost:3000",
      rpID: "localhost",
      rpName: "Doxynix",
    });
  });

  it("scopes passkeys to the production domain", async () => {
    const config = await loadConfig("production");

    expect(findPlugin(config, "rpID")).toStrictEqual({
      origin: "https://doxynix.space",
      rpID: "doxynix.space",
      rpName: "Doxynix",
    });
  });

  it("grants the ADMIN role and defaults to USER", async () => {
    const config = await loadConfig("test");

    expect(findPlugin(config, "adminRoles")).toStrictEqual({
      adminRoles: ["ADMIN"],
      defaultRole: "USER",
    });
  });

  it("allows passwordless two-factor with encrypted backup codes", async () => {
    const config = await loadConfig("test");

    expect(findPlugin(config, "issuer")).toStrictEqual({
      allowPasswordless: true,
      backupCodes: { storeBackupCodes: "encrypted" },
      issuer: "Doxynix",
      trustDeviceMaxAge: 604_800,
    });
  });

  it("registers Yandex through generic OAuth with the configured credentials", async () => {
    const config = await loadConfig("test");

    expect(findPlugin(config, "config")).toStrictEqual({
      config: [
        {
          authorizationUrl: "https://oauth.yandex.ru/authorize",
          clientId: "test-yandex-id",
          clientSecret: "test-yandex-secret",
          getUserInfo: expect.any(Function),
          providerId: "yandex",
          tokenUrl: "https://oauth.yandex.ru/token",
        },
      ],
    });
  });
});

describe("Yandex getUserInfo", () => {
  async function yandexGetUserInfo() {
    const config = await loadConfig("test");
    const generic = findPlugin(config, "config").config as Array<{
      getUserInfo: (token: { accessToken: string }) => Promise<Record<string, unknown>>;
    }>;
    const provider = generic[0];
    if (provider == null) {
      throw new Error("Yandex provider was not registered");
    }
    return provider.getUserInfo;
  }

  function respond(body: unknown, ok = true) {
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => body,
      ok,
      status: ok ? 200 : 500,
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("maps a complete profile and calls Yandex with the access token", async () => {
    const fetchMock = respond({
      default_avatar_id: "avatar-1",
      default_email: "karen@yandex.ru",
      display_name: "K",
      id: 123,
      is_avatar_empty: false,
      real_name: "Karen",
    });
    const getUserInfo = await yandexGetUserInfo();

    await expect(getUserInfo({ accessToken: "token-1" })).resolves.toStrictEqual({
      email: "karen@yandex.ru",
      emailVerified: true,
      id: "123",
      image: "https://avatars.yandex.net/get-yapic/avatar-1/islands-200",
      name: "Karen",
    });
    expect(fetchMock).toHaveBeenCalledWith("https://login.yandex.ru/info?format=json", {
      headers: { Authorization: "OAuth token-1" },
    });
  });

  it("omits an empty avatar and falls back to the display name", async () => {
    respond({
      default_avatar_id: "avatar-1",
      default_email: "karen@yandex.ru",
      display_name: "K",
      id: "456",
      is_avatar_empty: true,
      real_name: null,
    });
    const getUserInfo = await yandexGetUserInfo();

    await expect(getUserInfo({ accessToken: "token-2" })).resolves.toStrictEqual({
      email: "karen@yandex.ru",
      emailVerified: true,
      id: "456",
      image: undefined,
      name: "K",
    });
  });

  it("maps a profile that supplies no email or name", async () => {
    respond({
      default_email: null,
      display_name: null,
      id: "789",
      is_avatar_empty: true,
      real_name: null,
    });
    const getUserInfo = await yandexGetUserInfo();

    await expect(getUserInfo({ accessToken: "token-2b" })).resolves.toStrictEqual({
      email: null,
      emailVerified: true,
      id: "789",
      image: undefined,
      name: undefined,
    });
  });

  it("rejects a failed profile request with the Yandex error code", async () => {
    respond({}, false);
    const getUserInfo = await yandexGetUserInfo();

    await expect(getUserInfo({ accessToken: "token-3" })).rejects.toMatchObject({
      body: { message: "YandexUserInfoFailed" },
    });
    expect(sentinels.error).toHaveBeenCalledWith({
      msg: "Yandex user info request failed",
      status: 500,
    });
  });

  it("rejects an unexpected profile shape with the invalid error code", async () => {
    respond({ id: {} });
    const getUserInfo = await yandexGetUserInfo();

    await expect(getUserInfo({ accessToken: "token-4" })).rejects.toMatchObject({
      body: { message: "YandexUserInfoInvalid" },
    });
    expect(sentinels.error).toHaveBeenCalledWith({
      error: expect.anything(),
      msg: "Unexpected Yandex user info shape",
    });
  });
});
