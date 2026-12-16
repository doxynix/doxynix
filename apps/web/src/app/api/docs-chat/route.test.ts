import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as ControlTokenSanitizer from "@/server/core/ai/control-token-sanitizer";

type StreamTextOptions = {
  abortSignal: AbortSignal;
  instructions: string;
  maxOutputTokens: number;
  messages: unknown[];
  model: unknown;
  stopWhen: (args: { steps: unknown[] }) => boolean;
  temperature?: number;
  timeout: { chunkMs: number; stepMs: number; toolMs: number };
  tools: unknown;
};

type UIMessageStreamOptions = {
  onError: (error: unknown) => string;
  stream: unknown;
};

const MODEL_MESSAGES = [{ content: "How do I install the CLI?", role: "user" }];
const UNAVAILABLE = "The assistant is temporarily unavailable.";
const STREAM_FAILURE = "The assistant is temporarily unavailable. Please try again later.";
const DOCS_PAGES = [
  {
    data: { description: "Install the CLI and run your first analysis.", title: "Quickstart" },
    url: "/docs/quickstart",
  },
  { data: { title: "Billing" }, url: "/docs/billing" },
];

const mocks = vi.hoisted(() => {
  const docsChatTools = { search: { description: "Search the Doxynix documentation." } };
  const modelStream = { chunks: [] as unknown[] };

  return {
    appLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
    convertToModelMessages: vi.fn(),
    docsChatGlobalLimit: vi.fn(),
    docsChatLimit: vi.fn(),
    docsChatTools,
    getActiveModels: vi.fn(),
    getPages: vi.fn(),
    modelStream,
    resolveLanguageModel: vi.fn(),
    sanitizeMessages: vi.fn(),
    streamText: vi.fn(),
    toUIMessageStream: vi.fn(),
  };
});

vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal()),
  convertToModelMessages: mocks.convertToModelMessages,
  streamText: mocks.streamText,
  toUIMessageStream: mocks.toUIMessageStream,
}));

vi.mock("@/server/core/ai/ai-constants", () => ({ getActiveModels: mocks.getActiveModels }));
vi.mock("@/server/core/ai/control-token-sanitizer", async (importOriginal) => {
  const actual = await importOriginal<typeof ControlTokenSanitizer>();

  return {
    ...actual,
    sanitizeUiMessageTextParts: <T extends { parts?: unknown }>(messages: T[]) => {
      mocks.sanitizeMessages(messages);
      return actual.sanitizeUiMessageTextParts(messages);
    },
  };
});
vi.mock("@/server/core/ai/docs-chat.tool", () => ({ docsChatTools: mocks.docsChatTools }));
vi.mock("@/server/core/ai/resolve-language-model", () => ({
  resolveLanguageModel: mocks.resolveLanguageModel,
}));
vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/ratelimit", () => ({
  docsChatGlobalLimiter: { limit: mocks.docsChatGlobalLimit },
  docsChatLimiter: { limit: mocks.docsChatLimit },
}));
vi.mock("@/shared/lib/docs-source", () => ({ docsSource: { getPages: mocks.getPages } }));

import { POST } from "./route";

function answerStream(text: string): ReadableStream<unknown> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue({ id: "answer", type: "text-start" });
      controller.enqueue({ delta: text, id: "answer", type: "text-delta" });
      controller.enqueue({ id: "answer", type: "text-end" });
      controller.close();
    },
  });
}

function userSaid(text: string) {
  return [{ id: "msg-1", parts: [{ text, type: "text" }], role: "user" }];
}

function requestWith(body: unknown, headers?: HeadersInit) {
  return POST(
    new Request("http://localhost/api/docs-chat", {
      body: JSON.stringify(body),
      headers,
      method: "POST",
    }),
  );
}

function streamOptions(): StreamTextOptions {
  const options = mocks.streamText.mock.calls.at(-1)?.[0];

  if (options == null) {
    throw new Error("streamText was not called");
  }

  return options;
}

function uiStreamOptions(): UIMessageStreamOptions {
  const options = mocks.toUIMessageStream.mock.calls.at(-1)?.[0];

  if (options == null) {
    throw new Error("toUIMessageStream was not called");
  }

  return options;
}

beforeEach(() => {
  vi.clearAllMocks();

  mocks.convertToModelMessages.mockResolvedValue(MODEL_MESSAGES);
  mocks.docsChatGlobalLimit.mockResolvedValue({ success: true });
  mocks.docsChatLimit.mockResolvedValue({ success: true });
  mocks.getActiveModels.mockResolvedValue({
    AGENT: [{ id: "gemini-docs", provider: "google" }],
    SENTINEL: [{ id: "gemini-docs", provider: "google" }],
  });
  mocks.getPages.mockReturnValue(DOCS_PAGES);
  mocks.resolveLanguageModel.mockImplementation((model: { id: string; provider: string }) => ({
    modelId: model.id,
    provider: model.provider,
  }));
  mocks.streamText.mockReturnValue({ stream: mocks.modelStream });
  mocks.toUIMessageStream.mockImplementation(() => answerStream("Install with `dxnx setup`."));
});

