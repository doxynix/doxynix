import { ApiKeyScope } from "@doxynix/shared";
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as ControlTokenSanitizer from "@/server/core/ai/control-token-sanitizer";
import { MAX_TOOL_CALLS, ToolBudget } from "@/server/modules/agent/tool-budget";
import { buildRequestStore, requestContext } from "@/server/utils/request-context";

type PrepareStep = () => { activeTools?: unknown[] };

type StreamTextOptions = {
  abortSignal: AbortSignal;
  instructions: string;
  messages: unknown;
  model: unknown;
  onAbort: () => void;
  onEnd: (event: { usage: unknown }) => Promise<void>;
  onError: () => void;
  prepareStep: PrepareStep;
  stopWhen: unknown;
  timeout: unknown;
  toolApproval: unknown;
  tools: unknown;
};

type StreamCallbacks = {
  messages: unknown[];
  responseMessage: { parts: unknown[] };
};

type UIMessageStreamOptions = {
  onEnd: (args: StreamCallbacks) => Promise<void>;
};

const mocks = vi.hoisted(() => ({
  appLogger: { error: vi.fn(), flush: vi.fn(), info: vi.fn(), warn: vi.fn() },
  chatMessageCreate: vi.fn(),
  chatSessionCreate: vi.fn(),
  chatSessionFindUnique: vi.fn(),
  chatSessionUpdate: vi.fn(),
  convertToModelMessages: vi.fn(),
  generateText: vi.fn(),
  getActiveModels: vi.fn(),
  getAgentTools: vi.fn(),
  getWorkspaceEntitlement: vi.fn(),
  isStepCount: vi.fn(),
  processMessageParts: vi.fn(),
  publish: vi.fn(),
  releaseUsage: vi.fn(),
  repoFindFirst: vi.fn(),
  repoFindUnique: vi.fn(),
  reserveUsage: vi.fn(),
  resolveLanguageModel: vi.fn(),
  resolveRequestUserId: vi.fn(),
  resolveWorkspace: vi.fn(),
  sanitizeMessages: vi.fn(),
  settleUsage: vi.fn(),
  streamText: vi.fn((_options: StreamTextOptions) => ({ stream: {} })),
  toUIMessageStream: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-workspace-id": "ws-1" }),
}));

vi.mock("@/server/core/db", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();

  const tx = {
    $queryRawTyped: vi.fn().mockResolvedValue([]),
    chatMessage: { create: mocks.chatMessageCreate },
    chatSession: { create: mocks.chatSessionCreate, findUnique: mocks.chatSessionFindUnique },
  };

  return {
    ...actual,
    prisma: {
      $transaction: (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
      chatMessage: { create: mocks.chatMessageCreate },
      chatSession: { findUnique: mocks.chatSessionFindUnique, update: mocks.chatSessionUpdate },
      repo: { findFirst: mocks.repoFindFirst, findUnique: mocks.repoFindUnique },
    },
  };
});

vi.mock("ai", () => ({
  convertToModelMessages: mocks.convertToModelMessages,
  createUIMessageStreamResponse: () => new Response("stream"),
  generateText: mocks.generateText,
  isStepCount: mocks.isStepCount,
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
vi.mock("@/server/core/ai/resolve-language-model", () => ({
  resolveLanguageModel: mocks.resolveLanguageModel,
}));
vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/auth/resolve-session", () => ({
  resolveRequestUserId: mocks.resolveRequestUserId,
}));
vi.mock("@/server/core/entitlements", () => ({
  getWorkspaceEntitlement: mocks.getWorkspaceEntitlement,
}));
vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: () => ({ publish: mocks.publish }) },
}));
vi.mock("@/server/core/usage/usage", () => ({
  releaseUsage: mocks.releaseUsage,
  reserveUsage: mocks.reserveUsage,
  settleUsage: mocks.settleUsage,
}));
vi.mock("@/server/core/workspaces/resolve-workspace", () => ({
  resolveWorkspace: mocks.resolveWorkspace,
}));
vi.mock("@/server/modules/agent/agent-storage", () => ({
  processMessageParts: mocks.processMessageParts,
}));
vi.mock("@/server/modules/agent/agent.tools", () => ({
  getAgentTools: mocks.getAgentTools,
}));
vi.mock("@/server/modules/agent/tool-metadata", () => ({
  APPROVAL_TOOLS: ["applyFix", "openPullRequest"],
}));

import { POST } from "./route";

const SESSION_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a6e";
const USER_ID = "user-1";

const messages = [
  { id: "msg-1", parts: [{ text: "Why is the login button broken?", type: "text" }], role: "user" },
];

let onEnd: ((args: StreamCallbacks) => Promise<void>) | undefined;

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/agent/chat", {
    body: JSON.stringify(body),
    method: "POST",
  });
}

async function runChat(body: unknown = { messages, sessionId: SESSION_ID }) {
  const request = makeRequest(body);
  const response = await POST(request);

  return { request, response };
}

