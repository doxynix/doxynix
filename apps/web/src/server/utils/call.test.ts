import { beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";

const mocks = vi.hoisted(() => ({
  appendMetadata: vi.fn(),
  appLogger: {
    debug: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
  generateText: vi.fn(),
  isStepCount: vi.fn((count: number) => ({ count, kind: "stepCount" })),
  outputObject: vi.fn((input: { schema: unknown }) => ({ kind: "object", schema: input.schema })),
  prisma: {
    analysis: { findUnique: vi.fn() },
    repo: { findUnique: vi.fn() },
  },
  releaseUsage: vi.fn(),
  reserveUsage: vi.fn(),
  resolveLanguageModel: vi.fn((model: { id: string; provider: string }) => ({
    modelId: model.id,
    provider: model.provider,
  })),
  settleUsage: vi.fn(),
  streamText: vi.fn(),
  upsertBillingIssue: vi.fn(),
}));

vi.mock("langsmith/experimental/vercel", () => ({ wrapAISDK: (sdk: unknown) => sdk }));
vi.mock("ai", () => ({
  generateText: mocks.generateText,
  isStepCount: mocks.isStepCount,
  Output: { object: mocks.outputObject },
  streamText: mocks.streamText,
}));
vi.mock("@trigger.dev/sdk", () => ({
  metadata: { append: mocks.appendMetadata, current: vi.fn(), set: vi.fn() },
}));
vi.mock("@/server/core/ai/resolve-language-model", () => ({
  resolveLanguageModel: mocks.resolveLanguageModel,
}));
vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/billing/issue", () => ({ upsertBillingIssue: mocks.upsertBillingIssue }));
vi.mock("@/server/core/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/server/core/usage/usage", () => ({
  releaseUsage: mocks.releaseUsage,
  reserveUsage: mocks.reserveUsage,
  settleUsage: mocks.settleUsage,
}));

import type { ModelRef } from "@/server/core/ai/model-profile";
import { UnknownModelPriceError } from "@/server/core/usage/price";

import { callWithFallback } from "./call";

const PRIMARY: ModelRef = { id: "gemini-3.5-flash", provider: "google" };
const FALLBACK: ModelRef = { id: "gemini-3.5-flash-lite", provider: "google" };
const THIRD: ModelRef = { id: "gemini-3.6-flash", provider: "google" };
const OPENAI: ModelRef = { id: "gpt-5", provider: "openai" };

const USAGE = {
  inputTokenDetails: { cacheReadTokens: 20, cacheWriteTokens: 5, noCacheTokens: 80 },
  inputTokens: 100,
  outputTokens: 50,
};

const SCHEMA = z.object({ answer: z.string() });

type CallProps<T> = Omit<Parameters<typeof callWithFallback>[0], "outputSchema"> & {
  outputSchema: null | z.ZodType<T>;
};

function args<T = unknown>(overrides: Partial<CallProps<T>> = {}): CallProps<T> {
  return {
    models: [PRIMARY],
    outputSchema: null,
    prompt: "hello",
    stream: false,
    system: "sys",
    ...overrides,
  };
}

type StreamPart =
  | { error?: unknown; type: "error" }
  | { finishReason?: string; totalUsage?: unknown; type: "finish" }
  | { text: string; type: "reasoning-delta" }
  | { text: string; type: "text-delta" }
  | { toolName: string; type: "tool-call" };

function streamOf(parts: StreamPart[]) {
  return {
    stream: {
      async *[Symbol.asyncIterator]() {
        for (const part of parts) {
          yield part;
        }
      },
    },
  };
}

type GenerateArgs = {
  frequencyPenalty?: number;
  instructions?: string;
  maxOutputTokens?: number;
  model: { modelId: string };
  output?: unknown;
  presencePenalty?: number;
  prompt?: string;
  providerOptions?: unknown;
  stopSequences?: string[];
  stopWhen?: unknown;
  telemetry?: { functionId?: string };
  temperature?: number;
  timeout?: { stepMs?: number };
  tools?: unknown;
  topK?: number;
  topP?: number;
};

function generateCalls(): GenerateArgs[] {
  return mocks.generateText.mock.calls.map(([value]) => value as GenerateArgs);
}

function lastGenerate(): GenerateArgs {
  const call = generateCalls().at(-1);

  if (call == null) {
    throw new Error("generateText was not called");
  }

  return call;
}

function attemptedModels(): string[] {
  return generateCalls().map((call) => call.model.modelId);
}

function metadataAppends(key: string): unknown[] {
  return mocks.appendMetadata.mock.calls
    .filter(([metadataKey]) => metadataKey === key)
    .map(([, value]) => value);
}

const tools = { lookup: { description: "looks things up" } } as unknown as NonNullable<
  CallProps<unknown>["tools"]
>;

const authError = Object.assign(new Error("Unauthorized"), {
  name: "AI_APICallError",
  statusCode: 401,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.generateText.mockReset();
  mocks.streamText.mockReset();
  mocks.prisma.analysis.findUnique.mockReset().mockResolvedValue(null);
  mocks.prisma.repo.findUnique.mockReset().mockResolvedValue(null);
  mocks.reserveUsage.mockReset().mockResolvedValue(undefined);
  mocks.releaseUsage.mockReset().mockResolvedValue(undefined);
  mocks.settleUsage.mockReset().mockResolvedValue(undefined);
  mocks.upsertBillingIssue.mockReset().mockResolvedValue(undefined);
  mocks.appendMetadata.mockReset();
  mocks.resolveLanguageModel
    .mockReset()
    .mockImplementation((model: { id: string; provider: string }) => ({
      modelId: model.id,
      provider: model.provider,
    }));
  mocks.isStepCount
    .mockReset()
    .mockImplementation((count: number) => ({ count, kind: "stepCount" }));
  mocks.outputObject
    .mockReset()
    .mockImplementation((input: { schema: unknown }) => ({ kind: "object", schema: input.schema }));
});

describe("model fallback order", () => {
  it("rejects before calling any provider when the model list is empty", async () => {
    // breaks when: the `models.length === 0` guard is removed or returns instead of throwing.
    await expect(callWithFallback<string>(args({ models: [] }))).rejects.toThrow(
      "No models configured for fallback.",
    );

    expect(mocks.generateText).not.toHaveBeenCalled();
    expect(mocks.streamText).not.toHaveBeenCalled();
    expect(mocks.prisma.analysis.findUnique).not.toHaveBeenCalled();
    expect(mocks.reserveUsage).not.toHaveBeenCalled();
  });

  it("tries the primary and then each fallback in the declared order", async () => {
    // breaks when: the loop uses models reversed, or returns after the first failure.
    mocks.generateText
      .mockRejectedValueOnce(new Error("primary down"))
      .mockRejectedValueOnce(new Error("fallback down"))
      .mockResolvedValueOnce({ text: "third time", usage: null });

    const text = await callWithFallback<string>(args({ models: [PRIMARY, FALLBACK, THIRD] }));

    expect(text).toBe("third time");
    expect(attemptedModels()).toEqual([PRIMARY.id, FALLBACK.id, THIRD.id]);
  });

  it("attempts a duplicated model once per list entry instead of deduplicating", async () => {
    // breaks when: models are deduplicated before the loop.
    mocks.generateText
      .mockRejectedValueOnce(new Error("first pass"))
      .mockResolvedValueOnce({ text: "second pass", usage: null });

    const text = await callWithFallback<string>(args({ models: [PRIMARY, PRIMARY] }));

    expect(text).toBe("second pass");
    expect(attemptedModels()).toEqual([PRIMARY.id, PRIMARY.id]);
  });

  it("retries immediately, without scheduling a backoff delay", async () => {
    // breaks when: a timer/sleep is inserted between attempts.
    vi.useFakeTimers();
    try {
      mocks.generateText
        .mockRejectedValueOnce(new Error("flaky"))
        .mockResolvedValueOnce({ text: "ok", usage: null });

      await expect(callWithFallback<string>(args({ models: [PRIMARY, FALLBACK] }))).resolves.toBe(
        "ok",
      );

      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("treats a caller abort like any other failure and moves to the next model", async () => {
    // breaks when: AbortError is rethrown instead of entering the fallback loop.
    const abort = Object.assign(new Error("This operation was aborted"), { name: "AbortError" });
    mocks.generateText
      .mockRejectedValueOnce(abort)
      .mockResolvedValueOnce({ text: "after abort", usage: null });

    const text = await callWithFallback<string>(args({ models: [PRIMARY, FALLBACK] }));

    expect(text).toBe("after abort");
    expect(attemptedModels()).toEqual([PRIMARY.id, FALLBACK.id]);
  });

  it("retries a terminal auth failure on every attempt and model", async () => {
    // breaks when: errors are classified and a 401 stops the fallback loop.
    mocks.generateText.mockRejectedValue(authError);

    await expect(
      callWithFallback<string>(args({ models: [PRIMARY, FALLBACK], tools })),
    ).rejects.toBe(authError);

    expect(generateCalls().map((call) => [call.model.modelId, call.tools != null])).toEqual([
      [PRIMARY.id, true],
      [PRIMARY.id, false],
      [FALLBACK.id, true],
      [FALLBACK.id, false],
    ]);
  });
});

describe("error aggregation", () => {
  it("surfaces the last model's error instance untouched", async () => {
    // breaks when: the final throw wraps the error or returns an AggregateError.
    const first = new Error("primary failed");
    const last = new Error("fallback failed");
    mocks.generateText.mockRejectedValueOnce(first).mockRejectedValueOnce(last);

    await expect(callWithFallback<string>(args({ models: [PRIMARY, FALLBACK] }))).rejects.toBe(
      last,
    );

    expect(mocks.generateText).toHaveBeenCalledTimes(2);
  });

  it("wraps a non-Error rejection in an Error whose message survives", async () => {
    // breaks when: the `instanceof Error` branch is dropped in favour of always rethrowing.
    mocks.generateText.mockRejectedValueOnce("provider exploded");

    await expect(callWithFallback<string>(args())).rejects.toEqual(
      expect.objectContaining({ message: "provider exploded" }),
    );
  });
});

describe("attempt shape and parameters", () => {
  it("retries the same model without tools before falling back", async () => {
    // breaks when: the two structured attempts are collapsed or reordered.
    mocks.generateText
      .mockRejectedValueOnce(new Error("did not match schema"))
      .mockResolvedValueOnce({ output: { answer: "ok" }, usage: null });

    const result = await callWithFallback<{ answer: string }>(
      args({ models: [PRIMARY], outputSchema: SCHEMA, tools }),
    );

    expect(result).toEqual({ answer: "ok" });

    const [withTools, withoutTools] = generateCalls();
    expect(withTools?.model.modelId).toBe(PRIMARY.id);
    expect(withTools?.tools).toBe(tools);
    expect(withTools?.stopWhen).toEqual({ count: 10, kind: "stepCount" });
    expect(withoutTools?.model.modelId).toBe(PRIMARY.id);
    expect(withoutTools?.tools).toBeUndefined();
    expect(withoutTools?.stopWhen).toBeUndefined();
  });

  it("keeps a single attempt per model when no tools are configured", async () => {
    // breaks when: the attempts list always contains the tools variant.
    mocks.generateText
      .mockRejectedValueOnce(new Error("nope"))
      .mockResolvedValueOnce({ text: "done", usage: null });

    await callWithFallback<string>(args({ models: [PRIMARY, FALLBACK] }));

    expect(generateCalls().map((call) => [call.model.modelId, call.tools])).toEqual([
      [PRIMARY.id, undefined],
      [FALLBACK.id, undefined],
    ]);
  });

  it("maps the task type to the model profile reasoning level", async () => {
    // breaks when: a task type stops mapping to its LLM_TEMPERATURE_STRATEGY reasoning level.
    mocks.generateText.mockResolvedValue({ text: "reasoned", usage: null });

    await callWithFallback<string>(args({ taskType: "reasoning" }));

    const call = lastGenerate();
    expect(call.providerOptions).toEqual({
      google: { thinkingConfig: { thinkingLevel: "high" } },
    });
    expect(call.maxOutputTokens).toBe(65_536);
  });

  it("does not pass sampling parameters when the profile disables them", async () => {
    // breaks when: caller sampling values bypass the profile guard for Google models.
    mocks.generateText.mockResolvedValue({ text: "google", usage: null });

    await callWithFallback<string>(
      args({
        models: [PRIMARY],
        temperature: 0.1,
        topK: 3,
        topP: 0.2,
      }),
    );

    const call = lastGenerate();
    expect(call.temperature).toBeUndefined();
    expect(call.topK).toBeUndefined();
    expect(call.topP).toBeUndefined();
  });

  it("preserves caller provider options when profile reasoning options are merged", async () => {
    // breaks when: the profile options replace, rather than merge with, caller provider options.
    const safetySettings = [{ category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" }];
    mocks.generateText.mockResolvedValue({ text: "merged", usage: null });

    await callWithFallback<string>(
      args({
        providerOptions: { google: { safetySettings } },
        taskType: "classification",
      }),
    );

    expect(lastGenerate().providerOptions).toEqual({
      google: {
        safetySettings,
        thinkingConfig: { thinkingLevel: "low" },
      },
    });
  });

  it("forwards explicit sampling options and passes the 5 minute step timeout", async () => {
    // breaks when: an option is dropped from the generateText payload or the timeout changes.
    mocks.generateText.mockResolvedValue({ text: "sampled", usage: null });

    await callWithFallback<string>(
      args({
        frequencyPenalty: 0.1,
        maxOutputTokens: 128,
        models: [OPENAI],
        presencePenalty: 0.2,
        prompt: "the prompt",
        stopSequences: ["END"],
        system: "the system",
        temperature: 0.1,
        topK: 3,
        topP: 0.2,
      }),
    );

    const call = lastGenerate();
    expect(call).toMatchObject({
      frequencyPenalty: 0.1,
      instructions: "the system",
      maxOutputTokens: 128,
      presencePenalty: 0.2,
      prompt: "the prompt",
      providerOptions: { openai: { reasoningEffort: "medium" } },
      stopSequences: ["END"],
      temperature: 0.1,
      timeout: { stepMs: 300_000 },
      topK: 3,
      topP: 0.2,
    });
    expect(mocks.resolveLanguageModel).toHaveBeenCalledWith(OPENAI);
  });

  it("logs prompt metadata on attempts and stream completion without changing telemetry", async () => {
    // breaks when: prompt identity stops being attached to the attempt or finish logs.
    const promptMetadata = { hash: "abc123", id: "analysis.sentinel.system", version: "1.0.0" };
    mocks.streamText.mockReturnValue(
      streamOf([{ finishReason: "stop", totalUsage: null, type: "finish" }]),
    );

    await callWithFallback<string>(args({ promptMetadata, stream: true }));

    expect(mocks.appLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        model: PRIMARY.id,
        msg: "Attempting model",
        promptHash: "abc123",
        promptId: "analysis.sentinel.system",
        promptVersion: "1.0.0",
        provider: PRIMARY.provider,
      }),
    );
    expect(mocks.appLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "Model stream finished (default).",
        promptHash: "abc123",
        promptId: "analysis.sentinel.system",
        promptVersion: "1.0.0",
      }),
    );
    expect(mocks.streamText.mock.calls.at(-1)?.[0]).toMatchObject({
      telemetry: { functionId: "stream-default" },
    });
  });

  it("keeps model, provider, task type and prompt identity ahead of caller metadata", async () => {
    // breaks when: caller attemptMetadata can shadow the model/provider/prompt identity in logs.
    const promptMetadata = {
      hash: "real-hash",
      id: "analysis.sentinel.system",
      version: "2.0.0",
    };
    mocks.streamText.mockReturnValue(
      streamOf([{ finishReason: "stop", totalUsage: null, type: "finish" }]),
    );

    await callWithFallback<string>(
      args({
        attemptMetadata: {
          model: "spoofed-model",
          promptHash: "spoofed-hash",
          provider: "spoofed-provider",
          taskType: "spoofed-task",
          workspaceId: "ws-1",
        },
        promptMetadata,
        stream: true,
      }),
    );

    const logs = mocks.appLogger.info.mock.calls.map(([entry]) => entry as Record<string, unknown>);
    const attemptLog = logs.find((entry) => entry.msg === "Attempting model");
    const finishLog = logs.find((entry) => entry.msg === "Model stream finished (default).");

    expect(attemptLog).toMatchObject({
      model: PRIMARY.id,
      promptHash: "real-hash",
      promptId: "analysis.sentinel.system",
      promptVersion: "2.0.0",
      provider: PRIMARY.provider,
      taskType: "default",
    });
    expect(finishLog).toMatchObject({
      promptHash: "real-hash",
      promptId: "analysis.sentinel.system",
      promptVersion: "2.0.0",
      taskType: "default",
    });
  });

  it("honours an explicit step count when tools are in play", async () => {
    // breaks when: stepCount is ignored in favour of a hardcoded limit.
    mocks.generateText.mockResolvedValue({ text: "stepped", usage: null });

    await callWithFallback<string>(args({ stepCount: 3, tools }));

    expect(mocks.isStepCount).toHaveBeenCalledWith(3);
    expect(lastGenerate().stopWhen).toEqual({ count: 3, kind: "stepCount" });
  });
});

describe("structured and plain text paths", () => {
  it("returns the structured output and never streams it", async () => {
    // breaks when: the outputSchema branch is skipped, or streaming wins over structured output.
    const output = { answer: "42" };
    mocks.generateText.mockResolvedValue({ output, text: "ignored", usage: null });

    const result = await callWithFallback<{ answer: string }>(args({ outputSchema: SCHEMA }));

    expect(result).toEqual(output);
    expect(mocks.outputObject).toHaveBeenCalledWith({ schema: SCHEMA });
    expect(lastGenerate().output).toEqual({ kind: "object", schema: SCHEMA });
    expect(lastGenerate().telemetry).toEqual({ functionId: "gen-default" });
    expect(mocks.streamText).not.toHaveBeenCalled();
  });

  it("returns plain text when streaming is disabled", async () => {
    // breaks when: `!stream` inverts, or the text branch starts streaming.
    mocks.generateText.mockResolvedValue({ text: "plain text", usage: null });

    await expect(callWithFallback<string>(args({ stream: false }))).resolves.toBe("plain text");

    expect(lastGenerate().output).toBeUndefined();
    expect(lastGenerate().telemetry).toEqual({ functionId: "gen-text-default" });
    expect(mocks.streamText).not.toHaveBeenCalled();
  });
});

describe("streaming", () => {
  function streamingArgs<T = unknown>(overrides: Partial<CallProps<T>> = {}): CallProps<T> {
    return args<T>({ stream: true, ...overrides });
  }

  it("concatenates text deltas and settles the finish usage", async () => {
    // breaks when: text deltas are not accumulated or usage comes from somewhere else.
    mocks.streamText.mockReturnValue(
      streamOf([
        { text: "Hel", type: "text-delta" },
        { text: "lo", type: "text-delta" },
        { finishReason: "stop", totalUsage: USAGE, type: "finish" },
      ]),
    );

    const text = await callWithFallback<string>(
      streamingArgs({ attemptMetadata: { workspaceId: "ws-1" } }),
    );

    expect(text).toBe("Hello");
    expect(mocks.streamText.mock.calls.at(-1)?.[0]).toMatchObject({
      telemetry: { functionId: "stream-default" },
    });
    expect(metadataAppends("ai_chunks")).toEqual(["Hello"]);
    expect(mocks.settleUsage).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        analysisId: null,
        model: PRIMARY.id,
        provider: "google",
        usage: { cachedInputTokens: 20, inputTokens: 85, outputTokens: 50 },
        workspaceId: "ws-1",
      }),
    );
  });

  it("buffers text until 128 characters and flushes the tail at finish", async () => {
    // breaks when: the flush threshold changes, or the trailing buffer is dropped.
    mocks.streamText.mockReturnValue(
      streamOf([
        { text: "a".repeat(128), type: "text-delta" },
        { text: "bbbbb", type: "text-delta" },
        { finishReason: "stop", totalUsage: null, type: "finish" },
      ]),
    );

    await callWithFallback<string>(streamingArgs());

    expect(metadataAppends("ai_chunks")).toEqual(["a".repeat(128), "bbbbb"]);
  });

  it("buffers short text and publishes it in one append", async () => {
    // breaks when: every delta is appended immediately.
    mocks.streamText.mockReturnValue(
      streamOf([
        { text: "short", type: "text-delta" },
        { finishReason: "stop", totalUsage: null, type: "finish" },
      ]),
    );

    await callWithFallback<string>(streamingArgs());

    expect(metadataAppends("ai_chunks")).toEqual(["short"]);
  });

  it("publishes reasoning and tool-call activity to task metadata", async () => {
    // breaks when: reasoning-delta or tool-call parts stop being forwarded.
    mocks.streamText.mockReturnValue(
      streamOf([
        { text: "thinking", type: "reasoning-delta" },
        { toolName: "lookup", type: "tool-call" },
        { finishReason: "stop", totalUsage: null, type: "finish" },
      ]),
    );

    await callWithFallback<string>(streamingArgs({ tools }));

    expect(metadataAppends("ai_thoughts")).toEqual(["thinking"]);
    expect(metadataAppends("task_logs")).toEqual(
      expect.arrayContaining([expect.stringContaining("Agent: Invoking tool [lookup]")]),
    );
    expect(mocks.appLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "AI Tool Call: lookup" }),
    );
  });

  it("falls back to the next model after an error part and discards the partial text", async () => {
    // breaks when: a stream error part is swallowed and partial text is returned.
    const streamFailure = new Error("stream broke");
    mocks.streamText
      .mockReturnValueOnce(
        streamOf([
          { text: "partial", type: "text-delta" },
          { error: streamFailure, type: "error" },
        ]),
      )
      .mockReturnValueOnce(
        streamOf([
          { text: "recovered", type: "text-delta" },
          { finishReason: "stop", totalUsage: null, type: "finish" },
        ]),
      );

    const text = await callWithFallback<string>(streamingArgs({ models: [PRIMARY, FALLBACK] }));

    expect(text).toBe("recovered");
    expect(
      mocks.streamText.mock.calls.map(([value]) => (value as GenerateArgs).model.modelId),
    ).toEqual([PRIMARY.id, FALLBACK.id]);
    expect(metadataAppends("task_logs")).toEqual(
      expect.arrayContaining([expect.stringContaining("AI Stream Error: Error: stream broke")]),
    );
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Stream event error" }),
    );
  });

  it("rethrows the stream error itself when no model succeeds", async () => {
    // breaks when: the final throw replaces the stream error with a wrapper.
    const streamFailure = new Error("only model broke");
    mocks.streamText.mockReturnValue(streamOf([{ error: streamFailure, type: "error" }]));

    await expect(callWithFallback<string>(streamingArgs())).rejects.toBe(streamFailure);
  });

  it("returns the collected text and settles zero usage when the stream never finishes", async () => {
    // breaks when: usage is invented from the text, or the missing finish part throws.
    mocks.streamText.mockReturnValue(streamOf([{ text: "truncated", type: "text-delta" }]));

    await expect(
      callWithFallback<string>(streamingArgs({ attemptMetadata: { workspaceId: "ws-1" } })),
    ).resolves.toBe("truncated");

    expect(mocks.settleUsage).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        usage: { cachedInputTokens: 0, inputTokens: 0, outputTokens: 0 },
      }),
    );
  });

  it("keeps generating when trigger metadata is unavailable", async () => {
    // breaks when: a metadata append failure propagates out of any stream branch.
    mocks.appendMetadata.mockImplementation(() => {
      throw new Error("metadata offline");
    });
    mocks.streamText
      .mockReturnValueOnce(
        streamOf([
          { text: "thinking", type: "reasoning-delta" },
          { toolName: "lookup", type: "tool-call" },
          { text: "partial", type: "text-delta" },
          { error: new Error("boom"), type: "error" },
        ]),
      )
      .mockReturnValueOnce(
        streamOf([
          { text: "recovered", type: "text-delta" },
          { finishReason: "stop", totalUsage: null, type: "finish" },
        ]),
      );

    await expect(
      callWithFallback<string>(streamingArgs({ models: [PRIMARY, FALLBACK] })),
    ).resolves.toBe("recovered");

    for (const msg of [
      "Metadata append failed for reasoning-delta",
      "Metadata append failed for tool-call log",
      "Metadata append failed for text-delta",
      "Metadata append failed for error log",
    ]) {
      expect(mocks.appLogger.debug).toHaveBeenCalledWith(expect.objectContaining({ msg }));
    }
  });

  it("synthesizes an error when an error part carries no error value", async () => {
    // breaks when: `part.error ?? new Error(...)` is unwrapped and undefined is thrown.
    mocks.streamText.mockReturnValue(streamOf([{ type: "error" }]));

    await expect(callWithFallback<string>(streamingArgs())).rejects.toThrow("Unknown stream error");
  });

  it("wraps a non-Error stream failure and falls back", async () => {
    // breaks when: `String(streamError)` is bypassed and a primitive is thrown.
    mocks.streamText
      .mockReturnValueOnce(streamOf([{ error: "gateway timeout", type: "error" }]))
      .mockReturnValueOnce(
        streamOf([
          { text: "recovered", type: "text-delta" },
          { finishReason: "stop", totalUsage: null, type: "finish" },
        ]),
      );

    await expect(
      callWithFallback<string>(streamingArgs({ models: [PRIMARY, FALLBACK] })),
    ).resolves.toBe("recovered");

    expect(mocks.appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ message: "gateway timeout" }),
        model: PRIMARY.id,
      }),
    );
  });
});