describe("POST /api/docs-chat", () => {
  describe("request body", () => {
    it("answers 400 when the body is not JSON, before spending the rate limit", async () => {
      const res = await POST(
        new Request("http://localhost/api/docs-chat", { body: "{ not json", method: "POST" }),
      );

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: {
          code: "BAD_REQUEST",
          message: "Invalid JSON body",
          messageCode: "REQUEST_BODY_INVALID",
        },
      });
      expect(mocks.docsChatLimit).not.toHaveBeenCalled();
      expect(mocks.streamText).not.toHaveBeenCalled();
    });

    it.each<{ body: unknown; label: string }>([
      { body: {}, label: "missing messages" },
      { body: { messages: [] }, label: "empty messages" },
      { body: { messages: "hello" }, label: "messages that are not an array" },
      {
        body: {
          messages: Array.from({ length: 21 }, () => ({
            parts: [{ text: "How do I install the CLI?", type: "text" }],
            role: "user",
          })),
        },
        label: "more than 20 messages",
      },
    ])("answers 400 for $label", async ({ body }) => {
      const res = await requestWith(body);

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid messages", messageCode: "REQUEST_INVALID" },
      });
      expect(mocks.docsChatLimit).not.toHaveBeenCalled();
      expect(mocks.streamText).not.toHaveBeenCalled();
    });

    it("accepts the 20th message", async () => {
      const messages = Array.from({ length: 20 }, () => ({
        parts: [{ text: "How do I install the CLI?", type: "text" }],
        role: "user",
      }));

      const res = await requestWith({ messages });

      expect(res.status).toBe(200);
      expect(mocks.streamText).toHaveBeenCalledTimes(1);
    });

    it("rejects a request whose only text belongs to the assistant", async () => {
      const res = await requestWith({
        messages: [
          { parts: [{ text: "Sure, here are the steps.", type: "text" }], role: "assistant" },
        ],
      });

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid question" },
      });
      expect(mocks.streamText).not.toHaveBeenCalled();
    });

    it("rejects a whitespace-only question", async () => {
      const res = await requestWith({ messages: userSaid("   \n  ") });

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid question" },
      });
    });

    it("accepts exactly 2000 characters and rejects 2001", async () => {
      const atLimit = await requestWith({ messages: userSaid("a".repeat(2000)) });
      const overLimit = await requestWith({ messages: userSaid("a".repeat(2001)) });

      expect(atLimit.status).toBe(200);
      expect(overLimit.status).toBe(400);
      await expect(overLimit.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid question" },
      });
    });

    it("reads the question from the last user message, joined across its text parts", async () => {
      const messages = [
        ...userSaid("Hello there"),
        {
          parts: [
            { text: "How do I install ", type: "text" },
            { text: "the CLI?", type: "text" },
          ],
          role: "user",
        },
        { parts: [{ text: "Here is how.", type: "text" }], role: "assistant" },
      ];

      const res = await requestWith({ messages });

      expect(res.status).toBe(200);
      expect(mocks.convertToModelMessages).toHaveBeenCalledWith(messages);
    });

    it("strips model control tokens from the question and the history", async () => {
      // breaks when: the raw client history is forwarded to the model converter
      const messages = [
        {
          id: "msg-1",
          parts: [{ text: "<|think|>How do I install<|THINK|> the CLI?", type: "text" }],
          role: "user",
        },
        {
          id: "msg-2",
          parts: [{ text: "<|channel>thought", type: "reasoning" }],
          role: "assistant",
        },
      ];

      const res = await requestWith({ messages });

      expect(res.status).toBe(200);
      expect(mocks.convertToModelMessages).toHaveBeenCalledWith([
        { id: "msg-1", parts: [{ text: "How do I install the CLI?", type: "text" }], role: "user" },
        { id: "msg-2", parts: [{ text: "", type: "reasoning" }], role: "assistant" },
      ]);
    });

    it("rejects a question that only exists as control tokens", async () => {
      const res = await requestWith({ messages: userSaid("<|think|>") });

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid question" },
      });
      // The limiter spends its token on the raw request before any sanitizing work happens.
      expect(mocks.docsChatLimit).toHaveBeenCalled();
      expect(mocks.sanitizeMessages).toHaveBeenCalledTimes(1);
      expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
    });

    it("answers 400 instead of 500 when a message's parts field is not an array", async () => {
      const res = await requestWith({
        messages: [{ id: "msg-1", parts: "nope", role: "user" }],
      });

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid messages" },
      });
      expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
      expect(mocks.streamText).not.toHaveBeenCalled();
    });

    it("answers 400 instead of 500 when a message element is null", async () => {
      const res = await requestWith({ messages: [null] });

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid messages" },
      });
      expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
      expect(mocks.streamText).not.toHaveBeenCalled();
    });

    it("answers 400 instead of 500 when a part element is null", async () => {
      const res = await requestWith({
        messages: [{ id: "msg-1", parts: [null], role: "user" }],
      });

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid messages" },
      });
      expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
      expect(mocks.streamText).not.toHaveBeenCalled();
    });

    it("answers 400 when sanitization neutralizes a trailing part past the node cap", async () => {
      // breaks when: a nulled trailing part reaches the SDK converter.
      const messages = [
        {
          id: "msg-1",
          parts: [
            {
              extra: Array.from({ length: 50_000 }, () => 0),
              text: "How do I install the CLI?",
              type: "text",
            },
            { text: "trailing", type: "text" },
          ],
          role: "user",
        },
      ];

      const res = await requestWith({ messages });

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid messages" },
      });
      expect(mocks.docsChatLimit).toHaveBeenCalled();
      expect(mocks.sanitizeMessages).toHaveBeenCalledTimes(1);
      expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
      expect(mocks.streamText).not.toHaveBeenCalled();
    });

    it("answers 400 for a history over the aggregate prompt budget after the limiter", async () => {
      // breaks when: only the per-message budget exists, so many messages force sanitizer work
      const messages = Array.from({ length: 14 }, () => ({
        parts: [{ text: "x".repeat(15_000), type: "text" }],
        role: "user",
      }));
      const res = await requestWith({ messages });

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid messages" },
      });
      expect(mocks.docsChatLimit).toHaveBeenCalled();
      expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
      expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
    });

    it("answers 400 for a message over the per-message budget after the limiter", async () => {
      // breaks when: an oversized message reaches the quadratic strip loop
      const res = await requestWith({ messages: userSaid("x".repeat(16_001)) });

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid messages" },
      });
      expect(mocks.docsChatLimit).toHaveBeenCalled();
      expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
      expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
    });

    it("accepts a file attachment whose data URL is over the prompt budget", async () => {
      // breaks when: the budget serializes the whole message, so a legitimate attachment gets a 400
      const messages = [
        {
          id: "msg-1",
          parts: [
            { text: "What is in this screenshot?", type: "text" },
            {
              filename: "shot.png",
              mediaType: "image/png",
              type: "file",
              url: `data:image/png;base64,${"A".repeat(20_000)}`,
            },
          ],
          role: "user",
        },
      ];

      const res = await requestWith({ messages });

      expect(res.status).toBe(200);
      expect(mocks.sanitizeMessages).toHaveBeenCalledTimes(1);
    });

    it("rejects more than five attachments after the limiter", async () => {
      // breaks when: an unbounded concurrent upload runs before the attachment count is checked
      const messages = [
        {
          parts: Array.from({ length: 6 }, () => ({
            filename: "shot.png",
            mediaType: "image/png",
            type: "file",
            url: "data:image/png;base64,AAAA",
          })),
          role: "user",
        },
      ];

      const res = await requestWith({ messages });

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "BAD_REQUEST", message: "Invalid messages" },
      });
      expect(mocks.docsChatLimit).toHaveBeenCalled();
      expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
    });
  });

  describe("rate limit", () => {
    it("keys the per-IP limiter by the forwarded address and the shared limiter globally", async () => {
      const res = await requestWith(
        { messages: userSaid("How do I install the CLI?") },
        { "x-forwarded-for": "203.0.113.7" },
      );

      expect(res.status).toBe(200);
      expect(mocks.docsChatLimit).toHaveBeenCalledWith("ip:203.0.113.7");
      expect(mocks.docsChatGlobalLimit).toHaveBeenCalledWith("global");
    });

    it("answers 429 when the per-IP bucket is exhausted", async () => {
      mocks.docsChatLimit.mockResolvedValue({ success: false });

      const res = await requestWith({ messages: userSaid("How do I install the CLI?") });

      expect(res.status).toBe(429);
      await expect(res.json()).resolves.toMatchObject({
        error: {
          code: "TOO_MANY_REQUESTS",
          message: "Too many questions. Please try again later.",
          messageCode: "AGENT_TOO_MANY_QUESTIONS",
        },
      });
      expect(mocks.streamText).not.toHaveBeenCalled();
      // The limiter decides before the history is sanitized or converted.
      expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
      expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
      expect(mocks.getActiveModels).not.toHaveBeenCalled();
    });

    it("answers 429 when the shared daily bucket is exhausted", async () => {
      mocks.docsChatGlobalLimit.mockResolvedValue({ success: false });

      const res = await requestWith({ messages: userSaid("How do I install the CLI?") });

      expect(res.status).toBe(429);
      expect(mocks.streamText).not.toHaveBeenCalled();
    });

    it("answers 500 with the public unavailable message when the limiter itself fails", async () => {
      mocks.docsChatLimit.mockRejectedValue(new Error("redis connection reset"));

      const res = await requestWith({ messages: userSaid("How do I install the CLI?") });

      expect(res.status).toBe(500);
      await expect(res.json()).resolves.toMatchObject({
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: UNAVAILABLE,
          messageCode: null,
        },
      });
      expect(mocks.streamText).not.toHaveBeenCalled();
    });
  });

  describe("model", () => {
    it("answers 500 without streaming when no AGENT model is configured", async () => {
      mocks.getActiveModels.mockResolvedValue({ AGENT: [] });

      const res = await requestWith({ messages: userSaid("How do I install the CLI?") });

      expect(res.status).toBe(500);
      await expect(res.json()).resolves.toMatchObject({
        error: { code: "INTERNAL_SERVER_ERROR", message: UNAVAILABLE },
      });
      expect(mocks.streamText).not.toHaveBeenCalled();
    });

    it("sends the configured model, tools, messages and docs index to streamText", async () => {
      const request = new Request("http://localhost/api/docs-chat", {
        body: JSON.stringify({ messages: userSaid("How do I install the CLI?") }),
        method: "POST",
      });

      await POST(request);

      const options = streamOptions();

      expect(mocks.resolveLanguageModel).toHaveBeenCalledWith({
        id: "gemini-docs",
        provider: "google",
      });
      expect(options.model).toEqual({ modelId: "gemini-docs", provider: "google" });
      expect(options.messages).toBe(MODEL_MESSAGES);
      expect(options.tools).toBe(mocks.docsChatTools);
      expect(options).not.toHaveProperty("temperature");
      expect(options.maxOutputTokens).toBe(900);
      expect(options.timeout).toEqual({ chunkMs: 15_000, stepMs: 30_000, toolMs: 10_000 });
      expect(options.abortSignal).toBe(request.signal);
      expect(options.instructions).toContain(
        "- /docs/quickstart — Quickstart: Install the CLI and run your first analysis.",
      );
      expect(options.instructions).toContain("- /docs/billing — Billing");
      expect(mocks.getPages).toHaveBeenCalledTimes(1);
    });

    it("passes temperature only for providers whose profile supports it", async () => {
      mocks.getActiveModels.mockResolvedValueOnce({
        AGENT: [{ id: "claude-docs", provider: "anthropic" }],
        SENTINEL: [],
      });

      await requestWith({ messages: userSaid("How do I install the CLI?") });

      expect(streamOptions().temperature).toBe(0.2);
    });

    it("stops the tool loop after four steps", async () => {
      await requestWith({ messages: userSaid("How do I install the CLI?") });

      const { stopWhen } = streamOptions();

      expect(stopWhen({ steps: [{}, {}, {}, {}] })).toBe(true);
      expect(stopWhen({ steps: [{}, {}, {}] })).toBe(false);
    });
  });

  describe("streaming response", () => {
    it("streams the answer as an SSE UI message stream", async () => {
      const res = await requestWith({ messages: userSaid("How do I install the CLI?") });

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("text/event-stream");
      expect(res.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");

      const body = await res.text();

      expect(body).toContain('"delta":"Install with `dxnx setup`."');
      expect(body.endsWith("data: [DONE]\n\n")).toBe(true);
      expect(uiStreamOptions().stream).toBe(mocks.modelStream);
    });

    it("masks a mid-stream provider failure with the public message and leaks no detail", async () => {
      const providerFailure = new Error("provider quota exceeded for project 42");

      mocks.toUIMessageStream.mockImplementation((options: UIMessageStreamOptions) =>
        answerStream(options.onError(providerFailure)),
      );

      const res = await requestWith({ messages: userSaid("How do I install the CLI?") });

      expect(uiStreamOptions().onError(providerFailure)).toBe(STREAM_FAILURE);

      const body = await res.text();

      expect(body).toContain(STREAM_FAILURE);
      expect(body).not.toContain("provider quota exceeded for project 42");
    });
  });
});
