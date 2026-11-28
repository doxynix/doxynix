import { describe, expect, it } from "vitest";

import { API_PREFIX } from "@/shared/config/env.client";
import { DEFAULT_LOCALE } from "@/shared/config/locales";
import { readErrorPayload } from "@/shared/i18n/use-error-message";
import {
  buildRateLimitBody,
  hasPathBoundary,
  isBypassRoute,
  resolveDocsPath,
  resolvePageRedirect,
} from "@/shared/lib/proxy-routing";

describe("shared/lib/middleware-routing:hasPathBoundary", () => {
  it("matches the exact prefix", () => {
    expect(hasPathBoundary("/dashboard", "/dashboard")).toBe(true);
  });

  it("matches the prefix followed by a slash", () => {
    expect(hasPathBoundary("/dashboard/analytics", "/dashboard")).toBe(true);
  });

  it("rejects a mere string prefix of the path", () => {
    expect(hasPathBoundary("/dashboardx", "/dashboard")).toBe(false);
  });

  it("rejects unrelated paths", () => {
    expect(hasPathBoundary("/auth", "/dashboard")).toBe(false);
  });

  it("matches deeper nested paths with the same boundary", () => {
    expect(hasPathBoundary("/api/webhooks/github/event", "/api/webhooks")).toBe(true);
  });
});

describe("shared/lib/middleware-routing:isBypassRoute", () => {
  it("bypasses exact static paths", () => {
    for (const path of [
      "/favicon.ico",
      "/manifest.json",
      "/manifest.webmanifest",
      "/robots.txt",
      "/sitemap.xml",
    ]) {
      expect(isBypassRoute(path)).toBe(true);
    }
  });

  it("bypasses /vitals suffixes", () => {
    expect(isBypassRoute("/vitals")).toBe(true);
    expect(isBypassRoute("/some/route/vitals")).toBe(true);
    expect(isBypassRoute("/vitalsx")).toBe(false);
  });

  it("bypasses protected prefixes", () => {
    expect(isBypassRoute("/api/webhooks/github")).toBe(true);
    expect(isBypassRoute("/webhooks/sync")).toBe(true);
    expect(isBypassRoute("/api/auth/session")).toBe(true);
    expect(isBypassRoute("/_axiom/log")).toBe(true);
  });

  it("bypasses analytics tunnels composed with API_PREFIX", () => {
    expect(isBypassRoute(`${API_PREFIX}/dxnx/p`)).toBe(true);
    expect(isBypassRoute(`${API_PREFIX}/dxnx/s`)).toBe(true);
    expect(isBypassRoute(`${API_PREFIX}/dxnx/other`)).toBe(false);
  });

  it("respects path boundaries for prefixes", () => {
    expect(isBypassRoute("/api/webhooksx")).toBe(false);
    expect(isBypassRoute("/webhooksx")).toBe(false);
    expect(isBypassRoute("/api/authx")).toBe(false);
    expect(isBypassRoute(`${API_PREFIX}/dxnx-other`)).toBe(false);
  });

  it("does not bypass ordinary pages", () => {
    expect(isBypassRoute("/dashboard")).toBe(false);
    expect(isBypassRoute("/map")).toBe(false);
  });
});

