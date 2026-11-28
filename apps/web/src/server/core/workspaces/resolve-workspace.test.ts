import { MessageCode } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "@/server/core/api-error";
import { buildRequestStore, requestContext } from "@/server/utils/request-context";

import { resolveWorkspace } from "./resolve-workspace";

const { createPersonalWorkspaceMock, prismaMock } = vi.hoisted(() => ({
  createPersonalWorkspaceMock: vi.fn(),
  prismaMock: {
    workspace: { findUnique: vi.fn() },
    workspaceMember: { findFirst: vi.fn(), findUnique: vi.fn() },
  },
}));

vi.mock("@/server/core/db", () => ({ prisma: prismaMock }));
vi.mock("./personal-workspace", () => ({
  createPersonalWorkspace: createPersonalWorkspaceMock,
}));

const USER_ID = "user-42";
const HEADER_WORKSPACE_ID = "0199a4d2-1c3f-7a1b-9c8d-2f5e6a7b8c9d";
const OTHER_WORKSPACE_ID = "0199a4d2-2d4e-7b2c-8d9e-3f6a7b8c9d0e";

function requestStore() {
  return buildRequestStore({
    method: "POST",
    path: "/api/trpc/test",
    req: new Request("http://localhost/api/trpc/test"),
    userId: USER_ID,
  });
}

function withRequest<T>(fn: () => Promise<T>, store = requestStore()): Promise<T> {
  return requestContext.run(store, fn);
}

describe("resolveWorkspace with a valid header workspace", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.workspaceMember.findUnique.mockResolvedValue(null);
    prismaMock.workspaceMember.findFirst.mockResolvedValue(null);
    prismaMock.workspace.findUnique.mockResolvedValue(null);
    createPersonalWorkspaceMock.mockResolvedValue("workspace-personal");
  });

  it("returns the header workspace with the caller's role and no reset", async () => {
    prismaMock.workspaceMember.findUnique.mockResolvedValue({ role: "ADMIN" });

    const resolved = await withRequest(() =>
      resolveWorkspace({ headerWorkspaceId: HEADER_WORKSPACE_ID, userId: USER_ID }),
    );

    expect(resolved).toStrictEqual({
      id: HEADER_WORKSPACE_ID,
      reset: false,
      role: "ADMIN",
    });
    expect(prismaMock.workspaceMember.findUnique).toHaveBeenCalledWith({
      select: { role: true },
      where: { workspaceId_userId: { userId: USER_ID, workspaceId: HEADER_WORKSPACE_ID } },
    });
    expect(prismaMock.workspaceMember.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.workspace.findUnique).not.toHaveBeenCalled();
  });

  it("falls back without strict mode even when the header workspace exists", async () => {
    prismaMock.workspace.findUnique.mockResolvedValue({ id: HEADER_WORKSPACE_ID });
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      role: "MEMBER",
      workspaceId: OTHER_WORKSPACE_ID,
    });

    const resolved = await withRequest(() =>
      resolveWorkspace({ headerWorkspaceId: HEADER_WORKSPACE_ID, userId: USER_ID }),
    );

    expect(resolved).toStrictEqual({
      id: OTHER_WORKSPACE_ID,
      reset: true,
      role: "MEMBER",
    });
    expect(prismaMock.workspace.findUnique).not.toHaveBeenCalled();
  });

  it("falls back to the user's earliest workspace and reports reset when membership is missing", async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      role: "MEMBER",
      workspaceId: OTHER_WORKSPACE_ID,
    });

    const resolved = await withRequest(() =>
      resolveWorkspace({ headerWorkspaceId: HEADER_WORKSPACE_ID, userId: USER_ID }),
    );

    expect(resolved).toStrictEqual({ id: OTHER_WORKSPACE_ID, reset: true, role: "MEMBER" });
    expect(prismaMock.workspaceMember.findFirst).toHaveBeenCalledWith({
      orderBy: { createdAt: "asc" },
      select: { role: true, workspaceId: true },
      where: { userId: USER_ID },
    });
  });

  it("ignores a header that is not a UUID without any membership lookup", async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      role: "MEMBER",
      workspaceId: OTHER_WORKSPACE_ID,
    });

    const resolved = await withRequest(() =>
      resolveWorkspace({ headerWorkspaceId: "legacy-workspace", strict: true, userId: USER_ID }),
    );

    expect(resolved).toStrictEqual({ id: OTHER_WORKSPACE_ID, reset: true, role: "MEMBER" });
    expect(prismaMock.workspaceMember.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.workspace.findUnique).not.toHaveBeenCalled();
  });
});

describe("resolveWorkspace strict mode", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.workspaceMember.findUnique.mockResolvedValue(null);
    prismaMock.workspaceMember.findFirst.mockResolvedValue(null);
    prismaMock.workspace.findUnique.mockResolvedValue(null);
    createPersonalWorkspaceMock.mockResolvedValue("workspace-personal");
  });

  it("denies a strict request for an existing workspace the user does not belong to", async () => {
    prismaMock.workspace.findUnique.mockResolvedValue({ id: HEADER_WORKSPACE_ID });

    const attempt = withRequest(() =>
      resolveWorkspace({
        headerWorkspaceId: HEADER_WORKSPACE_ID,
        strict: true,
        userId: USER_ID,
      }),
    );

    await expect(attempt).rejects.toBeInstanceOf(AppError);
    await expect(attempt).rejects.toMatchObject({
      code: "FORBIDDEN",
      messageCode: MessageCode.WORKSPACE_ACCESS_DENIED,
      publicMessage: "Workspace access denied",
      status: 403,
    });
    expect(prismaMock.workspaceMember.findFirst).not.toHaveBeenCalled();
    expect(createPersonalWorkspaceMock).not.toHaveBeenCalled();
  });

  it("still falls back when a strict header points at a workspace that no longer exists", async () => {
    prismaMock.workspace.findUnique.mockResolvedValue(null);
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      role: "OWNER",
      workspaceId: OTHER_WORKSPACE_ID,
    });

    const resolved = await withRequest(() =>
      resolveWorkspace({
        headerWorkspaceId: HEADER_WORKSPACE_ID,
        strict: true,
        userId: USER_ID,
      }),
    );

    expect(resolved).toStrictEqual({ id: OTHER_WORKSPACE_ID, reset: true, role: "OWNER" });
    expect(prismaMock.workspace.findUnique).toHaveBeenCalledWith({
      select: { id: true },
      where: { id: HEADER_WORKSPACE_ID },
    });
  });
});

