import type * as NextServer from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  appLogger: {
    debug: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(() => Promise.resolve()),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock("next/server", async (importOriginal) => {
  const original = await importOriginal<typeof NextServer>();
  return { ...original, after: mocks.after };
});
vi.mock("@/shared/config/env.flags", () => ({ IS_PROD: true }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));

import { AppError } from "@/server/core/api-error";

import { withApiHandler } from "./with-api-handler";

const req = (requestId?: string) =>
  new Request("http://localhost/api/things", {
    headers: requestId == null ? undefined : { "x-request-id": requestId },
  });

describe("withApiHandler (production)", () => {
  beforeEach(() => {
    mocks.appLogger.error.mockClear();
    mocks.appLogger.flush.mockClear();
    mocks.appLogger.warn.mockClear();
    mocks.after.mockClear();
  });

  it("returns the generic 500 shape for an unknown throw without leaking its message", async () => {
    // breaks when: the thrown message reaches the client or the request id is dropped.
    const handler = withApiHandler(async () => {
      throw new Error("database password is hunter2");
    });

    const res = await handler(req("req-prod-1"));

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred, please try again later.",
        messageCode: null,
        params: null,
        requestId: "req-prod-1",
      },
    });
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ code: "INTERNAL_SERVER_ERROR", unexpected: true }),
    );
  });

  it("defers a production flush for an unexpected error", async () => {
    // breaks when: the Axiom buffer is never drained after an unhandled production error.
    const handler = withApiHandler(async () => {
      throw new Error("boom");
    });

    await handler(req());

    expect(mocks.after).toHaveBeenCalledTimes(1);
    const deferred = mocks.after.mock.calls[0]?.[0] as () => Promise<void>;
    expect(mocks.appLogger.flush).not.toHaveBeenCalled();

    await deferred();
    expect(mocks.appLogger.flush).toHaveBeenCalledTimes(1);
  });

  it("serializes an expected AppError at its public status and carries the request id", async () => {
    // breaks when: a known AppError is masked into a 500 or the request id is lost.
    const handler = withApiHandler(async () => {
      throw new AppError({ code: "NOT_FOUND", publicMessage: "Repository not found" });
    });

    const res = await handler(req("req-prod-2"));

    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Repository not found",
        messageCode: null,
        params: null,
        requestId: "req-prod-2",
      },
    });
    expect(mocks.appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ code: "NOT_FOUND", unexpected: false }),
    );
    expect(mocks.appLogger.error).not.toHaveBeenCalled();
  });

  it("does not flush for an expected AppError", async () => {
    // breaks when: every failure triggers the Axiom flush branch.
    const handler = withApiHandler(async () => {
      throw new AppError({ code: "CONFLICT", publicMessage: "Already exists" });
    });

    await handler(req());

    expect(mocks.after).not.toHaveBeenCalled();
  });

  it("names the scope on an unexpected error report", async () => {
    // breaks when: the error log loses the route scope that tells an operator where it failed.
    const handler = withApiHandler(
      async () => {
        throw new Error("boom");
      },
      { scope: "repos" },
    );

    await handler(req());

    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Unhandled API error in repos" }),
    );
  });

  it("names the scope on an expected error report", async () => {
    // breaks when: the warn log drops the scope or reports the unexpected wording.
    const handler = withApiHandler(
      async () => {
        throw new AppError({ code: "NOT_FOUND", publicMessage: "Repository not found" });
      },
      { scope: "repos" },
    );

    await handler(req());

    expect(mocks.appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "API error in repos" }),
    );
  });
});