function streamOptions(): StreamTextOptions {
  const options = mocks.streamText.mock.calls.at(-1)?.[0];

  if (options == null) {
    throw new Error("streamText was not called");
  }

  return options;
}

function budgetPassedToTools(): ToolBudget {
  const options = mocks.getAgentTools.mock.calls.at(-1)?.[1] as { budget?: ToolBudget } | undefined;

  if (options?.budget == null) {
    throw new Error("getAgentTools was not called with a budget");
  }

  return options.budget;
}

async function errorBody(response: Response) {
  return (await response.json()) as {
    error: {
      code: string;
      message: string;
      messageCode: null | string;
      params: null | Record<string, unknown>;
      requestId: string;
    };
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  onEnd = undefined;

  mocks.getActiveModels.mockResolvedValue({
    AGENT: [{ id: "gemini-3-pro", provider: "google" }],
    SENTINEL: [{ id: "gemini-flash", provider: "google" }],
  });
  mocks.getWorkspaceEntitlement.mockResolvedValue({ aiTokensPerMonth: null, hasAccess: true });
  mocks.processMessageParts.mockImplementation(async (parts: unknown) => parts);
  mocks.resolveRequestUserId.mockResolvedValue(USER_ID);
  mocks.resolveWorkspace.mockResolvedValue({ id: "ws-1", reset: false, role: "OWNER" });
  mocks.convertToModelMessages.mockImplementation(async (input: unknown) => ({ converted: input }));
  mocks.getAgentTools.mockReturnValue({ marker: "agent-tools" });
  mocks.resolveLanguageModel.mockImplementation(
    (model: { id: string; provider: string }) => `${model.provider}:${model.id}`,
  );
  mocks.isStepCount.mockImplementation((count: number) => ({ stopAfter: count }));
  mocks.repoFindFirst.mockResolvedValue(null);
  mocks.repoFindUnique.mockResolvedValue(null);
  mocks.releaseUsage.mockResolvedValue(undefined);
  mocks.settleUsage.mockResolvedValue(undefined);
  mocks.reserveUsage.mockResolvedValue({ idempotencyKey: "key", reservedTokens: 2000 });
  mocks.chatMessageCreate.mockResolvedValue(undefined);
  mocks.chatSessionCreate.mockResolvedValue(undefined);
  mocks.chatSessionUpdate.mockResolvedValue(undefined);
  mocks.generateText.mockResolvedValue({ text: "A title" });
  mocks.publish.mockResolvedValue(undefined);
  mocks.streamText.mockReturnValue({ stream: {} });
  mocks.toUIMessageStream.mockImplementation((args: UIMessageStreamOptions) => {
    onEnd = args.onEnd;
    return {};
  });
});

