import { Axiom } from "@axiomhq/js";
import { AxiomJSTransport, Logger } from "@axiomhq/logging";
import pino from "pino";
import pretty from "pino-pretty";

import { IS_PROD } from "@/shared/config/env.flags";
import { AXIOM_DATASET, AXIOM_TOKEN } from "@/shared/config/env.server";

import { requestContext } from "../utils/request-context";
import { sanitizePayload } from "../utils/sanitize-payload";

type SerializedError = {
  kind: string;
  message: string;
  stack?: string;
};

type LogPayload = Record<string, unknown> & {
  error?: Error | unknown;
  msg: string;
};

const prepareData = (payload: LogPayload) => {
  const store = requestContext.getStore();

  const rawData = { ...store, ...payload };

  if (rawData.error instanceof Error) {
    rawData.error = {
      kind: rawData.error.name,
      message: rawData.error.message,
      stack: rawData.error.stack,
    } satisfies SerializedError;
  }

  const sanitized = sanitizePayload(rawData) as Record<string, unknown>;

  // A sanitizer fallback has no `msg`, which would print the literal "undefined".
  if (!("msg" in sanitized)) {
    return { ...sanitized, msg: rawData.msg };
  }

  return sanitized;
};

const createPinoLogger = () => {
  if (IS_PROD) {
    return pino({ level: "info" });
  }

  const stream = pretty({
    colorize: true,
    ignore: "pid,hostname",
    messageKey: "msg",
    translateTime: "HH:MM:ss",
  });

  return pino(
    {
      base: undefined,
      level: "debug",
    },
    stream,
  );
};

const pinoLogger = createPinoLogger();

const axiomLogger = (() => {
  if (!(IS_PROD && AXIOM_TOKEN && AXIOM_DATASET)) {
    return null;
  }

  return new Logger({
    logLevel: "debug",
    transports: [
      new AxiomJSTransport({ axiom: new Axiom({ token: AXIOM_TOKEN }), dataset: AXIOM_DATASET }),
    ],
  });
})();

const log = (level: "debug" | "error" | "info" | "warn", payload: LogPayload) => {
  const data = prepareData(payload);
  const { msg, ...rest } = data;

  const message = String(msg);

  // A sink failure must not abort the request that is being logged: by the time this runs the
  // caller may already be building an error response.
  try {
    if (IS_PROD && axiomLogger) {
      axiomLogger[level](message, rest);
    } else {
      pinoLogger[level](rest, message);
    }
  } catch (error) {
    console.error("[app-logger] sink failure", error);
  }
};

export const appLogger = {
  debug: (payload: LogPayload) => log("debug", payload),
  error: (payload: LogPayload) => log("error", payload),
  flush: async () => {
    if (IS_PROD && axiomLogger) {
      await axiomLogger.flush();
    }
  },
  info: (payload: LogPayload) => log("info", payload),

  warn: (payload: LogPayload) => log("warn", payload),
};
