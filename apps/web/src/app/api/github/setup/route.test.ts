import type { NextRequest } from "next/server";
import { MessageCode } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "@/server/core/api-error";

const mocks = vi.hoisted(() => ({
  appLogger: {
    debug: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
  getSession: vi.fn(),
  prisma: { user: { findUnique: vi.fn() } },
  redirect: vi.fn(),
  saveInstallation: vi.fn(),
  unauthorized: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/auth", () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock("@/server/core/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/server/modules/repos/github-app.service", () => ({
  githubAppService: { saveInstallation: mocks.saveInstallation },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  unauthorized: mocks.unauthorized,
}));

import { GET } from "./route";

const USER_ID = "5b0f6a3e-8a2c-4b1e-9f7d-0c1e2a3b4c5d";
const INSTALLATION_ID = "4242";
const STATE = "abc+def";
const LINK_QUERY = `?installation_id=${INSTALLATION_ID}&state=${encodeURIComponent(STATE)}`;
const SUCCESS_TARGET = "/welcome";
const DASHBOARD_SUCCESS_TARGET = "/dashboard?success=github_connected";
const DASHBOARD_ERROR_TARGET = "/dashboard?error=setup_failed";
const WELCOME_ERROR_TARGET = "/welcome?error=setup_failed";
const MISSING_PARAMS_TARGET = "/welcome?error=setup_params_missing";
const LINKED_AT = new Date("2026-11-01T09:00:00.000Z");

function throwRedirect(url: string): never {
  throw Object.assign(new Error(`redirect:${url}`), {
    digest: `NEXT_REDIRECT;replace;${url};307;`,
    url,
  });
}

function throwUnauthorized(): never {
  throw Object.assign(new Error("unauthorized"), { digest: "NEXT_HTTP_ERROR_FALLBACK;401" });
}

function setupRequest(query: string): NextRequest {
  return new Request(`http://localhost/api/github/setup${query}`) as unknown as NextRequest;
}

async function redirectTarget(run: Promise<Response>): Promise<string> {
  await expect(run).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") });
  expect(mocks.redirect).toHaveBeenCalledOnce();

  const [url] = mocks.redirect.mock.calls[0] ?? [];
  if (typeof url !== "string") {
    throw new Error("redirect() was not called with a URL");
  }

  return url;
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.redirect.mockImplementation(throwRedirect);
  mocks.unauthorized.mockImplementation(throwUnauthorized);
  mocks.getSession.mockResolvedValue({ user: { id: USER_ID } });
  mocks.prisma.user.findUnique.mockResolvedValue({ onboardingCompletedAt: null });
  mocks.saveInstallation.mockResolvedValue(undefined);
});

describe("GET /api/github/setup — authentication", () => {
  // breaks when: the `session?.user.id == null` guard is removed or moved after the install lookup,
  // so an anonymous caller reaches the GitHub service.
  it("rejects an unauthenticated caller before reading any install parameter", async () => {
    mocks.getSession.mockResolvedValue(null);

    await expect(GET(setupRequest(LINK_QUERY))).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;401",
    });

    expect(mocks.unauthorized).toHaveBeenCalledOnce();
    expect(mocks.getSession).toHaveBeenCalledExactlyOnceWith({ headers: expect.any(Headers) });
    expect(mocks.prisma.user.findUnique).not.toHaveBeenCalled();
    expect(mocks.saveInstallation).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});

describe("GET /api/github/setup — install parameters", () => {
  // breaks when: the `state == null` branch falls through to the service or reports success, so a
  // bare GitHub install looks like it was claimed into the user's workspace.
  it("keeps a bare install unclaimed when the state is missing", async () => {
    const request = setupRequest(`?installation_id=${INSTALLATION_ID}`);

    await expect(redirectTarget(GET(request))).resolves.toBe(MISSING_PARAMS_TARGET);

    expect(mocks.saveInstallation).not.toHaveBeenCalled();
    expect(mocks.appLogger.error).not.toHaveBeenCalled();
  });

  // breaks when: the `installationId == null` guard is removed, so the service is called without an
  // installation and the failure surfaces as a 500 instead of a redirect.
  it("reports missing parameters when installation_id is absent", async () => {
    const request = setupRequest(`?state=${encodeURIComponent(STATE)}`);

    await expect(redirectTarget(GET(request))).resolves.toBe(MISSING_PARAMS_TARGET);

    expect(mocks.saveInstallation).not.toHaveBeenCalled();
  });
});

