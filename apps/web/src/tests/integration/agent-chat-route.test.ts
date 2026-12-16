import { MessageCode } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/server/core/db";

import { cleanupDatabase, createTestUser } from "../helpers";

type UIStreamOnEnd = (args: {
  messages: Array<{ parts?: Array<{ text?: string; type: string }>; role: string }>;
  responseMessage: { parts: unknown[] };
}) => Promise<void>;

const mocks = vi.hoisted(() => ({
  countBeforeStream: undefined as Promise<number> | undefined,
  currentUserId: "",
  currentWorkspaceId: "",
  generateText: vi.fn(),
  onEnd: undefined as UIStreamOnEnd | undefined,
  publish: vi.fn(),
  streamText: vi.fn(),
  toUIMessageStream: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-workspace-id": mocks.currentWorkspaceId }),
}));

vi.mock("ai", () => ({
  convertToModelMessages: async () => [],
  createProviderRegistry: () => ({ languageModel: () => ({}) }),
  createUIMessageStreamResponse: () => new Response("stream"),
  generateText: mocks.generateText,
  isStepCount: () => false,
  streamText: mocks.streamText,
  toUIMessageStream: mocks.toUIMessageStream,
}));

vi.mock("@/server/core/auth/resolve-session", () => ({
  resolveRequestUserId: async () => mocks.currentUserId,
}));
vi.mock("@/server/core/entitlements", () => ({
  getWorkspaceEntitlement: async () => ({ aiTokensPerMonth: null, hasAccess: true, usedTokens: 0 }),
}));
vi.mock("@/server/core/realtime", () => ({
  realtimeService: { user: () => ({ publish: mocks.publish }) },
}));
vi.mock("@/server/core/usage/usage", () => ({
  releaseUsage: async () => undefined,
  reserveUsage: async () => ({ idempotencyKey: "unused", reservedTokens: 0 }),
  settleUsage: async () => ({ costCents: 0n, releasedTokens: 0, tokens: 0 }),
}));
vi.mock("@/server/core/workspaces/resolve-workspace", () => ({
  resolveWorkspace: async () => ({ id: mocks.currentWorkspaceId, reset: false, role: "OWNER" }),
}));
vi.mock("@/server/modules/agent/agent.tools", () => ({
  getAgentTools: () => ({}),
}));
vi.mock("@/server/modules/agent/tool-metadata", () => ({
  APPROVAL_TOOLS: [],
}));

import { POST } from "@/app/api/agent/chat/route";

const SESSION_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";

const MESSAGES = [
  {
    id: "msg-1",
    parts: [{ text: "Why is the login button broken?", type: "text" }],
    role: "user",
  },
];

function postChat(body: unknown) {
  return POST(
    new Request("http://localhost/api/agent/chat", {
      body: JSON.stringify(body),
      headers: { "x-workspace-id": mocks.currentWorkspaceId },
      method: "POST",
    }),
  );
}

beforeEach(async () => {
  await cleanupDatabase();
  vi.clearAllMocks();
  mocks.countBeforeStream = undefined;
  mocks.currentUserId = "";
  mocks.currentWorkspaceId = "";
  mocks.onEnd = undefined;

  mocks.generateText.mockResolvedValue({ text: '"Broken login button"' });
  mocks.streamText.mockImplementation(() => {
    mocks.countBeforeStream = prisma.chatMessage.count({
      where: { sessionId: SESSION_ID },
    });
    return { stream: {} };
  });
  mocks.toUIMessageStream.mockImplementation((args: { onEnd: UIStreamOnEnd }) => {
    mocks.onEnd = args.onEnd;
    return {};
  });
});

