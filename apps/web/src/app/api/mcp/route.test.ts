import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";

const mocks = vi.hoisted(() => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  deleteRepository: vi.fn(),
  getFileContent: vi.fn(),
  listRepositories: vi.fn(),
  verifyAndUseApiKey: vi.fn(),
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/shared/config/env.server", () => ({ APP_VERSION: "4.2.0-test" }));
vi.mock("@/server/core/auth/verify-api-key", () => ({
  verifyAndUseApiKey: mocks.verifyAndUseApiKey,
}));
vi.mock("@/server/modules/agent/agent.prompts", () => ({
  AGENT_SYSTEM_PROMPT: "Answer repository questions with the exposed tools.",
}));
vi.mock("@/server/modules/agent/agent.tools", () => ({
  getAgentTools: () => ({
    deleteRepository: {
      description: "Delete a repository.",
      execute: mocks.deleteRepository,
      inputSchema: z.object({ repoId: z.string() }),
    },
    getFileContent: {
      description: "Read a file from a repository.",
      execute: mocks.getFileContent,
      inputSchema: z.object({ branch: z.string().optional(), path: z.string() }),
    },
    listRepositories: {
      description: "List the workspace repositories.",
      execute: mocks.listRepositories,
      inputSchema: z.object({ search: z.string().optional() }),
    },
  }),
  MUTATION_TOOLS: ["deleteRepository"],
}));

import { GET, POST } from "./route";

const API_KEY = "dxnx_live_0123456789abcdef";
const ENDPOINT = "http://localhost:3000/api/mcp";

const baseHeaders = {
  Accept: "application/json, text/event-stream",
  Authorization: `Bearer ${API_KEY}`,
  "Content-Type": "application/json",
};

type RpcMessage = {
  error?: { code: number; message: string };
  id: unknown;
  jsonrpc?: string;
  result?: {
    content?: Array<{ text: string; type: string }>;
    instructions?: string;
    isError?: boolean;
    protocolVersion?: string;
    serverInfo?: { name: string; version: string };
    tools?: Array<{ description: string; name: string }>;
  };
};

async function readMessage(res: Response): Promise<RpcMessage> {
  const text = await res.text();
  const events = text.split("\n").filter((line) => line.startsWith("data:"));

  return JSON.parse((events.at(-1) ?? text).replace(/^data:\s*/, "")) as RpcMessage;
}

function rpcRequest(method: string, params: unknown, id = 1) {
  return new Request(ENDPOINT, {
    body: JSON.stringify({ id, jsonrpc: "2.0", method, params }),
    headers: baseHeaders,
    method: "POST",
  });
}

async function callTool(name: string, args: Record<string, unknown>) {
  const res = await POST(rpcRequest("tools/call", { arguments: args, name }, 7));

  return { message: await readMessage(res), res };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);

  mocks.getFileContent.mockResolvedValue({ content: "export const value = 1;\n" });
  mocks.listRepositories.mockResolvedValue({ repositories: [] });
  mocks.verifyAndUseApiKey.mockResolvedValue({ scopes: ["MCP"], userId: "user-1" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/mcp", () => {
  // breaks when: the route stops exporting GET, or auth stops gating the transport.
  it("answers an SSE stream request with 405 because the server only serves POST", async () => {
    const res = await GET(
      new Request(ENDPOINT, {
        headers: { Authorization: `Bearer ${API_KEY}` },
        method: "GET",
      }),
    );

    expect(res.status).toBe(405);
    await expect(readMessage(res)).resolves.toMatchObject({
      error: { code: -32_000, message: "Method not allowed." },
      jsonrpc: "2.0",
    });
  });
});

describe("POST /api/mcp authentication", () => {
  // breaks when: a missing Authorization header stops being a hard 401.
  it("rejects a request with no bearer token before touching the key store", async () => {
    const res = await POST(
      new Request(ENDPOINT, {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      }),
    );

    expect(res.status).toBe(401);
    expect(mocks.verifyAndUseApiKey).not.toHaveBeenCalled();
    await expect(res.json()).resolves.toEqual({
      error: "invalid_token",
      error_description: "Invalid token",
    });
  });

  // breaks when: a revoked key starts falling through to the MCP handler.
  it("rejects a key the verifier does not recognize", async () => {
    mocks.verifyAndUseApiKey.mockResolvedValue(null);

    const res = await POST(rpcRequest("tools/list", {}));

    expect(res.status).toBe(401);
    expect(mocks.verifyAndUseApiKey).toHaveBeenCalledWith(API_KEY);
    await expect(res.json()).resolves.toMatchObject({ error: "invalid_token" });
  });

  // breaks when: requiredScopes is dropped and a CLI key reaches the handler.
  it("rejects a CLI-scoped key with insufficient_scope before the tool registry is built", async () => {
    mocks.verifyAndUseApiKey.mockResolvedValue({ scopes: ["CLI"], userId: "user-1" });

    const res = await POST(rpcRequest("tools/list", {}));

    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: "insufficient_scope" });
    expect(mocks.appLogger.debug).not.toHaveBeenCalled();
  });

  // Positive control: without it the 401 tests above also pass on a locked-down key.
  it("accepts an MCP-scoped key and reports the Doxynix server identity", async () => {
    const res = await POST(
      rpcRequest("initialize", {
        capabilities: {},
        clientInfo: { name: "vitest", version: "1.0.0" },
        protocolVersion: "2025-06-18",
      }),
    );
    const message = await readMessage(res);

    expect(res.status).toBe(200);
    expect(message.result).toMatchObject({
      instructions: expect.any(String),
      protocolVersion: "2025-06-18",
      serverInfo: { name: "Doxynix", version: "4.2.0-test" },
    });
  });

  // FULL includes MCP, and legacy keys with no scope list stay usable.
  it.each([
    { label: "FULL scope", scopes: ["FULL"] },
    { label: "no scopes", scopes: [] },
  ])("accepts a key with $label", async ({ scopes }) => {
    mocks.verifyAndUseApiKey.mockResolvedValue({ scopes, userId: "user-1" });

    const res = await POST(rpcRequest("ping", {}));

    expect(res.status).toBe(200);
  });

  // breaks when: a non-Bearer scheme starts being forwarded to the verifier as a key.
  it("ignores a non-Bearer authorization scheme", async () => {
    const res = await POST(
      new Request(ENDPOINT, {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "ping" }),
        headers: { Authorization: "Basic basic-credentials", "Content-Type": "application/json" },
        method: "POST",
      }),
    );

    expect(res.status).toBe(401);
    expect(mocks.verifyAndUseApiKey).not.toHaveBeenCalled();
  });

  // The detailed reason stays in the server callback; the client gets the OAuth envelope.
  it("does not leak the internal rejection reason to the caller", async () => {
    mocks.verifyAndUseApiKey.mockResolvedValue({ scopes: ["CLI"], userId: "user-1" });

    const res = await POST(rpcRequest("tools/list", {}));
    const body = await res.text();

    expect(body).not.toContain("lacks the required scope");
    expect(body).not.toContain(API_KEY);
    expect(res.headers.get("www-authenticate")).toContain("insufficient_scope");
  });
});

