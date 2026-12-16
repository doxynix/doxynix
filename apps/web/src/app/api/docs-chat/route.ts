import { MessageCode } from "@doxynix/shared";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";

import { docsSource } from "@/shared/lib/docs-source";

import { getActiveModels } from "@/server/core/ai/ai-constants";
import {
  isUiMessageHistoryOverBudget,
  isUiMessageHistoryWellFormed,
  isUiMessageOverAttachmentBudget,
  isUiMessageOverBudget,
  sanitizeUiMessageTextParts,
} from "@/server/core/ai/control-token-sanitizer";
import { buildDocsChatSystemPrompt } from "@/server/core/ai/docs-chat.prompt";
import { docsChatTools } from "@/server/core/ai/docs-chat.tool";
import { getModelProfile } from "@/server/core/ai/model-profile";
import { resolveLanguageModel } from "@/server/core/ai/resolve-language-model";
import { AppError } from "@/server/core/api-error";
import { appLogger } from "@/server/core/app-logger";
import { docsChatGlobalLimiter, docsChatLimiter } from "@/server/core/ratelimit";
import { REDIS_CONFIG } from "@/server/utils/redis";
import { getIp } from "@/server/utils/request-context";
import { withApiHandler } from "@/server/utils/with-api-handler";

export const maxDuration = 45;

const MAX_MESSAGES = 20;
const MAX_QUESTION_LENGTH = 2000;

type IncomingPart = {
  text?: string;
  type?: string;
};

type IncomingMessage = {
  parts?: IncomingPart[];
  role?: string;
};

function readQuestion(messages: IncomingMessage[]): string {
  const lastUserMessage = [...messages].reverse().find((message) => {
    const candidate: unknown = message;

    return (
      candidate != null &&
      typeof candidate === "object" &&
      (candidate as IncomingMessage).role === "user"
    );
  });
  const parts: unknown = lastUserMessage?.parts;

  if (!Array.isArray(parts)) {
    return "";
  }

  return parts
    .filter((part) => {
      const candidate: unknown = part;

      return (
        candidate != null &&
        typeof candidate === "object" &&
        (candidate as IncomingPart).type === "text"
      );
    })
    .map((part) => (part as IncomingPart).text ?? "")
    .join("");
}

async function handler(req: Request) {
  let body: { messages?: IncomingMessage[] };

  try {
    body = (await req.json()) as { messages?: IncomingMessage[] };
  } catch {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.REQUEST_BODY_INVALID,
      publicMessage: "Invalid JSON body",
    });
  }

  const messages = body.messages;

  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.REQUEST_INVALID,
      publicMessage: "Invalid messages",
    });
  }

  const ip = getIp(req);

  try {
    const [perIp, global] = await Promise.all([
      docsChatLimiter.limit(REDIS_CONFIG.rateLimit.ip(ip)),
      docsChatGlobalLimiter.limit(REDIS_CONFIG.rateLimit.docsChatGlobal),
    ]);

    if (!perIp.success || !global.success) {
      throw new AppError({
        code: "TOO_MANY_REQUESTS",
        messageCode: MessageCode.AGENT_TOO_MANY_QUESTIONS,
        publicMessage: "Too many questions. Please try again later.",
      });
    }
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    appLogger.error({ error, msg: "docs_chat.rate_limit_failed" });

    throw new AppError({
      code: "INTERNAL_SERVER_ERROR",
      messageCode: MessageCode.AGENT_UNAVAILABLE,
      publicMessage: "The assistant is temporarily unavailable.",
      unexpected: true,
    });
  }

  // Malformed histories must fail as a 400 after the limiter instead of throwing in the converter.
  if (!isUiMessageHistoryWellFormed(messages)) {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.REQUEST_INVALID,
      publicMessage: "Invalid messages",
    });
  }

  const overBudget =
    isUiMessageHistoryOverBudget(messages) ||
    messages.some(
      (message) => isUiMessageOverBudget(message) || isUiMessageOverAttachmentBudget(message),
    );

  if (overBudget) {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.REQUEST_INVALID,
      publicMessage: "Invalid messages",
    });
  }

  // Stripping is quadratic on crafted splice chains, so it waits until the caller is rate-limited.
  const safeMessages = sanitizeUiMessageTextParts(messages);

  // Sanitizing can replace parts past the node/depth cap with null; reject before the converter.
  if (!isUiMessageHistoryWellFormed(safeMessages)) {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.REQUEST_INVALID,
      publicMessage: "Invalid messages",
    });
  }

  const question = readQuestion(safeMessages);

  if (question.trim().length === 0 || question.length > MAX_QUESTION_LENGTH) {
    throw new AppError({
      code: "BAD_REQUEST",
      messageCode: MessageCode.REQUEST_INVALID,
      publicMessage: "Invalid question",
    });
  }

  const activeModels = await getActiveModels();
  const modelId = activeModels.AGENT[0];

  if (modelId == null) {
    throw new AppError({
      code: "INTERNAL_SERVER_ERROR",
      messageCode: MessageCode.AGENT_UNAVAILABLE,
      publicMessage: "The assistant is temporarily unavailable.",
      unexpected: true,
    });
  }

  const pages = docsSource.getPages().map((page) => ({
    description: page.data.description,
    title: page.data.title,
    url: page.url,
  }));

  const result = streamText({
    abortSignal: req.signal,
    instructions: buildDocsChatSystemPrompt(pages),
    maxOutputTokens: 900,
    messages: await convertToModelMessages(safeMessages as UIMessage[]),
    model: resolveLanguageModel(modelId),
    onError: ({ error }) => {
      appLogger.error({ error, msg: "docs_chat.stream_failed" });
    },
    stopWhen: isStepCount(4),
    ...(getModelProfile(modelId).supportsTemperature ? { temperature: 0.2 } : {}),
    timeout: { chunkMs: 15_000, stepMs: 30_000, toolMs: 10_000 },
    tools: docsChatTools,
  });

  const uiMessageStream = toUIMessageStream({
    onError: (error) => {
      appLogger.error({ error, msg: "docs_chat.stream_error" });

      return "The assistant is temporarily unavailable. Please try again later.";
    },
    stream: result.stream,
  });

  return createUIMessageStreamResponse({ stream: uiMessageStream });
}

export const POST = withApiHandler(handler, { scope: "docs/chat" });
