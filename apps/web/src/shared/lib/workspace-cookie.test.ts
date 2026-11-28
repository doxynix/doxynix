// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearWorkspaceCookie,
  getWorkspaceCookie,
  setWorkspaceCookie,
  WS_COOKIE,
  WS_HEADER,
} from "./workspace-cookie";

const WORKSPACE_ID = "0190f0e0-7a1b-7c2d-8e3f-4a5b6c7d8e9f";

beforeEach(() => {
  for (const entry of document.cookie.split("; ")) {
    const name = entry.split("=")[0];
    if (name) {
      document.cookie = `${name}=; path=/; max-age=0`;
    }
  }
});

describe("workspace cookie contract", () => {
  it("exposes the cookie and header names shared with the server", () => {
    expect(WS_COOKIE).toBe("doxynix_workspace");
    expect(WS_HEADER).toBe("X-Workspace-Id");
  });

  it("round-trips a workspace id through the cookie", () => {
    setWorkspaceCookie(WORKSPACE_ID);

    expect(getWorkspaceCookie()).toBe(WORKSPACE_ID);
  });

  it("writes the cookie with a one-year lifetime on the root path", () => {
    const write = vi.spyOn(document, "cookie", "set");

    setWorkspaceCookie(WORKSPACE_ID);

    expect(write).toHaveBeenCalledWith(
      `${WS_COOKIE}=${WORKSPACE_ID}; path=/; max-age=31536000; SameSite=Lax`,
    );
    write.mockRestore();
  });

  it("percent-encodes a value that is not cookie-safe and reads it back decoded", () => {
    setWorkspaceCookie("a b");

    expect(document.cookie).toContain(`${WS_COOKIE}=a%20b`);
    expect(getWorkspaceCookie()).toBe("a b");
  });

  it("finds the cookie when other cookies are present", () => {
    document.cookie = "other=1; path=/";
    setWorkspaceCookie(WORKSPACE_ID);

    expect(getWorkspaceCookie()).toBe(WORKSPACE_ID);
  });

  it("returns undefined when the cookie is absent", () => {
    expect(getWorkspaceCookie()).toBeUndefined();
  });

  it("treats an empty cookie value as absent", () => {
    document.cookie = `${WS_COOKIE}=; path=/`;

    expect(getWorkspaceCookie()).toBeUndefined();
  });

  it("returns the raw value when percent-decoding fails", () => {
    document.cookie = `${WS_COOKIE}=%E0%A4%A; path=/`;

    expect(getWorkspaceCookie()).toBe("%E0%A4%A");
  });

  it("clears the cookie", () => {
    setWorkspaceCookie(WORKSPACE_ID);

    clearWorkspaceCookie();

    expect(getWorkspaceCookie()).toBeUndefined();
    expect(document.cookie).not.toContain(WS_COOKIE);
  });

  it("is inert during server rendering when document is unavailable", () => {
    vi.stubGlobal("document", undefined);

    expect(getWorkspaceCookie()).toBeUndefined();
    expect(() => setWorkspaceCookie(WORKSPACE_ID)).not.toThrow();
    expect(() => clearWorkspaceCookie()).not.toThrow();
  });
});