describe("POST /api/mcp tool registry", () => {
  // breaks when: the registration loop stops filtering through filterAndPrepareTools.
  it("lists read tools and withholds mutation tools", async () => {
    const res = await POST(rpcRequest("tools/list", {}));
    const message = await readMessage(res);
    const names = message.result?.tools?.map((tool) => tool.name) ?? [];

    expect(res.status).toBe(200);
    expect(names).toContain("getFileContent");
    expect(names).toContain("listRepositories");
    expect(names).not.toContain("deleteRepository");
  });

  // breaks when: the handler forwards raw JSON-RPC arguments instead of schema output.
  it("dispatches a call to the matching agent tool with the parsed arguments", async () => {
    const { res, message } = await callTool("getFileContent", { path: "src/index.ts" });

    expect(res.status).toBe(200);
    expect(mocks.getFileContent).toHaveBeenCalledWith(
      { path: "src/index.ts" },
      {
        context: undefined,
        messages: [],
        toolCallId: expect.stringMatching(/^mcp-getFileContent-\d+$/),
      },
    );
    expect(mocks.deleteRepository).not.toHaveBeenCalled();
    expect(message.result?.content?.[0]?.type).toBe("text");
    expect(JSON.parse(message.result?.content?.[0]?.text ?? "null")).toEqual({
      content: "export const value = 1;\n",
    });
  });

  // breaks when: a string result starts being JSON-quoted a second time.
  it("returns a string tool result verbatim as text content", async () => {
    mocks.listRepositories.mockResolvedValue("No repositories are registered.");

    const { message } = await callTool("listRepositories", {});

    expect(message.result?.content).toEqual([
      { text: "No repositories are registered.", type: "text" },
    ]);
  });

  // breaks when: a thrown tool error is rethrown or echoed to the client.
  it("turns a tool exception into an isError result without leaking the cause", async () => {
    mocks.getFileContent.mockRejectedValue(new Error("GitHub token expired for org acme"));

    const { res, message } = await callTool("getFileContent", { path: "src/index.ts" });

    expect(res.status).toBe(200);
    expect(message.result?.isError).toBe(true);
    expect(message.result?.content).toEqual([
      { text: "An internal server error occurred while executing this tool.", type: "text" },
    ]);
    expect(JSON.stringify(message)).not.toContain("GitHub token expired");
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ message: "GitHub token expired for org acme" }),
        tool: "getFileContent",
      }),
    );
  });

  // breaks when: a thrown non-Error escapes the catch instead of being normalised.
  it("normalises a non-Error rejection into the same opaque envelope", async () => {
    mocks.getFileContent.mockRejectedValue("rate limited by the upstream API");

    const { message } = await callTool("getFileContent", { path: "src/index.ts" });

    expect(message.result?.isError).toBe(true);
    expect(message.result?.content?.[0]?.text).toBe(
      "An internal server error occurred while executing this tool.",
    );
    expect(JSON.stringify(message)).not.toContain("rate limited");
  });

  // breaks when: arguments are executed before the server validates them against the tool schema.
  it("refuses invalid tool arguments and reports the call as failed", async () => {
    const { message } = await callTool("getFileContent", { path: 42 });

    expect(mocks.getFileContent).not.toHaveBeenCalled();
    expect(message.result?.isError).toBe(true);
    expect(message.result?.content?.[0]?.text).toContain(
      "Invalid arguments for tool getFileContent",
    );
  });

  // breaks when: an unknown tool name starts resolving to a registered handler.
  it("returns a JSON-RPC error for a tool that is not registered", async () => {
    const { message } = await callTool("readSecret", { name: "production" });

    expect(message.error?.message).toContain("readSecret");
    expect(mocks.getFileContent).not.toHaveBeenCalled();
  });
});

describe("POST /api/mcp malformed requests", () => {
  // breaks when: JSON-RPC parse failures stop producing a JSON-RPC error envelope.
  it("answers unparseable JSON with a parse error envelope", async () => {
    const res = await POST(
      new Request(ENDPOINT, {
        body: "{",
        headers: baseHeaders,
        method: "POST",
      }),
    );

    expect(res.status).toBe(400);
    await expect(readMessage(res)).resolves.toMatchObject({
      error: { code: -32_700 },
      id: null,
      jsonrpc: "2.0",
    });
  });

  // breaks when: a body that is valid JSON but not JSON-RPC reaches the tool registry.
  it("rejects a JSON body that is not a JSON-RPC request", async () => {
    const res = await POST(
      new Request(ENDPOINT, {
        body: JSON.stringify({ hello: "world" }),
        headers: baseHeaders,
        method: "POST",
      }),
    );

    expect(res.status).toBe(400);
    await expect(readMessage(res)).resolves.toMatchObject({
      error: { code: -32_600 },
      jsonrpc: "2.0",
    });
    expect(mocks.getFileContent).not.toHaveBeenCalled();
  });
});