describe("GET /api/github/setup — linking", () => {
  // breaks when: the session user, the decoded state or the shared prisma client is replaced, so the
  // installation is bound to the wrong owner or workspace.
  it("links the installation to the session user and the state's workspace", async () => {
    await expect(redirectTarget(GET(setupRequest(LINK_QUERY)))).resolves.toBe(SUCCESS_TARGET);

    expect(mocks.prisma.user.findUnique).toHaveBeenCalledExactlyOnceWith({
      select: { onboardingCompletedAt: true },
      where: { id: USER_ID },
    });
    expect(mocks.saveInstallation).toHaveBeenCalledExactlyOnceWith(
      mocks.prisma,
      USER_ID,
      INSTALLATION_ID,
      STATE,
    );
  });

  // breaks when: the onboarding lookup stops choosing the redirect target, so an onboarded user is
  // dropped back into the welcome flow.
  it("sends an onboarded user to the dashboard after linking", async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({ onboardingCompletedAt: LINKED_AT });

    await expect(redirectTarget(GET(setupRequest(LINK_QUERY)))).resolves.toBe(
      DASHBOARD_SUCCESS_TARGET,
    );
  });

  // breaks when: the route starts pre-checking for an existing installation row, so a repeat install
  // costs an extra lookup and can diverge from the service's idempotent update.
  it("links a repeat install without an extra database lookup", async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({ onboardingCompletedAt: LINKED_AT });

    await expect(redirectTarget(GET(setupRequest(LINK_QUERY)))).resolves.toBe(
      DASHBOARD_SUCCESS_TARGET,
    );

    expect(mocks.prisma.user.findUnique).toHaveBeenCalledTimes(1);
    expect(mocks.saveInstallation).toHaveBeenCalledOnce();
  });
});

describe("GET /api/github/setup — failures", () => {
  // breaks when: a rejected state is reported as a success redirect, which tells the user the
  // workspace is connected when nothing was claimed.
  it("redirects to the setup failure page when the state is rejected", async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({ onboardingCompletedAt: LINKED_AT });
    mocks.saveInstallation.mockRejectedValue(
      new AppError({
        code: "FORBIDDEN",
        messageCode: MessageCode.GITHUB_STATE_INVALID,
        publicMessage:
          "Invalid, expired, or already used security state. Please try installing again.",
      }),
    );

    await expect(redirectTarget(GET(setupRequest(LINK_QUERY)))).resolves.toBe(
      DASHBOARD_ERROR_TARGET,
    );

    expect(mocks.appLogger.error).toHaveBeenCalledOnce();
  });

  // breaks when: a GitHub outage surfaces as a 500 or as a success redirect instead of the documented
  // setup failure target, or its message is put into the redirect.
  it("redirects to the setup failure page when GitHub cannot verify the installation", async () => {
    mocks.saveInstallation.mockRejectedValue(
      new AppError({
        code: "INTERNAL_SERVER_ERROR",
        messageCode: MessageCode.GITHUB_INSTALL_VERIFY_FAILED,
        publicMessage: "Failed to verify installation ownership via GitHub.",
      }),
    );

    await expect(redirectTarget(GET(setupRequest(LINK_QUERY)))).resolves.toBe(WELCOME_ERROR_TARGET);

    expect(mocks.appLogger.error).toHaveBeenCalledOnce();
  });

  // breaks when: the route invents its own numeric validation (or drops the call) instead of letting
  // the service reject the malformed id, which changes the redirect the user sees.
  it("hands a malformed installation_id to the service and maps its rejection", async () => {
    mocks.saveInstallation.mockRejectedValue(
      new SyntaxError("Cannot convert not-a-number to a BigInt"),
    );

    const request = setupRequest("?installation_id=not-a-number&state=encoded-state");

    await expect(redirectTarget(GET(request))).resolves.toBe(WELCOME_ERROR_TARGET);

    expect(mocks.saveInstallation).toHaveBeenCalledExactlyOnceWith(
      mocks.prisma,
      USER_ID,
      "not-a-number",
      "encoded-state",
    );
  });
});