describe("shared/lib/middleware-routing:resolvePageRedirect", () => {
  it("redirects a protected page to /auth without a token", () => {
    expect(resolvePageRedirect("/dashboard", false)).toBe("/auth");
    expect(resolvePageRedirect("/dashboard/analytics", false)).toBe("/auth");
  });

  it("preserves the locale prefix in the redirect", () => {
    expect(resolvePageRedirect("/en/dashboard", false)).toBe("/en/auth");
    expect(resolvePageRedirect("/ru/dashboard/analytics", false)).toBe("/ru/auth");
    expect(resolvePageRedirect("/zh-CN/dashboard", false)).toBe("/zh-CN/auth");
  });

  it("redirects an auth page to /dashboard with a token", () => {
    expect(resolvePageRedirect("/auth", true)).toBe("/dashboard");
    expect(resolvePageRedirect("/de/auth", true)).toBe("/de/dashboard");
  });

  it("keeps authed users out of /dashboard and anonymous users out of /auth", () => {
    expect(resolvePageRedirect("/dashboard", true)).toBeNull();
    expect(resolvePageRedirect("/auth", false)).toBeNull();
  });

  it("respects path boundaries", () => {
    expect(resolvePageRedirect("/dashboardx", false)).toBeNull();
    expect(resolvePageRedirect("/authx", true)).toBeNull();
  });

  it("ignores unrelated pages regardless of token", () => {
    expect(resolvePageRedirect("/about", false)).toBeNull();
    expect(resolvePageRedirect("/privacy", true)).toBeNull();
  });

  it("does not redirect a bare locale path", () => {
    expect(resolvePageRedirect("/en", false)).toBeNull();
    expect(resolvePageRedirect("/en", true)).toBeNull();
  });

  it("treats a partial locale match as a path prefix, not a locale (legacy behavior)", () => {
    expect(resolvePageRedirect("/en-US/dashboard", false)).toBeNull();
  });
});

describe("shared/lib/middleware-routing:resolveDocsPath", () => {
  it("rewrites an unprefixed docs url to the default locale", () => {
    expect(resolveDocsPath("/docs")).toEqual({
      pathname: `/${DEFAULT_LOCALE}/docs`,
      type: "rewrite",
    });
    expect(resolveDocsPath("/docs/cli")).toEqual({
      pathname: `/${DEFAULT_LOCALE}/docs/cli`,
      type: "rewrite",
    });
  });

  it("redirects an explicit default-locale prefix to the unprefixed url", () => {
    expect(resolveDocsPath(`/${DEFAULT_LOCALE}/docs`)).toEqual({
      pathname: "/docs",
      type: "redirect",
    });
  });

  it("redirects other locales to the unprefixed url", () => {
    expect(resolveDocsPath("/ru/docs")).toEqual({ pathname: "/docs", type: "redirect" });
    expect(resolveDocsPath("/ru/docs/cli")).toEqual({ pathname: "/docs/cli", type: "redirect" });
  });

  it("ignores non-docs paths", () => {
    expect(resolveDocsPath("/about")).toBeNull();
    expect(resolveDocsPath("/ru/dashboard")).toBeNull();
    expect(resolveDocsPath("/docsx")).toBeNull();
  });

  it("does not rewrite a bare locale path", () => {
    expect(resolveDocsPath("/ru")).toBeNull();
    expect(resolveDocsPath(`/${DEFAULT_LOCALE}`)).toBeNull();
  });
});

describe("shared/lib/middleware-routing:buildRateLimitBody", () => {
  it("returns a tRPC envelope with a public message code for /trpc", () => {
    const body = buildRateLimitBody("/api/trpc/repo.getAll", "req-1") as {
      error: { json: Record<string, unknown> };
    };

    expect(body.error.json).toMatchObject({
      code: -32_029,
      data: {
        code: "TOO_MANY_REQUESTS",
        httpStatus: 429,
        kind: "trpc",
        messageCode: "MEMBER_RATE_LIMITED",
        params: null,
        requestId: "req-1",
        zodError: null,
      },
      message: "You're sending requests too often. Please wait.",
    });
    expect(readErrorPayload(body.error.json).messageCode).toBe("MEMBER_RATE_LIMITED");
  });

  it("keeps a plain JSON error for non-tRPC routes", () => {
    expect(buildRateLimitBody("/api/webhooks/github", "req-1")).toEqual({
      error: "Too Many Requests",
      message: "You're sending requests too often. Please wait.",
    });
  });

  it("also recognizes the legacy /trpc prefix", () => {
    expect(buildRateLimitBody("/trpc/repo.getAll", "req-1")).toHaveProperty("error.json");
  });
});