describe("POST /api/agent/chat auth and quota gates", () => {
  it("rejects an unauthenticated request at 401 without touching the model or the quota", async () => {
    mocks.resolveRequestUserId.mockResolvedValue(null);

    const { response } = await runChat();
    const body = await errorBody(response);

    expect(response.status).toBe(401);
    expect(body).toEqual({
      error: {
        code: "UNAUTHORIZED",
        message: "Sign in to use the agent",
        messageCode: "AGENT_SIGN_IN_REQUIRED",
        params: null,
        requestId: expect.any(String),
      },
    });
    // The route gates on CLI-scoped credentials; a cookie session ignores the scope.
    expect(mocks.resolveRequestUserId).toHaveBeenCalledWith(expect.any(Headers), ApiKeyScope.CLI);
    expect(mocks.streamText).not.toHaveBeenCalled();
    expect(mocks.reserveUsage).not.toHaveBeenCalled();
  });

  it("answers 401 for an unauthenticated hostile history without converting it", async () => {
    // breaks when: sanitization moves back ahead of authentication, so anonymous input pays the cost
    mocks.resolveRequestUserId.mockResolvedValue(null);
    const hostile = Array.from({ length: 40 }, (_, index) => ({
      id: `msg-${index}`,
      parts: [{ text: `${"<".repeat(500)}${"|think|>".repeat(500)}`, type: "text" }],
      role: "user",
    }));

    const { response } = await runChat({ messages: hostile, sessionId: SESSION_ID });

    expect(response.status).toBe(401);
    expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
    expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
  });

  it("fails closed at 500 with a bounded JSON body when no AGENT model is configured", async () => {
    mocks.getActiveModels.mockResolvedValue({ AGENT: [], SENTINEL: [] });

    const { response } = await runChat();
    const body = await errorBody(response);

    expect(response.status).toBe(500);
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error.messageCode).toBeNull();
    // No stack, cause or model id crosses the boundary.
    expect(Object.keys(body.error).sort()).toEqual([
      "code",
      "message",
      "messageCode",
      "params",
      "requestId",
    ]);
    expect(JSON.stringify(body)).not.toContain(USER_ID);
  });

  it("returns 402 when the workspace has no entitlement row", async () => {
    mocks.getWorkspaceEntitlement.mockResolvedValue(null);

    const { response } = await runChat();
    const body = await errorBody(response);

    expect(response.status).toBe(402);
    expect(body.error.code).toBe("PAYMENT_REQUIRED");
    expect(body.error.message).toBe("PAYMENT_REQUIRED");
    expect(body.error.messageCode).toBe("PAYMENT_REQUIRED");
    expect(mocks.reserveUsage).not.toHaveBeenCalled();
  });

  it("returns 402 when the workspace entitlement has been suspended", async () => {
    mocks.getWorkspaceEntitlement.mockResolvedValue({ aiTokensPerMonth: null, hasAccess: false });

    const { response } = await runChat();
    const body = await errorBody(response);

    expect(response.status).toBe(402);
    expect(body.error.code).toBe("PAYMENT_REQUIRED");
    expect(mocks.reserveUsage).not.toHaveBeenCalled();
  });

  it("returns 403 when the monthly AI token budget is exhausted", async () => {
    mocks.getWorkspaceEntitlement.mockResolvedValue({
      aiTokensPerMonth: 1000,
      hasAccess: true,
      usedTokens: 1000,
    });

    const { response } = await runChat();
    const body = await errorBody(response);

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("FORBIDDEN");
    expect(body.error.message).toBe("LIMIT_EXCEEDED");
    expect(body.error.messageCode).toBe("AI_LIMIT_EXCEEDED");
    expect(mocks.reserveUsage).not.toHaveBeenCalled();
  });

  it("still allows the turn when the token budget is unlimited", async () => {
    mocks.getWorkspaceEntitlement.mockResolvedValue({
      aiTokensPerMonth: null,
      hasAccess: true,
      usedTokens: 50_000,
    });

    await runChat();

    expect(mocks.reserveUsage).toHaveBeenCalledWith(expect.anything(), {
      estimatedTokens: 2000,
      idempotencyKey: expect.stringContaining(`agent:${SESSION_ID}:`),
      workspaceId: "ws-1",
    });
    expect(mocks.streamText).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/agent/chat request wiring", () => {
  it("passes the model, instructions, tools, stop condition and timeout to streamText", async () => {
    mocks.repoFindUnique.mockResolvedValue({ id: REPO_ID });

    const { request } = await runChat({
      currentRepoId: REPO_ID,
      messages,
      sessionId: SESSION_ID,
    });
    const options = streamOptions();

    expect(mocks.convertToModelMessages).toHaveBeenCalledWith(messages);
    expect(options).toMatchObject({
      abortSignal: request.signal,
      messages: { converted: messages },
      model: "google:gemini-3-pro",
      stopWhen: { stopAfter: 10 },
      timeout: { chunkMs: 20_000, stepMs: 55_000, toolMs: 40_000 },
      tools: { marker: "agent-tools" },
    });
    expect(options.instructions).toContain(REPO_ID);
    expect(options.instructions).toContain("Active Repository ID");
    expect(options.instructions).not.toContain("GLOBAL DASHBOARD");
    expect(mocks.isStepCount).toHaveBeenCalledWith(10);
    expect(mocks.getAgentTools).toHaveBeenCalledWith(REPO_ID, { budget: expect.any(ToolBudget) });
    // High-risk tools require an explicit user approval before they run.
    expect(options.toolApproval).toEqual({
      applyFix: "user-approval",
      openPullRequest: "user-approval",
    });
    expect(options.onAbort).toBeTypeOf("function");
    expect(options.onError).toBeTypeOf("function");
    expect(options.onEnd).toBeTypeOf("function");
    expect(options.prepareStep).toBeTypeOf("function");
  });

  // Secondary stop only: the execution-time guard inside getAgentTools denies the over-budget call
  // itself; prepareStep just stops offering tools on the next step once the request budget is gone.
  it("disables every remaining tool once the request budget is exhausted", async () => {
    await runChat();
    const { prepareStep } = streamOptions();
    const budget = budgetPassedToTools();

    expect(prepareStep()).toEqual({});

    budget.tryConsume("getFileContent");
    expect(prepareStep()).toEqual({});

    for (let call = 1; call < MAX_TOOL_CALLS; call += 1) {
      budget.tryConsume("getFileContent");
    }

    expect(prepareStep()).toEqual({ activeTools: [] });
  });

  it("gives each request its own tool budget", async () => {
    // breaks when: the budget is created at module scope, so one turn's spent calls trip the next.
    await runChat();
    const first = budgetPassedToTools();

    await runChat();

    expect(budgetPassedToTools()).not.toBe(first);
    expect(first.hasExhausted()).toBe(false);
  });

  it("strips model control tokens from the history before converting and persisting it", async () => {
    // breaks when: the raw client array is forwarded to the converter or written to the database
    const tainted = [
      {
        id: "msg-1",
        parts: [{ text: "explain<|think|> this", type: "reasoning" }],
        role: "assistant",
      },
      { id: "msg-2", parts: [{ text: "<<|think|>|think|>hi", type: "text" }], role: "user" },
    ];

    await runChat({ messages: tainted, sessionId: SESSION_ID });

    expect(mocks.sanitizeMessages).toHaveBeenCalledTimes(1);
    expect(mocks.convertToModelMessages).toHaveBeenCalledWith([
      { id: "msg-1", parts: [{ text: "explain this", type: "reasoning" }], role: "assistant" },
      { id: "msg-2", parts: [{ text: "hi", type: "text" }], role: "user" },
    ]);
    expect(mocks.chatMessageCreate).toHaveBeenCalledWith({
      data: {
        parts: JSON.stringify([{ text: "hi", type: "text" }]),
        role: "user",
        sessionId: SESSION_ID,
      },
    });
  });

  it("describes active-repository context by capability without hardcoded tool names", async () => {
    // breaks when: the runtime context names specific tools instead of repository-scoped capabilities
    mocks.repoFindUnique.mockResolvedValue({ id: REPO_ID });

    await runChat({ currentRepoId: REPO_ID, messages, sessionId: SESSION_ID });

    expect(streamOptions().instructions).toContain("Active Repository ID");
    expect(streamOptions().instructions).not.toContain("quickFileAudit");
    expect(streamOptions().instructions).not.toContain("triggerRepositoryAnalysis");
  });

  it("uses the dashboard instructions and unpinned tools when no repository matches", async () => {
    await runChat({ messages, sessionId: SESSION_ID });
    const options = streamOptions();

    expect(options.instructions).toContain("GLOBAL DASHBOARD");
    expect(options.instructions).not.toContain("Active Repository ID");
    expect(mocks.getAgentTools).toHaveBeenCalledWith(undefined, { budget: expect.any(ToolBudget) });
    expect(mocks.repoFindUnique).not.toHaveBeenCalled();
    expect(mocks.repoFindFirst).not.toHaveBeenCalled();
  });

  it("resolves an explicit currentRepoId against the workspace", async () => {
    mocks.repoFindUnique.mockResolvedValue({ id: REPO_ID });

    await runChat({ currentRepoId: REPO_ID, messages, sessionId: SESSION_ID });

    expect(mocks.repoFindUnique).toHaveBeenCalledWith({
      select: { id: true },
      where: { id: REPO_ID, workspaceId: "ws-1" },
    });
    expect(mocks.getAgentTools).toHaveBeenCalledWith(REPO_ID, { budget: expect.any(ToolBudget) });
  });

  it("ignores an explicit currentRepoId owned by another workspace", async () => {
    mocks.repoFindUnique.mockResolvedValue(null);

    await runChat({ currentRepoId: REPO_ID, messages, sessionId: SESSION_ID });

    expect(mocks.getAgentTools).toHaveBeenCalledWith(undefined, { budget: expect.any(ToolBudget) });
    expect(streamOptions().instructions).toContain("GLOBAL DASHBOARD");
  });

  it("resolves an owner/name repository reference against the workspace", async () => {
    mocks.repoFindFirst.mockResolvedValue({ id: REPO_ID });

    await runChat({
      currentRepo: { name: "doxynix", owner: "acme" },
      messages,
      sessionId: SESSION_ID,
    });

    expect(mocks.repoFindFirst).toHaveBeenCalledWith({
      select: { id: true },
      where: { name: "doxynix", owner: "acme", workspaceId: "ws-1" },
    });
    expect(mocks.getAgentTools).toHaveBeenCalledWith(REPO_ID, { budget: expect.any(ToolBudget) });
    expect(streamOptions().instructions).toContain(REPO_ID);
  });

  it("falls back to the dashboard when the owner/name repository does not match", async () => {
    mocks.repoFindFirst.mockResolvedValue(null);

    await runChat({
      currentRepo: { name: "doxynix", owner: "acme" },
      messages,
      sessionId: SESSION_ID,
    });

    expect(mocks.getAgentTools).toHaveBeenCalledWith(undefined, { budget: expect.any(ToolBudget) });
    expect(streamOptions().instructions).toContain("GLOBAL DASHBOARD");
  });

  it("does not probe a repository when the owner/name reference is incomplete", async () => {
    await runChat({ currentRepo: { owner: "acme" }, messages, sessionId: SESSION_ID });

    expect(mocks.repoFindFirst).not.toHaveBeenCalled();
    expect(mocks.getAgentTools).toHaveBeenCalledWith(undefined, { budget: expect.any(ToolBudget) });
  });

  it("pins the request store to the resolved workspace before the model runs", async () => {
    const request = makeRequest({ messages, sessionId: SESSION_ID });
    const store = buildRequestStore({ method: "POST", path: "/api/agent/chat", req: request });

    expect(store.workspaceId).toBeUndefined();

    await requestContext.run(store, () => POST(request));

    expect(store.workspaceId).toBe("ws-1");
  });
});

describe("POST /api/agent/chat usage lifecycle", () => {
  it("settles cached input once and at the cached rate", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue({ id: SESSION_ID, title: "Existing" });

    await runChat();
    await streamOptions().onEnd({
      usage: {
        inputTokenDetails: { cacheReadTokens: 400, cacheWriteTokens: 0, noCacheTokens: 600 },
        inputTokens: 1000,
        outputTokens: 100,
      },
    });

    expect(mocks.settleUsage).toHaveBeenCalledTimes(1);
    expect(mocks.settleUsage).toHaveBeenCalledWith(expect.anything(), {
      idempotencyKey: expect.stringContaining(`agent:${SESSION_ID}:`),
      model: "gemini-3-pro",
      provider: "google",
      usage: { cachedInputTokens: 400, inputTokens: 600, outputTokens: 100 },
      workspaceId: "ws-1",
    });
  });

  it("releases the reservation on a client abort", async () => {
    await runChat();

    streamOptions().onAbort();
    await vi.waitFor(() => expect(mocks.releaseUsage).toHaveBeenCalledTimes(1));

    expect(mocks.releaseUsage).toHaveBeenCalledWith(expect.anything(), {
      idempotencyKey: expect.stringContaining(`agent:${SESSION_ID}:`),
      workspaceId: "ws-1",
    });
  });

  it("releases the reservation when the model stream errors", async () => {
    await runChat();

    streamOptions().onError();
    await vi.waitFor(() => expect(mocks.releaseUsage).toHaveBeenCalledTimes(1));

    expect(mocks.releaseUsage).toHaveBeenCalledWith(expect.anything(), {
      idempotencyKey: expect.stringContaining(`agent:${SESSION_ID}:`),
      workspaceId: "ws-1",
    });
  });

  it("releases the reservation when settling the usage fails", async () => {
    mocks.settleUsage.mockRejectedValueOnce(new Error("unpriced model"));

    await runChat();
    await streamOptions().onEnd({ usage: { inputTokens: 10, outputTokens: 5 } });

    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "agent.usage_settle_failed" }),
    );
    expect(mocks.releaseUsage).toHaveBeenCalledWith(expect.anything(), {
      idempotencyKey: expect.stringContaining(`agent:${SESSION_ID}:`),
      workspaceId: "ws-1",
    });
  });

  it("logs instead of throwing when the release itself fails after a settle failure", async () => {
    mocks.settleUsage.mockRejectedValueOnce(new Error("unpriced model"));
    mocks.releaseUsage.mockRejectedValueOnce(new Error("database down"));

    await runChat();
    await streamOptions().onEnd({ usage: { inputTokens: 10, outputTokens: 5 } });

    await vi.waitFor(() =>
      expect(mocks.appLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ msg: "agent.usage_release_failed" }),
      ),
    );
  });

  it("logs instead of throwing when a release after abort fails", async () => {
    mocks.releaseUsage.mockRejectedValueOnce(new Error("database down"));

    await runChat();
    streamOptions().onAbort();

    await vi.waitFor(() =>
      expect(mocks.appLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ msg: "agent.usage_release_failed" }),
      ),
    );
  });

  it("logs instead of throwing when a release after a stream error fails", async () => {
    mocks.releaseUsage.mockRejectedValueOnce(new Error("database down"));

    await runChat();
    streamOptions().onError();

    await vi.waitFor(() =>
      expect(mocks.appLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ msg: "agent.usage_release_failed" }),
      ),
    );
  });
});