describe("resolveWorkspace without a usable header workspace", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.workspaceMember.findUnique.mockResolvedValue(null);
    prismaMock.workspaceMember.findFirst.mockResolvedValue(null);
    prismaMock.workspace.findUnique.mockResolvedValue(null);
    createPersonalWorkspaceMock.mockResolvedValue("workspace-personal");
  });

  it("returns the earliest membership without a reset when no header was sent", async () => {
    prismaMock.workspaceMember.findFirst.mockResolvedValue({
      role: "MEMBER",
      workspaceId: OTHER_WORKSPACE_ID,
    });

    const resolved = await withRequest(() =>
      resolveWorkspace({ headerWorkspaceId: null, userId: USER_ID }),
    );

    expect(resolved).toStrictEqual({ id: OTHER_WORKSPACE_ID, reset: false, role: "MEMBER" });
  });

  it("creates a personal workspace as OWNER when the user has no membership", async () => {
    const resolved = await withRequest(() =>
      resolveWorkspace({ headerWorkspaceId: null, name: "Ada", userId: USER_ID }),
    );

    expect(resolved).toStrictEqual({
      id: "workspace-personal",
      reset: false,
      role: "OWNER",
    });
    expect(createPersonalWorkspaceMock).toHaveBeenCalledWith(USER_ID, "Ada");
  });

  it("reports a reset when a header was sent but no workspace could be honoured", async () => {
    const resolved = await withRequest(() =>
      resolveWorkspace({ headerWorkspaceId: HEADER_WORKSPACE_ID, userId: USER_ID }),
    );

    expect(resolved).toStrictEqual({
      id: "workspace-personal",
      reset: true,
      role: "OWNER",
    });
  });

  it("does not swallow a personal workspace creation failure", async () => {
    createPersonalWorkspaceMock.mockRejectedValueOnce(new Error("unique constraint"));

    await expect(
      withRequest(() => resolveWorkspace({ headerWorkspaceId: null, userId: USER_ID })),
    ).rejects.toThrow("unique constraint");
  });
});

describe("resolveWorkspace per-request memoisation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.workspaceMember.findUnique.mockResolvedValue({ role: "MEMBER" });
    prismaMock.workspaceMember.findFirst.mockResolvedValue(null);
    prismaMock.workspace.findUnique.mockResolvedValue(null);
    createPersonalWorkspaceMock.mockResolvedValue("workspace-personal");
  });

  const input = { headerWorkspaceId: HEADER_WORKSPACE_ID, userId: USER_ID };

  it("loads once for identical input inside one request store", async () => {
    const store = requestStore();

    const first = await withRequest(() => resolveWorkspace(input), store);
    const second = await withRequest(() => resolveWorkspace(input), store);

    expect(second).toStrictEqual(first);
    expect(prismaMock.workspaceMember.findUnique).toHaveBeenCalledTimes(1);
  });

  it("reuses the in-flight promise for concurrent identical calls", async () => {
    const store = requestStore();

    const [first, second] = await Promise.all([
      withRequest(() => resolveWorkspace(input), store),
      withRequest(() => resolveWorkspace(input), store),
    ]);

    expect(second).toStrictEqual(first);
    expect(prismaMock.workspaceMember.findUnique).toHaveBeenCalledTimes(1);
  });

  it("recomputes when the header workspace changes", async () => {
    const store = requestStore();

    await withRequest(() => resolveWorkspace(input), store);
    await withRequest(
      () => resolveWorkspace({ ...input, headerWorkspaceId: OTHER_WORKSPACE_ID }),
      store,
    );

    expect(prismaMock.workspaceMember.findUnique).toHaveBeenCalledTimes(2);
  });

  it("recomputes when the user changes", async () => {
    const store = requestStore();

    await withRequest(() => resolveWorkspace(input), store);
    await withRequest(() => resolveWorkspace({ ...input, userId: "user-other" }), store);

    expect(prismaMock.workspaceMember.findUnique).toHaveBeenCalledTimes(2);
  });

  it("recomputes when the requested workspace name changes", async () => {
    const store = requestStore();

    await withRequest(
      () => resolveWorkspace({ headerWorkspaceId: null, name: "Ada", userId: USER_ID }),
      store,
    );
    await withRequest(
      () => resolveWorkspace({ headerWorkspaceId: null, name: "Grace", userId: USER_ID }),
      store,
    );

    expect(createPersonalWorkspaceMock).toHaveBeenCalledTimes(2);
  });

  it("does not share the memo across request stores", async () => {
    await withRequest(() => resolveWorkspace(input));
    await withRequest(() => resolveWorkspace(input));

    expect(prismaMock.workspaceMember.findUnique).toHaveBeenCalledTimes(2);
  });

  it("loads on every call when there is no request store", async () => {
    await resolveWorkspace(input);
    await resolveWorkspace(input);

    expect(prismaMock.workspaceMember.findUnique).toHaveBeenCalledTimes(2);
  });
});