describe("usage metering", () => {
  it("does not meter a call with no workspace, analysis or repo context", async () => {
    // breaks when: a call without billing context starts reserving or settling.
    mocks.generateText.mockResolvedValue({ text: "plain text", usage: null });

    await callWithFallback<string>(args({ attemptMetadata: { workspaceId: "" } }));

    expect(mocks.prisma.analysis.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.repo.findUnique).not.toHaveBeenCalled();
    expect(mocks.reserveUsage).not.toHaveBeenCalled();
    expect(mocks.settleUsage).not.toHaveBeenCalled();
    expect(mocks.releaseUsage).not.toHaveBeenCalled();
  });

  it("reserves an estimate with a per-attempt key and settles the actual usage", async () => {
    // breaks when: the key changes between reserve and settle, or the estimate ignores the prompt.
    mocks.generateText.mockResolvedValue({ text: "metered", usage: USAGE });

    await callWithFallback<string>(
      args({ attemptMetadata: { analysisId: null, workspaceId: "ws-1" } }),
    );

    const key = "ws-1:none:gemini-3.5-flash:structured:1";
    expect(mocks.reserveUsage).toHaveBeenCalledWith(mocks.prisma, {
      analysisId: null,
      estimatedTokens: 8194,
      idempotencyKey: key,
      workspaceId: "ws-1",
    });
    expect(mocks.settleUsage).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        analysisId: null,
        idempotencyKey: key,
        model: PRIMARY.id,
        provider: "google",
        usage: { cachedInputTokens: 20, inputTokens: 85, outputTokens: 50 },
        workspaceId: "ws-1",
      }),
    );
    expect(mocks.releaseUsage).not.toHaveBeenCalled();
  });

  it("settles usage with the model ref's own provider", async () => {
    // breaks when: settlement hardcodes the google provider instead of the attempt's model.
    mocks.generateText.mockResolvedValue({ text: "metered", usage: USAGE });

    await callWithFallback<string>(
      args({ attemptMetadata: { workspaceId: "ws-1" }, models: [OPENAI] }),
    );

    expect(mocks.resolveLanguageModel).toHaveBeenCalledWith(OPENAI);
    expect(mocks.settleUsage).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        model: OPENAI.id,
        provider: OPENAI.provider,
      }),
    );
  });

  it("resolves the workspace from the analysis and keeps the analysis id on the event", async () => {
    // breaks when: the analysis lookup is skipped or its workspace is ignored.
    mocks.prisma.analysis.findUnique.mockResolvedValue({ repo: { workspaceId: "ws-2" } });
    mocks.generateText.mockResolvedValue({ text: "metered", usage: null });

    await callWithFallback<string>(args({ attemptMetadata: { analysisId: "analysis-1" } }));

    expect(mocks.prisma.analysis.findUnique).toHaveBeenCalledWith({
      select: { repo: { select: { workspaceId: true } } },
      where: { id: "analysis-1" },
    });
    expect(mocks.settleUsage).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        analysisId: "analysis-1",
        idempotencyKey: "ws-2:analysis-1:gemini-3.5-flash:structured:1",
        workspaceId: "ws-2",
      }),
    );
  });

  it("falls back to the repo id when the analysis has no row, and does not meter when the repo is missing too", async () => {
    // breaks when: the repo lookup is dropped from the resolution chain.
    mocks.prisma.analysis.findUnique.mockResolvedValue(null);
    mocks.prisma.repo.findUnique.mockResolvedValue({ workspaceId: "ws-3" });
    mocks.generateText.mockResolvedValue({ text: "metered", usage: null });

    await callWithFallback<string>(
      args({ attemptMetadata: { analysisId: "analysis-1", repoId: "repo-1" } }),
    );

    expect(mocks.prisma.repo.findUnique).toHaveBeenCalledWith({
      select: { workspaceId: true },
      where: { id: "repo-1" },
    });
    expect(mocks.settleUsage).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ analysisId: "analysis-1", workspaceId: "ws-3" }),
    );

    mocks.settleUsage.mockClear();
    mocks.prisma.repo.findUnique.mockResolvedValue(null);

    await callWithFallback<string>(args({ attemptMetadata: { repoId: "repo-missing" } }));

    expect(mocks.settleUsage).not.toHaveBeenCalled();
  });

  it("keeps the model call alive when usage meter resolution throws", async () => {
    // breaks when: a resolver failure aborts the generation.
    mocks.prisma.analysis.findUnique.mockRejectedValue(new Error("db down"));
    mocks.generateText.mockResolvedValue({ text: "still served", usage: null });

    await expect(
      callWithFallback<string>(args({ attemptMetadata: { analysisId: "analysis-1" } })),
    ).resolves.toBe("still served");

    expect(mocks.reserveUsage).not.toHaveBeenCalled();
    expect(mocks.settleUsage).not.toHaveBeenCalled();
    expect(mocks.appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Usage meter resolution failed" }),
    );
  });

  it("keeps the model call alive when the reservation fails", async () => {
    // breaks when: a reservation error is allowed to escape the attempt.
    mocks.reserveUsage.mockRejectedValue(new Error("quota store down"));
    mocks.generateText.mockResolvedValue({ text: "served", usage: null });

    await expect(
      callWithFallback<string>(args({ attemptMetadata: { workspaceId: "ws-1" } })),
    ).resolves.toBe("served");

    expect(mocks.appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Usage reservation failed" }),
    );
    expect(mocks.settleUsage).toHaveBeenCalledTimes(1);
  });

  it("releases only the failed attempt's reservation and settles the attempt that succeeded", async () => {
    // breaks when: a failed call settles, or a successful call releases.
    mocks.generateText
      .mockRejectedValueOnce(new Error("primary down"))
      .mockResolvedValueOnce({ text: "fallback wins", usage: null });

    await callWithFallback<string>(
      args({
        attemptMetadata: { workspaceId: "ws-1" },
        models: [PRIMARY, FALLBACK],
      }),
    );

    expect(mocks.releaseUsage).toHaveBeenCalledTimes(1);
    expect(mocks.releaseUsage).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ idempotencyKey: "ws-1:none:gemini-3.5-flash:structured:1" }),
    );
    expect(mocks.settleUsage).toHaveBeenCalledTimes(1);
    expect(mocks.settleUsage).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        idempotencyKey: "ws-1:none:gemini-3.5-flash-lite:structured:2",
        model: FALLBACK.id,
      }),
    );
  });

  it("records an unknown model price and still returns the model output", async () => {
    // breaks when: settlement errors are rethrown or the billing issue is not raised.
    const priceError = new UnknownModelPriceError(PRIMARY.id);
    mocks.settleUsage.mockRejectedValue(priceError);
    mocks.generateText.mockResolvedValue({ text: "served anyway", usage: USAGE });

    await expect(
      callWithFallback<string>(args({ attemptMetadata: { workspaceId: "ws-1" } })),
    ).resolves.toBe("served anyway");

    expect(mocks.upsertBillingIssue).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        dedupeKey: `unknown_model_price:${PRIMARY.id}`,
        details: { model: PRIMARY.id },
        kind: "UNKNOWN_MODEL_PRICE",
        severity: "CRITICAL",
        source: "usage_metering",
      }),
    );
    expect(mocks.releaseUsage).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ idempotencyKey: "ws-1:none:gemini-3.5-flash:structured:1" }),
    );
    expect(mocks.appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Usage settlement failed" }),
    );
  });

  it("releases the reservation on a generic settlement failure without raising a billing issue", async () => {
    // breaks when: every settlement failure is treated as an unknown price.
    mocks.settleUsage.mockRejectedValue(new Error("ledger unavailable"));
    mocks.generateText.mockResolvedValue({ text: "served", usage: null });

    await expect(
      callWithFallback<string>(args({ attemptMetadata: { workspaceId: "ws-1" } })),
    ).resolves.toBe("served");

    expect(mocks.upsertBillingIssue).not.toHaveBeenCalled();
    expect(mocks.releaseUsage).toHaveBeenCalledTimes(1);
    expect(mocks.appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Usage settlement failed" }),
    );
  });

  it("keeps the result when the billing issue write also fails", async () => {
    // breaks when: the secondary issue-write failure rejects the call.
    mocks.settleUsage.mockRejectedValue(new UnknownModelPriceError(PRIMARY.id));
    mocks.upsertBillingIssue.mockRejectedValue(new Error("billing db down"));
    mocks.generateText.mockResolvedValue({ text: "served", usage: null });

    await expect(
      callWithFallback<string>(args({ attemptMetadata: { workspaceId: "ws-1" } })),
    ).resolves.toBe("served");

    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Unknown model price issue write failed" }),
    );
  });

  it("surfaces the model error when releasing the reservation also fails", async () => {
    // breaks when: release errors replace the original provider failure.
    const failure = new Error("model failed");
    mocks.generateText.mockRejectedValue(failure);
    mocks.releaseUsage.mockRejectedValue(new Error("release store down"));

    await expect(
      callWithFallback<string>(args({ attemptMetadata: { workspaceId: "ws-1" } })),
    ).rejects.toBe(failure);

    expect(mocks.appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "Usage release failed" }),
    );
  });
});