describe("POST /api/agent/chat against Postgres", () => {
  it("commits the session and the user message before the stream starts", async () => {
    // breaks when: `chatMessage.create` is removed from the session transaction, so the probe
    // taken inside the stream call sees 0 rows.
    const alice = await createTestUser("Alice");
    mocks.currentUserId = alice.user.id;
    mocks.currentWorkspaceId = alice.workspace.id;

    const response = await postChat({ messages: MESSAGES, sessionId: SESSION_ID });

    expect(response.status).toBe(200);
    await expect(mocks.countBeforeStream).resolves.toBe(1);

    const session = await prisma.chatSession.findUniqueOrThrow({ where: { id: SESSION_ID } });
    expect(session.userId).toBe(alice.user.id);
    expect(session.title).toBe("New Chat");

    const rows = await prisma.chatMessage.findMany({ where: { sessionId: SESSION_ID } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.role).toBe("user");
    expect(rows[0]?.parts).toBe(JSON.stringify(MESSAGES[0]?.parts));
  });

  it("stores the assistant reply, retitles the session and publishes on stream end", async () => {
    // breaks when: the `toUIMessageStream` onEnd handler stops writing the assistant row or the title.
    const alice = await createTestUser("Alice");
    mocks.currentUserId = alice.user.id;
    mocks.currentWorkspaceId = alice.workspace.id;

    const response = await postChat({ messages: MESSAGES, sessionId: SESSION_ID });

    expect(response.status).toBe(200);
    expect(mocks.onEnd).toBeDefined();
    await mocks.onEnd?.({
      messages: MESSAGES,
      responseMessage: { parts: [{ text: "It is a stale token.", type: "text" }] },
    });

    const assistant = await prisma.chatMessage.findFirstOrThrow({
      where: { role: "assistant", sessionId: SESSION_ID },
    });
    expect(assistant.parts).toBe(JSON.stringify([{ text: "It is a stale token.", type: "text" }]));

    const session = await prisma.chatSession.findUniqueOrThrow({ where: { id: SESSION_ID } });
    expect(session.title).toBe("Broken login button");

    expect(mocks.publish).toHaveBeenCalledWith(expect.anything(), {
      sessionId: SESSION_ID,
      title: "Broken login button",
    });
  });

  it("returns SESSION_ID_TAKEN when another user owns the client session id", async () => {
    // breaks when: the P2002 branch in the session-create catch is removed, so the collision is
    // reported without the SESSION_ID_TAKEN message code.
    const alice = await createTestUser("Alice");
    const bob = await createTestUser("Bob");

    await prisma.chatSession.create({
      data: { id: SESSION_ID, title: "Alice's chat", userId: alice.user.id },
    });

    mocks.currentUserId = bob.user.id;
    mocks.currentWorkspaceId = bob.workspace.id;

    const response = await postChat({ messages: MESSAGES, sessionId: SESSION_ID });

    expect(response.status).toBe(409);
    const body = (await response.json()) as {
      error: { code: string; messageCode: string | null };
    };
    expect(body.error.code).toBe("CONFLICT");
    expect(body.error.messageCode).toBe(MessageCode.SESSION_ID_TAKEN);

    const session = await prisma.chatSession.findUniqueOrThrow({ where: { id: SESSION_ID } });
    expect(session.userId).toBe(alice.user.id);
    expect(session.title).toBe("Alice's chat");
    await expect(prisma.chatMessage.count({ where: { sessionId: SESSION_ID } })).resolves.toBe(0);
  });

  it("writes no session or message when the request carries no session id", async () => {
    // breaks when: the `sessionId != null` guard is removed, so a session-less request still writes.
    const alice = await createTestUser("Alice");
    mocks.currentUserId = alice.user.id;
    mocks.currentWorkspaceId = alice.workspace.id;

    const response = await postChat({ messages: MESSAGES });

    expect(response.status).toBe(200);
    await mocks.onEnd?.({ messages: MESSAGES, responseMessage: { parts: [] } });

    await expect(prisma.chatSession.count()).resolves.toBe(0);
    await expect(prisma.chatMessage.count()).resolves.toBe(0);
    expect(mocks.generateText).not.toHaveBeenCalled();
  });
});
