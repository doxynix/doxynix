import { beforeEach, describe, expect, it, vi } from "vitest";

import { getInstallationInfo, getPublicClient } from "./github-client";

type LogLevel = "debug" | "error" | "info" | "warn";

type ThrottleHandler = (
  retryAfter: number,
  options: { method: string; url: string },
  octokit: { log: { warn: (message: string) => void } },
  retryCount: number,
) => boolean | void;

type FakeConfig = {
  auth: string | { installationId: number } | undefined;
  log: Record<LogLevel, (message: string) => void>;
  retry: { doNotRetry: number[] };
  throttle: {
    onRateLimit: ThrottleHandler;
    onSecondaryRateLimit: ThrottleHandler;
  };
  userAgent: string;
};

const mocks = vi.hoisted(() => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  configs: [] as unknown[],
  env: {
    APP_VERSION: "9.9.9",
    GITHUB_APP_ID: "4242",
    GITHUB_APP_PRIVATE_KEY: "[redacted:private-key]",
    GITHUB_SYSTEM_INSTALLATION_ID: "7777",
    GITHUB_SYSTEM_PAT: "system-pat-placeholder",
  },
  getInstallation: vi.fn(),
}));

vi.mock("@/shared/config/env.server", () => mocks.env);
vi.mock("../app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("./github-access-token", () => ({
  githubTokenService: { getValidToken: vi.fn() },
}));

vi.mock("@octokit/rest", () => {
  class FakeOctokit {
    auth: (input: { type: string }) => Promise<{ token: string }>;
    log: Record<LogLevel, (message: string) => void>;
    rest = { apps: { getInstallation: mocks.getInstallation } };

    constructor(config: FakeConfig) {
      mocks.configs.push(config);
      this.log = config.log;

      if (config.auth != null && typeof config.auth === "object") {
        const { installationId } = config.auth;
        this.auth = async () => ({ token: `installation-${installationId}` });
      } else {
        const token = config.auth ?? "";
        this.auth = async () => ({ token });
      }
    }

    static plugin() {
      return FakeOctokit;
    }
  }

  return { Octokit: FakeOctokit };
});

function latestConfig(): FakeConfig {
  const config = mocks.configs.at(-1);

  if (config == null) {
    throw new Error("Octokit was never constructed");
  }

  return config as FakeConfig;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.configs.length = 0;
  mocks.getInstallation.mockReset();
});

describe("common configuration handed to Octokit", () => {
  // breaks when: a 4xx auth/validation status is retried, burning quota on a request that cannot succeed.
  it("never retries a client-error status", () => {
    getPublicClient("token");

    expect(latestConfig().retry.doNotRetry).toEqual([400, 401, 403, 429, 409, 422, 451, 404]);
  });

  // breaks when: GitHub receives an empty UA and cannot attribute the traffic to the app.
  it("identifies the app in the user agent", () => {
    getPublicClient("token");

    expect(latestConfig().userAgent).toBe("Doxynix/9.9.9");
  });
});

describe("rate-limit handlers handed to the throttling plugin", () => {
  // breaks when: retryCount < 2 becomes <= 2 or flips, so GitHub stops/keeps retrying at the wrong attempt.
  it.each([0, 1])("keeps retrying the primary limit on attempt %i", (retryCount) => {
    getPublicClient("token");
    const { onRateLimit } = latestConfig().throttle;
    const warn = vi.fn();

    const decisions = onRateLimit(
      30,
      { method: "GET", url: "https://api.github.com/repos/acme/widgets" },
      { log: { warn } },
      retryCount,
    );

    expect(decisions).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      `Rate limit hit: GET https://api.github.com/repos/acme/widgets. Retrying after 30s. (Attempt ${retryCount})`,
    );
  });

  it("stops retrying the primary limit on the third attempt", () => {
    getPublicClient("token");
    const { onRateLimit } = latestConfig().throttle;
    const warn = vi.fn();

    const decision = onRateLimit(
      30,
      { method: "GET", url: "https://api.github.com/repos/acme/widgets" },
      { log: { warn } },
      2,
    );

    expect(decision).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      "Rate limit hit: GET https://api.github.com/repos/acme/widgets. Retrying after 30s. (Attempt 2)",
    );
  });

  it.each([0, 1])("keeps retrying a secondary limit on attempt %i", (retryCount) => {
    getPublicClient("token");
    const { onSecondaryRateLimit } = latestConfig().throttle;
    const warn = vi.fn();

    const decision = onSecondaryRateLimit(
      60,
      { method: "POST", url: "https://api.github.com/graphql" },
      { log: { warn } },
      retryCount,
    );

    expect(decision).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      `Secondary rate limit hit: POST https://api.github.com/graphql. Retrying after 60s. (Attempt ${retryCount})`,
    );
  });

  it("stops retrying a secondary limit on the third attempt", () => {
    getPublicClient("token");
    const { onSecondaryRateLimit } = latestConfig().throttle;
    const warn = vi.fn();

    const decision = onSecondaryRateLimit(
      60,
      { method: "POST", url: "https://api.github.com/graphql" },
      { log: { warn } },
      2,
    );

    expect(decision).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      "Secondary rate limit hit: POST https://api.github.com/graphql. Retrying after 60s. (Attempt 2)",
    );
  });
});

describe("getInstallationInfo", () => {
  // breaks when: it authenticates as the passed installation instead of the system app, widening app trust.
  it("looks the installation up as the system app, not the installation under inspection", async () => {
    mocks.getInstallation.mockResolvedValue({ data: { id: 555 } });

    const info = await getInstallationInfo(555);

    expect(info).toEqual({ id: 555 });
    expect(mocks.getInstallation).toHaveBeenCalledWith({ installation_id: 555 });
    expect(latestConfig().auth).toMatchObject({ installationId: 7777 });
  });
});

describe("logger adapter handed to Octokit", () => {
  // breaks when: a level is routed to the wrong app logger, hiding rate-limit warnings in production.
  it("routes each Octokit level to the same app logger level with the message", () => {
    getPublicClient("token");
    const { log } = latestConfig();

    for (const level of ["debug", "info", "warn", "error"] as const) {
      log[level]("payload");
      expect(mocks.appLogger[level]).toHaveBeenCalledWith({ msg: "payload" });
    }
  });
});