describe("POST /api/agent/chat session persistence and titles", () => {
  it("persists the user message before streaming", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue({ id: SESSION_ID, title: "Named by the user" });

    await runChat();

    expect(mocks.chatMessageCreate).toHaveBeenCalledWith({
      data: {
        parts: JSON.stringify(messages[0]?.parts),
        role: "user",
        sessionId: SESSION_ID,
      },
    });
  });

  it("returns 409 when a client-generated session id collides with another session", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue(null);
    mocks.chatSessionCreate.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        clientVersion: "test",
        code: "P2002",
      }),
    );

    const { response } = await runChat();
    const body = await errorBody(response);

    expect(response.status).toBe(409);
    expect(body.error.code).toBe("CONFLICT");
    expect(body.error.message).toBe("SESSION_ID_TAKEN");
    expect(body.error.messageCode).toBe("SESSION_ID_TAKEN");
    expect(mocks.streamText).not.toHaveBeenCalled();
  });

  it("propagates a non-Prisma session creation failure as 500 instead of a conflict", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue(null);
    mocks.chatSessionCreate.mockRejectedValueOnce(new Error("connection reset"));

    const { response } = await runChat();
    const body = await errorBody(response);

    expect(response.status).toBe(500);
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error.message).not.toBe("SESSION_ID_TAKEN");
    expect(mocks.streamText).not.toHaveBeenCalled();
  });

  it("maps a non-unique Prisma failure at its own status instead of a conflict", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue(null);
    mocks.chatSessionCreate.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Record not found", {
        clientVersion: "test",
        code: "P2025",
      }),
    );

    const { response } = await runChat();
    const body = await errorBody(response);

    expect(response.status).toBe(404);
    expect(body.error.code).toBe("NOT_FOUND");
    expect(body.error.message).not.toBe("SESSION_ID_TAKEN");
  });

  it("persists the assistant response parts when the stream ends", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue({ id: SESSION_ID, title: "Existing" });
    const responseMessage = {
      parts: [{ text: "The button is wired to a dead handler.", type: "text" }],
    };

    await runChat();
    await onEnd?.({ messages, responseMessage });

    expect(mocks.chatMessageCreate).toHaveBeenLastCalledWith({
      data: {
        parts: JSON.stringify(responseMessage.parts),
        role: "assistant",
        sessionId: SESSION_ID,
      },
    });
  });

  it("generates the title from the existence probe without re-reading the session", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue(null);
    mocks.generateText.mockResolvedValue({ text: '"Broken login button"' });

    await runChat();
    await onEnd?.({ messages, responseMessage: { parts: [] } });

    expect(mocks.chatSessionFindUnique).toHaveBeenCalledTimes(1);
    expect(mocks.chatSessionFindUnique).toHaveBeenCalledWith({
      select: { id: true, title: true },
      where: { id: SESSION_ID, userId: USER_ID },
    });
    expect(mocks.chatSessionCreate).toHaveBeenCalledWith({
      data: { id: SESSION_ID, repoId: null, title: "New Chat", userId: USER_ID },
    });
    expect(mocks.generateText).toHaveBeenCalledTimes(1);
    const titleCall = mocks.generateText.mock.calls.at(-1)?.[0] as {
      model: unknown;
      temperature?: number;
    };
    expect(titleCall.model).toBe("google:gemini-flash");
    expect(titleCall).not.toHaveProperty("temperature");
    expect(mocks.chatSessionUpdate).toHaveBeenCalledWith({
      data: { title: "Broken login button" },
      where: { id: SESSION_ID, userId: USER_ID },
    });
    expect(mocks.publish).toHaveBeenCalledWith(expect.anything(), {
      sessionId: SESSION_ID,
      title: "Broken login button",
    });
  });

  it("skips persistence when the trailing message was not written by the user", async () => {
    await runChat({
      messages: [...messages, { id: "msg-2", parts: [], role: "assistant" }],
      sessionId: SESSION_ID,
    });

    expect(mocks.chatSessionFindUnique).not.toHaveBeenCalled();
    expect(mocks.chatMessageCreate).not.toHaveBeenCalled();
  });

  it("does not generate a title when the first user message carries no text part", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue(null);

    await runChat();
    await onEnd?.({
      messages: [{ id: "msg-1", parts: [{ type: "file" }], role: "user" }],
      responseMessage: { parts: [] },
    });

    expect(mocks.generateText).not.toHaveBeenCalled();
    expect(mocks.chatSessionUpdate).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("does not generate a title when the first user message has no parts at all", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue(null);

    await runChat();
    await onEnd?.({ messages: [{ id: "msg-1", role: "user" }], responseMessage: { parts: [] } });

    expect(mocks.generateText).not.toHaveBeenCalled();
    expect(mocks.chatSessionUpdate).not.toHaveBeenCalled();
  });

  it("falls back to the built-in title model when no SENTINEL model is configured", async () => {
    mocks.getActiveModels.mockResolvedValue({
      AGENT: [{ id: "gemini-3-pro", provider: "google" }],
      SENTINEL: [],
    });
    mocks.chatSessionFindUnique.mockResolvedValue(null);
    mocks.generateText.mockResolvedValue({ text: "Fallback title" });

    await runChat();
    await onEnd?.({ messages, responseMessage: { parts: [] } });

    expect(mocks.resolveLanguageModel).toHaveBeenCalledWith({
      id: "gemini-3.5-flash-lite",
      provider: "google",
    });
    expect(mocks.chatSessionUpdate).toHaveBeenCalledWith({
      data: { title: "Fallback title" },
      where: { id: SESSION_ID, userId: USER_ID },
    });
  });

  it("passes temperature only for title models whose profile supports it", async () => {
    mocks.getActiveModels.mockResolvedValue({
      AGENT: [{ id: "gemini-3-pro", provider: "google" }],
      SENTINEL: [{ id: "claude-3-5-haiku", provider: "anthropic" }],
    });
    mocks.chatSessionFindUnique.mockResolvedValue(null);
    mocks.generateText.mockResolvedValue({ text: "Anthropic title" });

    await runChat();
    await onEnd?.({ messages, responseMessage: { parts: [] } });

    expect(mocks.resolveLanguageModel).toHaveBeenCalledWith({
      id: "claude-3-5-haiku",
      provider: "anthropic",
    });
    expect(mocks.generateText.mock.calls.at(-1)?.[0]).toMatchObject({
      model: "anthropic:claude-3-5-haiku",
      temperature: 0.1,
    });
  });

  it("does not update the session when the generated title is blank", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue(null);
    mocks.generateText.mockResolvedValue({ text: '  ""  ' });

    await runChat();
    await onEnd?.({ messages, responseMessage: { parts: [] } });

    expect(mocks.generateText).toHaveBeenCalledTimes(1);
    expect(mocks.chatSessionUpdate).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("keeps the existing title when the session already has one", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue({ id: SESSION_ID, title: "Named by the user" });

    await runChat();
    await onEnd?.({ messages, responseMessage: { parts: [] } });

    expect(mocks.chatSessionCreate).not.toHaveBeenCalled();
    expect(mocks.generateText).not.toHaveBeenCalled();
    expect(mocks.chatSessionUpdate).not.toHaveBeenCalled();
  });

  it("swallows a title-generation failure so the finished stream is not broken", async () => {
    mocks.chatSessionFindUnique.mockResolvedValue(null);
    mocks.generateText.mockRejectedValueOnce(new Error("upstream 503"));

    await runChat();
    await expect(onEnd?.({ messages, responseMessage: { parts: [] } })).resolves.toBeUndefined();

    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ msg: expect.stringContaining("chat title generation failed") }),
    );
    expect(mocks.chatSessionUpdate).not.toHaveBeenCalled();
    expect(mocks.publish).not.toHaveBeenCalled();
  });

  it("skips the session probe and the title when the request carries no session", async () => {
    await runChat({ messages });
    await onEnd?.({ messages, responseMessage: { parts: [] } });

    expect(mocks.chatSessionFindUnique).not.toHaveBeenCalled();
    expect(mocks.chatMessageCreate).not.toHaveBeenCalled();
    expect(mocks.generateText).not.toHaveBeenCalled();
  });
});

