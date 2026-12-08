import { MessageCode } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "../api-error";
import type { DbClient } from "../db";
import {
  GitHubAuthRequiredError,
  getClientContext,
  type OctokitInstance,
  parseUrl,
  resolveClientContext,
} from "./github-client";

type AppAuthOptions = {
  appId: number;
  installationId: number;
  privateKey: string;
};

const mocks = vi.hoisted(() => ({
  appAuthOptions: [] as AppAuthOptions[],
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  env: {
    APP_VERSION: "9.9.9",
    GITHUB_APP_ID: "4242",
    GITHUB_APP_PRIVATE_KEY:
      "-----BEGIN TEST PRIVATE KEY-----\nbody\n-----END TEST PRIVATE KEY-----",
    GITHUB_SYSTEM_INSTALLATION_ID: "7777",
    GITHUB_SYSTEM_PAT: "system-pat-placeholder",
  },
  getValidToken: vi.fn(),
}));

vi.mock("@/shared/config/env.server", () => mocks.env);

vi.mock("../app-logger", () => ({ appLogger: mocks.appLogger }));

vi.mock("./github-access-token", () => ({
  githubTokenService: { getValidToken: mocks.getValidToken },
}));

vi.mock("@octokit/auth-app", () => ({
  createAppAuth: (options: AppAuthOptions) => {
    mocks.appAuthOptions.push(options);
    // Octokit wraps the request hook with whatever the strategy exposes; the stub only has to be callable.
    return Object.assign(
      async () => ({ token: `installation-${options.installationId}`, type: "token" }),
      { hook: () => undefined },
    );
  },
}));

const prismaMocks = {
  githubInstallation: { findFirst: vi.fn() },
};

const prismaMock = prismaMocks as unknown as DbClient;

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

async function tokenOf(octokit: OctokitInstance): Promise<string> {
  const auth = octokit.auth as unknown as (input: { type: "token" }) => Promise<{ token: string }>;
  const result = await auth({ type: "token" });

  return result.token;
}

function captureSyncError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }

  throw new Error("expected the call to throw");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.appAuthOptions.length = 0;
  mocks.getValidToken.mockReset();
  prismaMocks.githubInstallation.findFirst.mockReset();
});

describe("getClientContext priority", () => {
  it("prefers the owner's installation over a stored OAuth token", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue({ id: "123" });
    mocks.getValidToken.mockResolvedValue("oauth-token");

    const context = await getClientContext(prismaMock, USER_ID, "acme");

    expect(context).toMatchObject({
      githubInstallationId: 123,
      hasUserToken: false,
      type: "installation",
    });
    expect(prismaMocks.githubInstallation.findFirst).toHaveBeenCalledWith({
      where: { accountLogin: "acme", isSuspended: false, userId: USER_ID },
    });
    expect(mocks.getValidToken).not.toHaveBeenCalled();
    expect(mocks.appAuthOptions.at(-1)).toMatchObject({
      appId: 4242,
      installationId: 123,
      privateKey: mocks.env.GITHUB_APP_PRIVATE_KEY,
    });
  });

  it("uses the OAuth token when no installation matches the owner", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue(null);
    mocks.getValidToken.mockResolvedValue("oauth-token");

    const context = await getClientContext(prismaMock, USER_ID, "acme");

    expect(context.type).toBe("oauth");
    expect(context.hasUserToken).toBe(true);
    expect(context).not.toHaveProperty("githubInstallationId");
    await expect(tokenOf(context.octokit)).resolves.toBe("oauth-token");
  });

  it("uses any installation of the user when no owner is pinned", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue({ id: "456" });
    mocks.getValidToken.mockResolvedValue(null);

    const context = await getClientContext(prismaMock, USER_ID);

    expect(context).toMatchObject({
      githubInstallationId: 456,
      hasUserToken: false,
      type: "installation",
    });
    expect(prismaMocks.githubInstallation.findFirst).toHaveBeenCalledWith({
      where: { isSuspended: false, userId: USER_ID },
    });
    expect(mocks.appAuthOptions.at(-1)?.installationId).toBe(456);
  });

  // breaks when: an unpinned lookup is treated as pinned, letting an installation outrank the user's own token.
  it("prefers a stored OAuth token over an installation when no owner is pinned", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue({ id: "456" });
    mocks.getValidToken.mockResolvedValue("oauth-token");

    const context = await getClientContext(prismaMock, USER_ID);

    expect(context).toMatchObject({ hasUserToken: true, type: "oauth" });
    expect(prismaMocks.githubInstallation.findFirst).not.toHaveBeenCalled();
  });

  it("does not borrow another installation when the pinned owner has none", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue(null);
    mocks.getValidToken.mockResolvedValue(null);

    await expect(getClientContext(prismaMock, USER_ID, "acme")).rejects.toBeInstanceOf(
      GitHubAuthRequiredError,
    );
    expect(prismaMocks.githubInstallation.findFirst).toHaveBeenCalledTimes(1);
  });

  // breaks when: the error loses its message or name, and the 401 path logs or serializes an empty string.
  it("carries a message and a name a 401 handler can act on", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue(null);
    mocks.getValidToken.mockResolvedValue(null);

    const error = await getClientContext(prismaMock, USER_ID).catch((error_: unknown) => error_);

    expect(error).toBeInstanceOf(GitHubAuthRequiredError);
    expect((error as Error).message).toBe(
      "No valid GitHub authorization found. Please connect your GitHub account or install the app.",
    );
    expect((error as Error).name).toBe("GitHubAuthRequiredError");
  });

  it("throws GitHubAuthRequiredError when no installation and no token exist", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue(null);
    mocks.getValidToken.mockResolvedValue(null);

    await expect(getClientContext(prismaMock, USER_ID)).rejects.toBeInstanceOf(
      GitHubAuthRequiredError,
    );
  });
});

