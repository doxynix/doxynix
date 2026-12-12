import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const axiomCalls: unknown[][] = [];
  const loggerCalls: unknown[][] = [];
  const pinoCalls: unknown[][] = [];
  const prettyCalls: unknown[][] = [];
  const pinoLogger = {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  };
  const stream = { write: vi.fn() };

  return {
    Axiom: vi.fn((...args: unknown[]) => axiomCalls.push(args)),
    axiomCalls,
    Logger: vi.fn((...args: unknown[]) => loggerCalls.push(args)),
    loggerCalls,
    pino: vi.fn((...args: unknown[]) => {
      pinoCalls.push(args);
      return pinoLogger;
    }),
    pinoCalls,
    pinoLogger,
    pretty: vi.fn((...args: unknown[]) => {
      prettyCalls.push(args);
      return stream;
    }),
    prettyCalls,
    stream,
  };
});

vi.mock("pino", () => ({ default: mocks.pino }));
vi.mock("pino-pretty", () => ({ default: mocks.pretty }));
vi.mock("@axiomhq/js", () => ({ Axiom: mocks.Axiom }));
vi.mock("@axiomhq/logging", () => ({
  AxiomJSTransport: vi.fn(),
  Logger: mocks.Logger,
}));
vi.mock("@/shared/config/env.flags", () => ({ IS_PROD: false }));
vi.mock("@/shared/config/env.server", () => ({
  APP_VERSION: "0.0.0-test",
  AXIOM_DATASET: undefined,
  AXIOM_TOKEN: undefined,
}));

import { buildRequestStore, requestContext } from "@/server/utils/request-context";

import { appLogger } from "./app-logger";

describe("appLogger (non-production)", () => {
  beforeEach(() => {
    for (const method of ["debug", "error", "info", "warn"] as const) {
      mocks.pinoLogger[method].mockClear();
    }
  });

  it("builds a debug pino logger with pretty transport and never wires Axiom", () => {
    // breaks when: the non-prod logger level drops to info, or Axiom is constructed without a token.
    expect(mocks.prettyCalls).toEqual([
      [
        {
          colorize: true,
          ignore: "pid,hostname",
          messageKey: "msg",
          translateTime: "HH:MM:ss",
        },
      ],
    ]);
    expect(mocks.pinoCalls).toEqual([[{ base: undefined, level: "debug" }, mocks.stream]]);
    expect(mocks.loggerCalls).toHaveLength(0);
    expect(mocks.axiomCalls).toHaveLength(0);
  });

  it("emits the message as pino's message argument and the fields as the payload", () => {
    // breaks when: msg is left inside the fields object or fields move into the message.
    appLogger.info({ msg: "Repository queued", repoId: "repo-1", userId: "user-1" });

    expect(mocks.pinoLogger.info).toHaveBeenCalledWith(
      { repoId: "repo-1", userId: "user-1" },
      "Repository queued",
    );
  });

  it.each(["debug", "info", "warn", "error"] as const)(
    "routes %s through the matching pino method",
    (level) => {
      // breaks when: a level is redirected to the wrong sink method.
      appLogger[level]({ attempt: 1, msg: "line" });

      expect(mocks.pinoLogger[level]).toHaveBeenCalledWith({ attempt: 1 }, "line");
    },
  );

  it("serializes an Error field into kind/message/stack before logging", () => {
    // breaks when: the raw Error is passed through or the stack is dropped.
    appLogger.error({ error: new TypeError("boom"), msg: "Handler failed" });

    expect(mocks.pinoLogger.error).toHaveBeenCalledWith(
      {
        error: {
          kind: "TypeError",
          message: "boom",
          stack: expect.stringContaining("boom"),
        },
      },
      "Handler failed",
    );
  });

  it("redacts sensitive keys and token patterns from field values", () => {
    // breaks when: a key-based secret or an inline GitHub/bearer token reaches the sink.
    appLogger.info({
      ghToken: `ghp_${"a".repeat(36)}`,
      header: "Bearer abcdef123456",
      msg: "Authorized",
      token: "ghp_secret",
    });

    expect(mocks.pinoLogger.info).toHaveBeenCalledWith(
      {
        ghToken: "[REDACTED_GH_TOKEN]",
        header: "Bearer [REDACTED]",
        token: "[REDACTED]",
      },
      "Authorized",
    );
  });

  it("truncates an oversized string field and records its original length", () => {
    // breaks when: a large payload is logged in full.
    const original = "x".repeat(1500);

    appLogger.info({ body: original, msg: "Oversized payload" });

    const [fields] = mocks.pinoLogger.info.mock.calls[0] as [{ body: string }];
    expect(fields.body).toBe(`${"x".repeat(1024)}... [TRUNCATED, ORIGINAL LENGTH: 1500]`);
  });

  it("does not throw when the payload cannot be serialized", () => {
    // breaks when: a hostile/self-referential field escapes sanitization and aborts the request.
    const payload = {
      meta: {
        toJSON() {
          throw new Error("cannot serialize");
        },
      },
      msg: "Unserializable",
    };

    expect(() => appLogger.info(payload)).not.toThrow();
    // The fallback drops every field, so the original message has to be carried over explicitly.
    expect(mocks.pinoLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({ _sanitization_error: true }),
      "Unserializable",
    );
  });

  // breaks when: a sink failure propagates, aborting the request that is being logged.
  it("does not throw when the log sink itself fails", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.pinoLogger.info.mockImplementationOnce(() => {
      throw new Error("sink down");
    });

    expect(() => appLogger.info({ msg: "Request finished" })).not.toThrow();
    expect(consoleError).toHaveBeenCalledWith(
      "[app-logger] sink failure",
      expect.objectContaining({ message: "sink down" }),
    );

    consoleError.mockRestore();
  });

  it("merges the active request context into every line", () => {
    // breaks when: requestId/path stop being attached to log lines from inside a request.
    const store = buildRequestStore({
      method: "GET",
      path: "/api/repos",
      req: new Request("http://localhost/api/repos", {
        headers: { "x-request-id": "req-9" },
      }),
    });

    requestContext.run(store, () => appLogger.info({ msg: "In request" }));

    expect(mocks.pinoLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/api/repos", requestId: "req-9" }),
      "In request",
    );
  });

  it("resolves flush without touching a remote sink in non-production", async () => {
    // breaks when: flush blocks on Axiom or throws because no transport was configured.
    await expect(appLogger.flush()).resolves.toBeUndefined();
    expect(mocks.loggerCalls).toHaveLength(0);
  });
});
