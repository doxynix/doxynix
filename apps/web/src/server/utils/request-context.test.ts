import type { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  anonymizeIp,
  buildRequestStore,
  deriveProcedureStore,
  generateRequestId,
  getCountry,
  getIp,
  getUa,
  requestContext,
  resolveRequestId,
  sanitizeRequestId,
  withProcedureContext,
} from "./request-context";

type RequestExtras = {
  geo?: {
    country?: string;
  };
  ip?: string;
};

function createRequest(
  headers: Record<string, string> = {},
  extras: RequestExtras = {},
): NextRequest {
  return {
    ...extras,
    headers: new Headers(headers),
  } as NextRequest;
}

describe("request-context utils", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("@/shared/config/env.flags");
  });

  describe("anonymizeIp", () => {
    it("should keep local addresses and return null for unknown", () => {
      expect(anonymizeIp(null)).toBeNull();
      expect(anonymizeIp("unknown")).toBeNull();
      expect(anonymizeIp("127.0.0.1")).toBe("127.0.0.1");
      expect(anonymizeIp("::1")).toBe("::1");
    });

    it("should anonymize ipv4 and ipv6 addresses", () => {
      expect(anonymizeIp("192.168.10.22")).toBe("192.168.10.0");

      const inputIpv6 = "2001:0db8:85a3:0000:0000:8a2e:0370:7334";
      const expectedIpv6 = "2001:db8:85a3:0:0:0:0:0";
      expect(anonymizeIp(inputIpv6)).toBe(expectedIpv6);
    });

    it("should return null for invalid ip format", () => {
      expect(anonymizeIp("1:2:3")).toBeNull();
      expect(anonymizeIp("invalid-ip")).toBeNull();
    });
  });

  describe("getIp", () => {
    it("should use request.ip when present", () => {
      const request = createRequest({}, { ip: "10.10.10.10" });

      expect(getIp(request)).toBe("10.10.10.10");
    });

    it("should fallback to x-forwarded-for first entry", () => {
      const request = createRequest({
        "x-forwarded-for": "8.8.8.8, 1.1.1.1",
      });

      expect(getIp(request)).toBe("8.8.8.8");
    });

    it("should fallback to localhost when no ip info provided", () => {
      const request = createRequest();

      expect(getIp(request)).toBe("127.0.0.1");
    });
  });

  describe("getUa", () => {
    it("should return user-agent header when present", () => {
      const request = createRequest({
        "user-agent": "Mozilla/5.0",
      });

      expect(getUa(request)).toBe("Mozilla/5.0");
    });

    it("should return unknown when user-agent header is missing", () => {
      const request = createRequest();

      expect(getUa(request)).toBe("unknown");
    });
  });

  describe("getCountry", () => {
    it("should prioritize geo country when available", () => {
      const request = createRequest({}, { geo: { country: "DE" } });

      expect(getCountry(request)).toBe("DE");
    });

    it("should use x-vercel-ip-country header and uppercase value", () => {
      const request = createRequest({
        "x-vercel-ip-country": "pl",
      });

      expect(getCountry(request)).toBe("PL");
    });

    it("should return LOCAL in non-production mode when no country info exists", () => {
      const request = createRequest();

      expect(getCountry(request)).toBe("LOCAL");
    });
  });

  it("should return UNKNOWN in production when geo and headers are missing", async () => {
    vi.doMock("@/shared/config/env.flags", () => ({
      IS_PROD: true,
    }));

    const { getCountry } = await import("@/server/utils/request-context");

    expect(getCountry(createRequest())).toBe("UNKNOWN");
  });
});

describe("withProcedureContext", () => {
  function makeParent() {
    return deriveProcedureStore(
      {
        country: "LOCAL",
        ip: "203.0.113.0",
        method: "query",
        path: "/api/trpc",
        requestId: "req-1",
        userAgent: "vitest",
      },
      { method: "batch", path: "/api/trpc" },
    );
  }

  it("keeps concurrent procedures from clobbering each other's path", async () => {
    const parent = makeParent();

    const readPath = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return requestContext.getStore()?.path;
    };

    const [a, b] = await Promise.all([
      withProcedureContext(parent, { method: "query", path: "analytics.getTrends" }, readPath),
      withProcedureContext(parent, { method: "query", path: "repo.getAll" }, readPath),
    ]);

    expect(a).toBe("analytics.getTrends");
    expect(b).toBe("repo.getAll");
  });

  it("does not mutate the parent store", () => {
    const parent = makeParent();

    withProcedureContext(parent, { method: "query", path: "notification.getAll" }, () => null);

    expect(parent.path).toBe("/api/trpc");
  });

  it("preserves request-scoped fields from the parent", () => {
    const parent = makeParent();

    const child = deriveProcedureStore(parent, {
      method: "mutation",
      path: "repo.create",
      userId: "user-1",
      userRole: "USER",
    });

    expect(child.requestId).toBe("req-1");
    expect(child.ip).toBe("203.0.113.0");
    expect(child.userAgent).toBe("vitest");
    expect(child.method).toBe("mutation");
    expect(child.path).toBe("repo.create");
    expect(child.userId).toBe("user-1");
    expect(child.userRole).toBe("USER");
  });

  it("lets a procedure override the authenticated user on the store", () => {
    const parent = makeParent();

    const child = deriveProcedureStore(parent, {
      method: "query",
      path: "user.me",
      userId: "user-2",
    });

    expect(child.userId).toBe("user-2");
  });
});