describe("request body validation", () => {
  // breaks when: the body is parsed without a guard, so a client typo becomes a 500 and the parser
  // message (with the input position) is echoed back.
  it("rejects malformed JSON as a bad request without echoing the parser message", async () => {
    const response = await POST(
      new Request("http://localhost/api/agent/chat", { body: "{not json", method: "POST" }),
    );
    const body = (await response.json()) as { error?: { code?: string } };

    expect(response.status).toBe(400);
    expect(body.error?.code).toBe("BAD_REQUEST");
    expect(JSON.stringify(body)).not.toContain("position");
    expect(mocks.getActiveModels).not.toHaveBeenCalled();
  });

  // breaks when: `messages` is forwarded to the converter without a shape check.
  it("rejects a body whose messages are not a non-empty array", async () => {
    const response = await POST(makeRequest({ messages: "nope" }));

    expect(response.status).toBe(400);
    expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
  });

  // breaks when: a client-controlled non-array `parts` reaches the sanitizer's `parts.map`.
  it("answers 401, not 500, for a message whose parts field is not an array", async () => {
    mocks.resolveRequestUserId.mockResolvedValue(null);

    const response = await POST(
      makeRequest({ messages: [{ id: "msg-1", parts: "x", role: "user" }] }),
    );

    expect(response.status).toBe(401);
    expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
  });

  // breaks when: a client-controlled null message reaches the sanitizer's `message.parts`.
  it("answers 401, not 500, when a message element is null", async () => {
    mocks.resolveRequestUserId.mockResolvedValue(null);

    const response = await POST(makeRequest({ messages: [null] }));

    expect(response.status).toBe(401);
    expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
  });

  // breaks when: malformed histories pass the post-auth guard and throw inside the converter.
  it("answers 400 for an authenticated message whose parts field is not an array", async () => {
    const response = await POST(
      makeRequest({ messages: [{ id: "msg-1", parts: "x", role: "user" }] }),
    );

    expect(response.status).toBe(400);
    expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
    expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
  });

  it("answers 400 for an authenticated null message element", async () => {
    const response = await POST(makeRequest({ messages: [null] }));

    expect(response.status).toBe(400);
    expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
    expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
  });

  it("answers 400 when sanitization neutralizes a trailing part past the node cap", async () => {
    // breaks when: a nulled trailing part reaches processMessageParts or the SDK converter.
    const history = [
      {
        id: "msg-1",
        parts: [
          {
            extra: Array.from({ length: 50_000 }, () => 0),
            text: "Why is the login button broken?",
            type: "text",
          },
          { text: "trailing", type: "text" },
        ],
        role: "user",
      },
    ];

    const { response } = await runChat({ messages: history, sessionId: SESSION_ID });

    expect(response.status).toBe(400);
    await expect(errorBody(response)).resolves.toMatchObject({
      error: { code: "BAD_REQUEST", message: "Invalid request body" },
    });
    expect(mocks.sanitizeMessages).toHaveBeenCalledTimes(1);
    expect(mocks.processMessageParts).not.toHaveBeenCalled();
    expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
  });

  // breaks when: the aggregate cap is missing, so many near-limit messages force sanitizer work.
  it("rejects an authenticated history over the aggregate prompt budget", async () => {
    const history = Array.from({ length: 14 }, (_, index) => ({
      id: `msg-${index}`,
      parts: [{ text: "x".repeat(15_000), type: "text" }],
      role: "user",
    }));
    const response = await POST(makeRequest({ messages: history }));

    expect(response.status).toBe(400);
    expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
    expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
  });

  // breaks when: the schema accepts an unbounded message count, so the sanitizer can be forced to
  // walk an array far larger than a chat turn ever needs.
  it("rejects more than 200 messages", async () => {
    const response = await POST(
      makeRequest({ messages: Array.from({ length: 201 }, () => messages[0]) }),
    );

    expect(response.status).toBe(400);
    expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
    expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
  });

  // breaks when: the cap drops back below a real `useChat` transcript, rejecting a long session.
  it("accepts a 51-message transcript past the old 50 cap", async () => {
    const transcript = Array.from({ length: 51 }, (_, index) => ({
      id: `msg-${index}`,
      parts: [{ text: "Why is the login button broken?", type: "text" }],
      role: "user",
    }));

    const { response } = await runChat({ messages: transcript, sessionId: SESSION_ID });

    expect(response.status).toBe(200);
    expect(mocks.sanitizeMessages).toHaveBeenCalledTimes(1);
    expect(mocks.convertToModelMessages).toHaveBeenCalledTimes(1);
  });

  // breaks when: an oversized message reaches the quadratic strip loop.
  it("rejects a message over the per-message budget", async () => {
    const response = await POST(
      makeRequest({
        messages: [
          { id: "big", parts: [{ text: "x".repeat(16_001), type: "text" }], role: "user" },
        ],
      }),
    );

    expect(response.status).toBe(400);
    expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
    expect(mocks.convertToModelMessages).not.toHaveBeenCalled();
  });

  // breaks when: the budget serializes the whole message, so a legitimate attachment gets a 400.
  it("accepts a file attachment whose data URL is over the prompt budget", async () => {
    const attachment = {
      id: "msg-1",
      parts: [
        { text: "What is this screenshot?", type: "text" },
        {
          filename: "shot.png",
          mediaType: "image/png",
          type: "file",
          url: `data:image/png;base64,${"A".repeat(20_000)}`,
        },
      ],
      role: "user",
    };

    const { response } = await runChat({ messages: [attachment], sessionId: SESSION_ID });

    expect(response.status).toBe(200);
    expect(mocks.sanitizeMessages).toHaveBeenCalledWith([attachment]);
    expect(mocks.processMessageParts).toHaveBeenCalledWith(attachment.parts);
  });

  // breaks when: an unbounded concurrent upload runs before the attachment count is checked.
  it("rejects more than five attachments before uploading any part", async () => {
    const attachment = {
      id: "msg-1",
      parts: Array.from({ length: 6 }, () => ({
        filename: "shot.png",
        mediaType: "image/png",
        type: "file",
        url: "data:image/png;base64,AAAA",
      })),
      role: "user",
    };

    const { response } = await runChat({ messages: [attachment], sessionId: SESSION_ID });

    expect(response.status).toBe(400);
    expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
    expect(mocks.processMessageParts).not.toHaveBeenCalled();
  });

  // breaks when: attachment payloads are only counted per file, not across the message.
  it("rejects an attachment aggregate over the base64 budget before uploading any part", async () => {
    const eightMb = `data:image/png;base64,${"A".repeat(8 * 1024 * 1024)}`;
    const sevenMb = `data:image/png;base64,${"A".repeat(7 * 1024 * 1024)}`;
    const attachment = {
      id: "msg-1",
      parts: [
        { filename: "a.png", mediaType: "image/png", type: "file", url: eightMb },
        { filename: "b.png", mediaType: "image/png", type: "file", url: sevenMb },
      ],
      role: "user",
    };

    const { response } = await runChat({ messages: [attachment], sessionId: SESSION_ID });

    expect(response.status).toBe(400);
    expect(mocks.sanitizeMessages).not.toHaveBeenCalled();
    expect(mocks.processMessageParts).not.toHaveBeenCalled();
  });

  // breaks when: the cap stays at 10 MB chars and rejects a valid 10 MB decoded attachment.
  it("accepts a valid 10 MB decoded attachment data URL", async () => {
    const base64 = Buffer.alloc(10 * 1024 * 1024).toString("base64");
    const attachment = {
      id: "msg-1",
      parts: [
        { text: "What is this file?", type: "text" },
        {
          filename: "max.png",
          mediaType: "image/png",
          type: "file",
          url: `data:image/png;base64,${base64}`,
        },
      ],
      role: "user",
    };

    const { response } = await runChat({ messages: [attachment], sessionId: SESSION_ID });

    expect(response.status).toBe(200);
    expect(mocks.processMessageParts).toHaveBeenCalledWith(attachment.parts);
  });
});
