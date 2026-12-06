import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const axiomClient = { flush: vi.fn(), ingest: vi.fn() };
  const transport = { transport: "axiom" };
  const axiomCalls: unknown[][] = [];
  const loggerCalls: unknown[][] = [];
  const pinoCalls: unknown[][] = [];
  const transportCalls: unknown[][] = [];
  const axiomLogger = {
    debug: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(() => Promise.resolve()),
    info: vi.fn(),
    warn: vi.fn(),
  };
  const pinoLogger = {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  };

  return {
    Axiom: vi.fn(function AxiomMock(this: unknown, ...args: unknown[]) {
      axiomCalls.push(args);
      return axiomClient;
    }),
    AxiomJSTransport: vi.fn(function TransportMock(this: unknown, ...args: unknown[]) {
      transportCalls.push(args);
      return transport;
    }),
    axiomCalls,
    axiomClient,
    axiomLogger,
    Logger: vi.fn(function LoggerMock(this: unknown, ...args: unknown[]) {
      loggerCalls.push(args);
      return axiomLogger;
    }),
    loggerCalls,
    pino: vi.fn((...args: unknown[]) => {
      pinoCalls.push(args);
      return pinoLogger;
    }),
    pinoCalls,
    pinoLogger,
    transport,
    transportCalls,
  };
});

vi.mock("pino", () => ({ default: mocks.pino }));
vi.mock("pino-pretty", () => ({ default: vi.fn() }));
vi.mock("@axiomhq/js", () => ({ Axiom: mocks.Axiom }));
vi.mock("@axiomhq/logging", () => ({
  AxiomJSTransport: mocks.AxiomJSTransport,
  Logger: mocks.Logger,
}));
vi.mock("@/shared/config/env.flags", () => ({ IS_PROD: true }));
vi.mock("@/shared/config/env.server", () => ({
  APP_VERSION: "0.0.0-test",
  AXIOM_DATASET: "axiom-dataset",
  AXIOM_TOKEN: "axiom-token",
}));

import { appLogger } from "./app-logger";

describe("appLogger (production with Axiom)", () => {
  beforeEach(() => {
    for (const method of ["debug", "error", "info", "warn"] as const) {
      mocks.axiomLogger[method].mockClear();
      mocks.pinoLogger[method].mockClear();
    }
    mocks.axiomLogger.flush.mockClear();
  });

  it("wires the Axiom client, transport and remote logger from the configured credentials", () => {
    // breaks when: the token/dataset is dropped or the transport is built without the client.
    expect(mocks.axiomCalls).toEqual([[{ token: "axiom-token" }]]);
    expect(mocks.transportCalls).toEqual([
      [{ axiom: mocks.axiomClient, dataset: "axiom-dataset" }],
    ]);
    expect(mocks.loggerCalls).toEqual([[{ logLevel: "debug", transports: [mocks.transport] }]]);
  });

  it.each(["debug", "info", "warn", "error"] as const)(
    "routes %s to Axiom with the message and fields, not to pino",
    (level) => {
      // breaks when: production lines stay on the local pino sink or lose their fields.
      appLogger[level]({ msg: "Remote line", runId: "run-1" });

      expect(mocks.axiomLogger[level]).toHaveBeenCalledWith("Remote line", { runId: "run-1" });
      expect(mocks.pinoLogger[level]).not.toHaveBeenCalled();
    },
  );

  it("sends a serialized error to Axiom, including its kind and stack", () => {
    // breaks when: production loses the error detail that is needed to diagnose a failure.
    appLogger.error({ error: new RangeError("out of bounds"), msg: "Analysis failed" });

    expect(mocks.axiomLogger.error).toHaveBeenCalledWith("Analysis failed", {
      error: {
        kind: "RangeError",
        message: "out of bounds",
        stack: expect.stringContaining("out of bounds"),
      },
    });
  });

  it("awaits the Axiom flush instead of firing and forgetting", async () => {
    // breaks when: flush() resolves before the transport has drained.
    let release: (() => void) | undefined;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    mocks.axiomLogger.flush.mockReturnValueOnce(pending);

    let settled = false;
    const flushing = appLogger.flush().then(() => {
      settled = true;
    });

    await Promise.resolve();
    expect(settled).toBe(false);

    release?.();
    await flushing;
    expect(settled).toBe(true);
  });
});