describe("sanitizeRequestId", () => {
  it("returns undefined for missing ids", () => {
    expect(sanitizeRequestId(null)).toBeUndefined();
    expect(sanitizeRequestId(undefined)).toBeUndefined();
  });

  it("trims surrounding whitespace", () => {
    expect(sanitizeRequestId("  req-abc_123  ")).toBe("req-abc_123");
  });

  it("rejects blank ids", () => {
    expect(sanitizeRequestId("   ")).toBeUndefined();
  });

  it("accepts 64 characters and rejects 65", () => {
    const atLimit = "a".repeat(64);

    expect(sanitizeRequestId(atLimit)).toBe(atLimit);
    expect(sanitizeRequestId("a".repeat(65))).toBeUndefined();
  });

  it("rejects ids with characters outside the allowed set", () => {
    expect(sanitizeRequestId("req 123")).toBeUndefined();
    expect(sanitizeRequestId("req/123")).toBeUndefined();
  });

  it("accepts a single character", () => {
    expect(sanitizeRequestId("a")).toBe("a");
  });
});

describe("resolveRequestId", () => {
  it("prefers a valid existing id over the header", () => {
    const request = createRequest({ "x-request-id": "from-header" });

    expect(resolveRequestId(request, "from-caller")).toBe("from-caller");
  });

  it("sanitizes the existing id", () => {
    const request = createRequest({ "x-request-id": "from-header" });

    expect(resolveRequestId(request, "  caller-id  ")).toBe("caller-id");
  });

  it("does not fall back to the header when the existing id is invalid", () => {
    const request = createRequest({ "x-request-id": "from-header" });

    expect(resolveRequestId(request, "bad id")).toBeUndefined();
  });

  it("falls back to the x-request-id header", () => {
    const request = createRequest({ "x-request-id": "from-header" });

    expect(resolveRequestId(request)).toBe("from-header");
  });

  it("returns undefined without an existing id or a request", () => {
    expect(resolveRequestId(undefined)).toBeUndefined();
    expect(resolveRequestId(createRequest())).toBeUndefined();
  });
});

describe("generateRequestId", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns a random uuid", () => {
    expect(generateRequestId()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("throws when the runtime has no crypto.randomUUID", () => {
    vi.stubGlobal("crypto", {});

    expect(() => generateRequestId()).toThrow("crypto.randomUUID is not available in this runtime");
  });
});

describe("buildRequestStore", () => {
  const headers = {
    origin: "https://app.test",
    referer: "https://app.test/repos",
    "user-agent": "vitest-agent",
    "x-forwarded-for": "203.0.113.45",
    "x-request-id": "hdr-request-1",
    "x-vercel-ip-country": "de",
  };

  it("copies the request metadata into the store", () => {
    const store = buildRequestStore({
      apiKeyScopes: ["repo:read"],
      method: "POST",
      path: "/api/trpc",
      req: createRequest(headers),
      userId: "user-1",
      userRole: "ADMIN",
      workspaceId: "ws-1",
    });

    expect(store.apiKeyScopes).toEqual(["repo:read"]);
    expect(store.auditRealtime?.published).toBe(false);
    expect(store.country).toBe("DE");
    expect(store.ip).toBe("203.0.113.0");
    expect(store.method).toBe("POST");
    expect(store.origin).toBe("https://app.test");
    expect(store.path).toBe("/api/trpc");
    expect(store.referer).toBe("https://app.test/repos");
    expect(store.requestId).toBe("hdr-request-1");
    expect(store.userAgent).toBe("vitest-agent");
    expect(store.userId).toBe("user-1");
    expect(store.userRole).toBe("ADMIN");
    expect(store.workspaceId).toBe("ws-1");
  });

  it("leaves origin and referer unset when the request has no such headers", () => {
    const store = buildRequestStore({ method: "GET", path: "/", req: createRequest() });

    expect(store.origin).toBeUndefined();
    expect(store.referer).toBeUndefined();
  });

  it("gives every store fresh memo maps and audit state", () => {
    const first = buildRequestStore({ method: "GET", path: "/a", req: createRequest() });
    const second = buildRequestStore({ method: "GET", path: "/b", req: createRequest() });

    expect(first.entitlementMemo).toBeInstanceOf(Map);
    expect(first.githubTokenMemo).toBeInstanceOf(Map);
    expect(first.workspaceMemo).toBeInstanceOf(Map);
    expect(first.entitlementMemo).not.toBe(second.entitlementMemo);
    expect(first.githubTokenMemo).not.toBe(second.githubTokenMemo);
    expect(first.workspaceMemo).not.toBe(second.workspaceMemo);
    expect(first.auditRealtime).not.toBe(second.auditRealtime);
  });

  it("generates a request id when neither the caller nor the header supplies one", () => {
    const store = buildRequestStore({ method: "GET", path: "/", req: createRequest() });

    expect(store.requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
  });

  it("prefers a valid caller-supplied request id over the header", () => {
    const store = buildRequestStore({
      method: "GET",
      path: "/",
      req: createRequest({ "x-request-id": "from-header" }),
      requestId: "from-caller",
    });

    expect(store.requestId).toBe("from-caller");
  });

  it("falls back to the header when the caller-supplied request id is invalid", () => {
    const store = buildRequestStore({
      method: "GET",
      path: "/",
      req: createRequest({ "x-request-id": "from-header" }),
      requestId: "bad id",
    });

    expect(store.requestId).toBe("from-header");
  });
});

describe("requestContext singleton", () => {
  it("survives a duplicate module instance, so db.ts and the route handler share one store", async () => {
    vi.resetModules();
    const reimported = await import("@/server/utils/request-context");

    expect(reimported.requestContext).toBe(requestContext);

    const seen = reimported.requestContext.run(
      {
        country: "LOCAL",
        ip: null,
        method: "GET",
        path: "/api/auth",
        requestId: "shared-1",
        userAgent: "vitest",
      },
      () => requestContext.getStore()?.requestId,
    );

    expect(seen).toBe("shared-1");
  });
});