describe("resolveClientContext fallbacks", () => {
  it("keeps the authorized context without touching a fallback", async () => {
    mocks.getValidToken.mockResolvedValue("oauth-token");

    const context = await resolveClientContext(prismaMock, USER_ID, {
      allowPublicFallback: true,
      allowSystemFallback: true,
    });

    expect(context.type).toBe("oauth");
    expect(mocks.appAuthOptions).toEqual([]);
  });

  it("falls back to the public client with the system PAT when allowed", async () => {
    mocks.getValidToken.mockResolvedValue(null);
    prismaMocks.githubInstallation.findFirst.mockResolvedValue(null);

    const context = await resolveClientContext(prismaMock, USER_ID, { allowPublicFallback: true });

    expect(context.type).toBe("public");
    expect(context.hasUserToken).toBe(false);
    await expect(tokenOf(context.octokit)).resolves.toBe("system-pat-placeholder");
  });

  it("prefers the public PAT over the system installation when both are allowed", async () => {
    mocks.getValidToken.mockResolvedValue(null);
    prismaMocks.githubInstallation.findFirst.mockResolvedValue(null);

    const context = await resolveClientContext(prismaMock, USER_ID, {
      allowPublicFallback: true,
      allowSystemFallback: true,
    });

    expect(context.type).toBe("public");
    expect(mocks.appAuthOptions).toEqual([]);
  });

  it("falls back to the system installation when only that fallback is allowed", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue(null);
    mocks.getValidToken.mockResolvedValue(null);

    const context = await resolveClientContext(prismaMock, USER_ID, { allowSystemFallback: true });

    expect(context.type).toBe("app");
    expect(context.hasUserToken).toBe(false);
    expect(context).not.toHaveProperty("githubInstallationId");
    expect(mocks.appAuthOptions.at(-1)?.installationId).toBe(7777);
  });

  it("scopes the owner lookup to the caller and their owner", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue(null);
    mocks.getValidToken.mockResolvedValue(null);

    await resolveClientContext(prismaMock, USER_ID, {
      allowSystemFallback: true,
      owner: "acme",
    });

    expect(prismaMocks.githubInstallation.findFirst).toHaveBeenCalledTimes(1);
    expect(prismaMocks.githubInstallation.findFirst).toHaveBeenCalledWith({
      where: { accountLogin: "acme", isSuspended: false, userId: USER_ID },
    });
  });

  it("rethrows the auth error when no fallback is allowed", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue(null);
    mocks.getValidToken.mockResolvedValue(null);

    await expect(resolveClientContext(prismaMock, USER_ID, {})).rejects.toBeInstanceOf(
      GitHubAuthRequiredError,
    );
  });

  // breaks when: `options` is treated as required, so a caller without fallbacks gets a TypeError instead of the auth error.
  it("works when the caller passes no options at all", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue(null);
    mocks.getValidToken.mockResolvedValue(null);

    await expect(resolveClientContext(prismaMock, USER_ID)).rejects.toBeInstanceOf(
      GitHubAuthRequiredError,
    );
  });

  it("does not swallow unrelated failures behind a fallback", async () => {
    prismaMocks.githubInstallation.findFirst.mockResolvedValue(null);
    mocks.getValidToken.mockRejectedValue(new Error("token store unavailable"));

    await expect(
      resolveClientContext(prismaMock, USER_ID, { allowPublicFallback: true }),
    ).rejects.toThrow("token store unavailable");
  });
});

describe("parseUrl", () => {
  it("accepts owner/name shorthand", () => {
    expect(parseUrl("acme/widgets")).toEqual({ name: "widgets", owner: "acme" });
  });

  it("trims surrounding whitespace", () => {
    expect(parseUrl("  acme/widgets  ")).toEqual({ name: "widgets", owner: "acme" });
  });

  it("accepts a full GitHub URL with a .git suffix", () => {
    expect(parseUrl("https://github.com/acme/widgets.git")).toEqual({
      name: "widgets",
      owner: "acme",
    });
  });

  it("accepts a full GitHub URL with a trailing slash", () => {
    expect(parseUrl("https://github.com/acme/widgets/")).toEqual({
      name: "widgets",
      owner: "acme",
    });
  });

  it("reports an empty field as a bad request", () => {
    const error = captureSyncError(() => parseUrl(""));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      code: "BAD_REQUEST",
      messageCode: MessageCode.FIELD_REQUIRED,
    });
    expect((error as AppError).status).toBe(400);
    // breaks when: the user is shown an empty or generic string instead of what to fix.
    expect((error as AppError).publicMessage).toBe("Field cannot be empty");
  });

  it("reports a whitespace-only field as a bad request", () => {
    const error = captureSyncError(() => parseUrl("   "));

    expect(error).toMatchObject({
      code: "BAD_REQUEST",
      messageCode: MessageCode.FIELD_REQUIRED,
    });
  });

  it.each(["not-a-repo", "https://github.com"])(
    "reports malformed input %s as an invalid repository format",
    (input) => {
      const error = captureSyncError(() => parseUrl(input));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({
        code: "BAD_REQUEST",
        messageCode: MessageCode.REPO_FORMAT_INVALID,
      });
      expect((error as AppError).status).toBe(400);
      // breaks when: the user is told nothing about the accepted formats.
      expect((error as AppError).publicMessage).toBe(
        "Invalid format. Enter 'owner/repo' or repository URL",
      );
    },
  );
});
