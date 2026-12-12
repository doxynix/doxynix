import { MAX_PAGE_SIZE } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as z from "zod";

const { apiMock } = vi.hoisted(() => ({
  apiMock: vi.fn(),
}));

vi.mock("@/server/core/trpc/server", () => ({ api: apiMock }));

import { getAdminAgentTools } from "./admin.tools";

const KEY_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

function createTrpcMock() {
  return {
    apikey: {
      create: vi.fn(),
      list: vi.fn(),
      listArchived: vi.fn(),
      revoke: vi.fn(),
      update: vi.fn(),
    },
  };
}

const trpcMock = createTrpcMock();
const keysMock = trpcMock.apikey;

type AdminTool = {
  execute: (input: Record<string, unknown>, options: unknown) => Promise<unknown>;
  inputSchema: z.ZodType;
};

const tools = (): Record<string, AdminTool> =>
  getAdminAgentTools() as unknown as Record<string, AdminTool>;

function page<TItem>(items: TItem[], nextCursor?: string) {
  return { items, meta: { hasNextPage: nextCursor != null, nextCursor } };
}

function issuesOf(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);

  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.mockResolvedValue(trpcMock);
});

describe("admin tool registry", () => {
  it("exposes exactly the admin key tools", () => {
    expect(Object.keys(getAdminAgentTools()).sort()).toEqual([
      "createApiKey",
      "listApiKeys",
      "revokeApiKey",
      "updateApiKey",
    ]);
  });
});

describe("createApiKey", () => {
  it("forwards the new key details to the matching procedure", async () => {
    await tools().createApiKey!.execute({ description: "CI key", name: "ci", scopes: ["CLI"] }, {});

    expect(keysMock.create).toHaveBeenCalledWith({
      description: "CI key",
      name: "ci",
      scopes: ["CLI"],
    });
  });

  it("requires at least one known scope for a new API key", () => {
    expect(issuesOf(tools().createApiKey!.inputSchema, { name: "ci", scopes: [] })).toContain(
      "scopes",
    );
    expect(
      issuesOf(tools().createApiKey!.inputSchema, { name: "ci", scopes: ["ADMIN"] }),
    ).toContain("scopes.0");
  });
});

describe("listApiKeys", () => {
  beforeEach(() => {
    apiMock.mockResolvedValue({ apikey: keysMock });
    keysMock.list.mockResolvedValue(page([{ id: KEY_ID, name: "ci" }]));
    keysMock.listArchived.mockResolvedValue(page([{ id: "dead", name: "old" }]));
  });

  it("reads both lists and follows their cursors", async () => {
    keysMock.list
      .mockResolvedValueOnce(page([{ id: KEY_ID, name: "ci" }], "cursor-1"))
      .mockResolvedValueOnce(page([{ id: "key-2", name: "ci-2" }]));
    keysMock.listArchived
      .mockResolvedValueOnce(page([{ id: "dead", name: "old" }], "cursor-2"))
      .mockResolvedValueOnce(page([{ id: "dead-2", name: "older" }]));

    const result = await getAdminAgentTools().listApiKeys.execute({}, {} as never);

    expect(keysMock.list).toHaveBeenNthCalledWith(1, {
      cursor: undefined,
      limit: MAX_PAGE_SIZE,
    });
    expect(keysMock.list).toHaveBeenNthCalledWith(2, {
      cursor: "cursor-1",
      limit: MAX_PAGE_SIZE,
    });
    expect(keysMock.listArchived).toHaveBeenNthCalledWith(2, {
      cursor: "cursor-2",
      limit: MAX_PAGE_SIZE,
    });
    expect(result).toStrictEqual({
      active: [
        { id: KEY_ID, name: "ci" },
        { id: "key-2", name: "ci-2" },
      ],
      archived: [
        { id: "dead", name: "old" },
        { id: "dead-2", name: "older" },
      ],
    });
  });
});

describe("revokeApiKey", () => {
  beforeEach(() => {
    apiMock.mockResolvedValue({ apikey: keysMock });
    keysMock.list.mockResolvedValue(page([{ id: KEY_ID, name: "CI deploy" }]));
    keysMock.revoke.mockResolvedValue({ success: true });
    keysMock.listArchived.mockClear();
  });

  it("revokes by name from the active keys only", async () => {
    const result = await getAdminAgentTools().revokeApiKey.execute(
      { keyIdentifier: "ci deploy" },
      {} as never,
    );

    expect(keysMock.list).toHaveBeenCalledWith({ cursor: undefined, limit: MAX_PAGE_SIZE });
    expect(keysMock.listArchived).not.toHaveBeenCalled();
    expect(keysMock.revoke).toHaveBeenCalledWith({ id: KEY_ID });
    expect(result).toStrictEqual({ success: true });
  });

  it("finds a match on a later active page", async () => {
    keysMock.list
      .mockResolvedValueOnce(page([{ id: "other", name: "other" }], "cursor-1"))
      .mockResolvedValueOnce(page([{ id: KEY_ID, name: "CI deploy" }]));

    const result = await getAdminAgentTools().revokeApiKey.execute(
      { keyIdentifier: "ci deploy" },
      {} as never,
    );

    expect(keysMock.revoke).toHaveBeenCalledWith({ id: KEY_ID });
    expect(result).toStrictEqual({ success: true });
  });

  it("reports an active-key miss instead of revoking an archived key", async () => {
    keysMock.list.mockResolvedValue(page([]));

    const result = await getAdminAgentTools().revokeApiKey.execute(
      { keyIdentifier: "old" },
      {} as never,
    );

    expect(result).toStrictEqual({
      error: 'No active API key found with name "old".',
      success: false,
    });
    expect(keysMock.revoke).not.toHaveBeenCalled();
  });

  it("revokes a UUID directly without paging through the key list", async () => {
    await getAdminAgentTools().revokeApiKey.execute({ keyIdentifier: KEY_ID }, {} as never);

    expect(keysMock.revoke).toHaveBeenCalledWith({ id: KEY_ID });
    expect(keysMock.list).not.toHaveBeenCalled();
  });
});

describe("updateApiKey", () => {
  it("forwards the rename to the matching procedure", async () => {
    await tools().updateApiKey!.execute({ description: "renamed", id: KEY_ID, name: "ci-2" }, {});

    expect(keysMock.update).toHaveBeenCalledWith({
      description: "renamed",
      id: KEY_ID,
      name: "ci-2",
    });
  });
});
