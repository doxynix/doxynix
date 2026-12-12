import dns from "node:dns";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "@/server/core/api-error";
import { auth } from "@/server/core/auth";

import { isSafeIp, POST, ssrfSafeLookup } from "./route";

const mocks = vi.hoisted(() => ({
  appLogger: { error: vi.fn(), warn: vi.fn() },
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/server/core/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));

const globalFetchMock = vi.fn();
vi.stubGlobal("fetch", globalFetchMock);

describe("Proxy API Route — SSRF Prevention Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth.api.getSession).mockResolvedValue({
      user: { id: "usr-1" },
    } as any);
  });

  describe("1. isSafeIp (SSRF IP blacklist validation)", () => {
    it("permits safe public IPs", () => {
      expect(isSafeIp("8.8.8.8")).toBe(true);
      expect(isSafeIp("1.1.1.1")).toBe(true);
      expect(isSafeIp("140.82.121.4")).toBe(true);
    });

    it.each([
      ["127.0.0.1", "loopback"],
      ["::1", "loopback"],
      ["169.254.169.254", "cloud metadata (AWS/GCP)"],
      ["192.168.1.1", "private subnet"],
      ["10.0.0.1", "private subnet"],
      ["172.16.0.1", "private subnet"],
      ["fc00::", "unique local IPv6"],
      ["fe80::1", "link local IPv6"],
      ["0.0.0.0", "unspecified"],
      ["255.255.255.255", "broadcast"],
    ])("blocks unsafe IP %s (%s)", (ip) => {
      expect(isSafeIp(ip)).toBe(false);
    });

    // breaks when: isSafeIp throws or defaults to allowed on an address the parser cannot classify.
    it("treats an address it cannot parse as unsafe instead of throwing", () => {
      expect(() => isSafeIp("not-an-ip")).not.toThrow();
      expect(isSafeIp("not-an-ip")).toBe(false);
    });
  });

  describe("2. ssrfSafeLookup (DNS hook for Undici Agent)", () => {
    it("allows safe resolved addresses through", () => {
      const cb = vi.fn();
      vi.spyOn(dns, "lookup").mockImplementation(((_h: any, _o: any, callback?: any) => {
        const cbFn = typeof _o === "function" ? _o : callback;
        cbFn(null, "8.8.8.8", 4);
      }) as any);

      ssrfSafeLookup("google.com", {}, cb);
      expect(cb).toHaveBeenCalledWith(null, "8.8.8.8", 4);
    });

    it("rejects loopback address and throws Unsafe target IP error", () => {
      const cb = vi.fn();
      vi.spyOn(dns, "lookup").mockImplementation(((_h: any, _o: any, callback?: any) => {
        const cbFn = typeof _o === "function" ? _o : callback;
        cbFn(null, "127.0.0.1", 4);
      }) as any);

      ssrfSafeLookup("localhost", {}, cb);
      expect(cb).toHaveBeenCalledWith(expect.any(Error), null, null);
      expect(cb.mock.calls[0]![0].message).toBe("Forbidden: Unsafe target IP detected");
    });

    // breaks when: a DNS failure is swallowed as a success, letting the socket connect to no address.
    it("surfaces a DNS lookup failure to the socket layer", () => {
      const cb = vi.fn();
      const lookupError = new Error("ENOTFOUND");
      vi.spyOn(dns, "lookup").mockImplementation(((_h: any, _o: any, callback?: any) => {
        const cbFn = typeof _o === "function" ? _o : callback;
        cbFn(lookupError);
      }) as any);

      ssrfSafeLookup("missing.invalid", {}, cb);

      expect(cb).toHaveBeenCalledWith(lookupError, null, null);
    });

    // breaks when: an unclassifiable address falls through to a successful connect instead of failing closed.
    it("fails closed when the resolved address cannot be classified", () => {
      const cb = vi.fn();
      vi.spyOn(dns, "lookup").mockImplementation(((_h: any, _o: any, callback?: any) => {
        const cbFn = typeof _o === "function" ? _o : callback;
        cbFn(null, "not-an-ip", 4);
      }) as any);

      ssrfSafeLookup("weird.invalid", {}, cb);

      expect(cb).toHaveBeenCalledWith(expect.any(Error), null, null);
      expect(cb.mock.calls[0]![0]).not.toBeInstanceOf(AppError);
    });
  });

  describe("3. POST handler protocol and header sanitization", () => {
    // breaks when: the session guard is bypassed, letting an anonymous caller use the proxy as an open relay.
    it("refuses an unauthenticated caller before reading the target", async () => {
      vi.mocked(auth.api.getSession).mockResolvedValueOnce(null);

      const req = new Request("http://localhost/api/proxy", {
        body: JSON.stringify({ method: "GET", url: "https://example.com/api" }),
        method: "POST",
      });

      const res = await POST(req);

      expect(res.status).toBe(401);
      await expect(res.json()).resolves.toEqual({
        error: {
          code: "UNAUTHORIZED",
          message: "Unauthorized",
          messageCode: "UNAUTHORIZED",
          params: null,
          requestId: expect.any(String),
        },
      });
      expect(globalFetchMock).not.toHaveBeenCalled();
    });

    // breaks when: the missing-parameter guard is removed, so fetch is called with an undefined target.
    it("rejects a request that omits url or method", async () => {
      const req = new Request("http://localhost/api/proxy", {
        body: JSON.stringify({ method: "GET" }),
        method: "POST",
      });

      const res = await POST(req);

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toEqual({
        error: {
          code: "BAD_REQUEST",
          message: "Missing url or method parameters",
          messageCode: "PROXY_MISSING_PARAMS",
          params: null,
          requestId: expect.any(String),
        },
      });
      expect(globalFetchMock).not.toHaveBeenCalled();
    });

    // breaks when: an unparseable URL throws through as a server fault instead of a 400.
    it("rejects an unparseable URL as a bad request", async () => {
      const req = new Request("http://localhost/api/proxy", {
        body: JSON.stringify({ method: "GET", url: "not a url" }),
        method: "POST",
      });

      const res = await POST(req);

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toEqual({
        error: {
          code: "BAD_REQUEST",
          message: "Invalid URL format",
          messageCode: "PROXY_URL_INVALID",
          params: null,
          requestId: expect.any(String),
        },
      });
      expect(globalFetchMock).not.toHaveBeenCalled();
    });

    // breaks when: the non-GET body branch is dropped, so every proxied write arrives empty.
    it("forwards a JSON body on a non-GET request as a serialized string", async () => {
      globalFetchMock.mockResolvedValueOnce({
        headers: new Headers(),
        status: 201,
        text: async () => "created",
      });

      const req = new Request("http://localhost/api/proxy", {
        body: JSON.stringify({
          body: { hello: "world" },
          method: "POST",
          url: "https://example.com/api",
        }),
        method: "POST",
      });

      await POST(req);

      expect(globalFetchMock).toHaveBeenCalledWith(
        "https://example.com/api",
        expect.objectContaining({ body: '{"hello":"world"}', method: "POST" }),
      );
    });

    it("forwards an already-serialized string body unchanged", async () => {
      globalFetchMock.mockResolvedValueOnce({
        headers: new Headers(),
        status: 200,
        text: async () => "ok",
      });

      const req = new Request("http://localhost/api/proxy", {
        body: JSON.stringify({
          body: "raw=payload",
          method: "PUT",
          url: "https://example.com/api",
        }),
        method: "POST",
      });

      await POST(req);

      expect(globalFetchMock).toHaveBeenCalledWith(
        "https://example.com/api",
        expect.objectContaining({ body: "raw=payload", method: "PUT" }),
      );
    });

    it("rejects a body that is not an object before touching the network", async () => {
      const req = new Request("http://localhost/api/proxy", {
        body: JSON.stringify("not-an-object"),
        method: "POST",
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
      expect(globalFetchMock).not.toHaveBeenCalled();
    });

    it("rejects a non-string header value that undici could not send", async () => {
      const req = new Request("http://localhost/api/proxy", {
        body: JSON.stringify({
          headers: { "x-trace": { nested: true } },
          method: "GET",
          url: "https://example.com/api",
        }),
        method: "POST",
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
      expect(globalFetchMock).not.toHaveBeenCalled();
    });

    it("strictly forbids non-http protocols (file://, gopher://)", async () => {
      const req = new Request("http://localhost/api/proxy", {
        body: JSON.stringify({ method: "GET", url: "file:///etc/passwd" }),
        method: "POST",
      });

      const res = await POST(req);
      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toEqual({
        error: {
          code: "FORBIDDEN",
          message: "Forbidden: Unsafe protocol",
          messageCode: "PROXY_UNSAFE_TARGET",
          params: null,
          requestId: expect.any(String),
        },
      });
    });

    it("reports a 502 with the shared envelope when the upstream is unreachable", async () => {
      globalFetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

      const req = new Request("http://localhost/api/proxy", {
        body: JSON.stringify({ method: "GET", url: "https://example.com/api" }),
        method: "POST",
      });

      const res = await POST(req);

      expect(res.status).toBe(502);
      await expect(res.json()).resolves.toEqual({
        error: {
          code: "BAD_GATEWAY",
          message: "Proxy Error",
          messageCode: null,
          params: null,
          requestId: expect.any(String),
        },
      });
    });

    it("unwraps an AppError that undici wrapped in TypeError to keep the SSRF 403", async () => {
      globalFetchMock.mockRejectedValueOnce(
        new TypeError("fetch failed", {
          cause: new AppError({
            code: "FORBIDDEN",
            publicMessage: "Forbidden: Unsafe target IP detected",
          }),
        }),
      );

      const req = new Request("http://localhost/api/proxy", {
        body: JSON.stringify({ method: "GET", url: "http://127.0.0.1/api" }),
        method: "POST",
      });

      const res = await POST(req);

      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "FORBIDDEN", message: "Forbidden: Unsafe target IP detected" },
      });
    });

    it("strips sensitive headers (cookie, host, connection) before sending request", async () => {
      globalFetchMock.mockResolvedValueOnce({
        headers: new Headers(),
        status: 200,
        text: async () => "ok",
      });

      const req = new Request("http://localhost/api/proxy", {
        body: JSON.stringify({
          headers: { connection: "close", cookie: "secret=1", host: "evil.com", "x-custom": "ok" },
          method: "GET",
          url: "https://example.com/api",
        }),
        method: "POST",
      });

      await POST(req);

      expect(globalFetchMock).toHaveBeenCalledWith(
        "https://example.com/api",
        expect.objectContaining({
          headers: { "x-custom": "ok" },
        }),
      );
    });
  });
});
