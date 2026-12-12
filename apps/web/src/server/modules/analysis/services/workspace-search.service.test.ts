import { describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

import { analysisRepo } from "../analysis.repository";
import { analysisRepoRouter } from "../analysis-repo.router";
import { workspaceSearchService } from "./workspace-search.service";

const searchMocks = vi.hoisted(() => ({
  coercePayload: vi.fn(),
  getContext: vi.fn(),
  withGraphLinks: vi.fn(),
}));

vi.mock("../logic/analysis-context-memo", () => ({
  getMemoizedAnalyzeContext: searchMocks.getContext,
}));
vi.mock("../logic/payload", () => ({ coerceAnalysisPayload: searchMocks.coercePayload }));
vi.mock("../logic/section-graph-linker", () => ({
  DocumentFormatter: { withGraphLinks: searchMocks.withGraphLinks },
}));

vi.mock("@/server/core/workspaces/resolve-workspace", () => ({
  resolveWorkspace: async () => ({
    id: "0195f000-0000-7000-8000-000000000002",
    reset: false,
    role: "OWNER",
  }),
}));

const REPO_ID = "0195f000-0000-7000-8000-000000000002";

function makeCtx() {
  return {
    db: {} as unknown as DbClient,
    prisma: {
      workspaceMember: {
        findFirst: async () => ({ role: "OWNER", workspaceId: REPO_ID }),
        findUnique: async () => ({ role: "OWNER" }),
      },
    },
    redis: {},
    req: { headers: new Headers() } as never,
    requestInfo: { requestId: "req-test" },
    session: { session: {}, user: { id: "user-1", role: "USER" } },
  };
}

describe("analysisRepo.loadLatestDocumentsWithContent", () => {
  type Query = { sql: string; values: readonly unknown[] };

  const ROW = {
    analysisId: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    id: "0195f000-0000-7000-8000-000000000011",
    path: null,
    type: "README" as const,
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    version: "abc123",
  };

  function makeDocsDb(rows: unknown[]) {
    const findMany = vi.fn(async () =>
      rows.map((row) => ({ content: "# doc", id: (row as { id: string }).id })),
    );
    const queries: Query[] = [];
    const db = {
      $queryRawTyped: async (query: Query) => {
        queries.push(query);
        return rows;
      },
      document: { findMany },
    } as unknown as DbClient;

    return { db, queries };
  }

  it("asks for one row per document kind instead of a global row cap", async () => {
    const { db, queries } = makeDocsDb([ROW]);

    await analysisRepo.loadLatestDocumentsWithContent(db, REPO_ID, "workspace-1");

    expect(queries).toHaveLength(1);
    expect(queries[0]?.values).toStrictEqual([REPO_ID, "workspace-1", null, 1]);
    expect(queries[0]?.sql).toContain("PARTITION BY d.type, d.path");
  });

  it("returns one document per type and path, so a search cannot repeat a label", async () => {
    const { db } = makeDocsDb([
      ROW,
      { ...ROW, id: "0195f000-0000-7000-8000-000000000030", type: "API" as const },
      { ...ROW, id: "0195f000-0000-7000-8000-000000000031", path: "src/a.ts", type: "CODE_DOC" },
      { ...ROW, id: "0195f000-0000-7000-8000-000000000032", path: "src/b.ts", type: "CODE_DOC" },
    ]);

    const docs = await analysisRepo.loadLatestDocumentsWithContent(db, REPO_ID, "workspace-1");
    const groups = docs.map((doc) => `${doc.type}:${doc.path ?? ""}`);

    expect(groups).toStrictEqual(["README:", "API:", "CODE_DOC:src/a.ts", "CODE_DOC:src/b.ts"]);
    expect(new Set(groups).size).toBe(groups.length);
  });

  it("scopes the window to the pinned analysis", async () => {
    const { db, queries } = makeDocsDb([]);

    await analysisRepo.loadLatestDocumentsWithContent(db, REPO_ID, "workspace-1", "analysis-1");

    expect(queries[0]?.values[2]).toBe("analysis-1");
  });
});

describe("workspaceSearchService.search", () => {
  it("returns nothing when the repo snapshot is missing", async () => {
    const db = { repo: { findUnique: async () => null } } as unknown as DbClient;

    await expect(
      workspaceSearchService.search(db, REPO_ID, "controller", "workspace-1"),
    ).resolves.toEqual([]);
  });
});

describe("analysisRepoRouter.searchWorkspace", () => {
  it("rejects a single-character query at the router boundary", async () => {
    const { createCallerFactory, createTRPCRouter } = await import("@/server/core/trpc/init");
    const caller = createCallerFactory(createTRPCRouter(analysisRepoRouter))(makeCtx() as never);

    // Asserted on the code, not just "throws": an empty `db` would reject with a
    // TypeError and make this pass even without input validation.
    await expect(caller.searchWorkspace({ repoId: REPO_ID, search: "a" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});

describe("workspaceSearchService.search pipeline", () => {
  const NODE = {
    description: "router module",
    id: "node-router",
    kind: "module",
    label: "router",
    path: "src/router.ts",
  };
  const OTHER_NODE = {
    description: "",
    id: "node-other",
    kind: "module",
    label: "unrelated",
    path: "src/other.ts",
  };
  const STRUCTURE = {
    graph: { nodes: [NODE, OTHER_NODE] },
    overview: { primaryEntrypoints: ["src/routes/router.ts", "main.ts"] },
  };
  const STRUCTURE_CONTEXT = {
    allInterestingPaths: ["src/router.ts", "src/unrelated.ts"],
  };
  const PAYLOAD = {
    metrics: {
      routeInventory: {
        httpRoutes: [
          { method: "GET", path: "/router", sourcePath: "src/router.ts" },
          { method: "POST", path: "/users", sourcePath: "src/users.ts" },
        ],
      },
    },
  };
  const DOC = {
    content: "# Router\n\nbody",
    id: "0195f000-0000-7000-8000-0000000000d1",
    type: "README",
    version: "v1",
  };

  function context() {
    return {
      getEntityContext: () => ({ structureContext: STRUCTURE_CONTEXT }),
      getStructureMap: () => STRUCTURE,
    };
  }

  function stubPipeline(contextValue: unknown = context(), payload: unknown = PAYLOAD) {
    searchMocks.getContext.mockReturnValue(contextValue);
    searchMocks.coercePayload.mockReturnValue(payload);
    searchMocks.withGraphLinks.mockReturnValue({
      sections: [
        { content: "body", graphNodeIds: ["node-router"], id: "sec-1", title: "Router" },
        { content: "x", graphNodeIds: [], id: "sec-2", title: "Other" },
        {
          content: "y",
          graphNodeIds: [],
          id: "sec-3",
          title: "router mapping",
        },
      ],
    });
  }

  function stubRepo(snapshot: unknown = { analyses: [{}] }, docs: unknown[] = [DOC]) {
    const snapshotSpy = vi
      .spyOn(analysisRepo, "getRepoSnapshot")
      .mockResolvedValue(snapshot as never);
    const docsSpy = vi
      .spyOn(analysisRepo, "loadLatestDocumentsWithContent")
      .mockResolvedValue(docs as never);

    return { docsSpy, snapshotSpy };
  }

  it("short-circuits a blank or single-character query without reading the repo", async () => {
    const { snapshotSpy } = stubRepo();

    await expect(
      workspaceSearchService.search({} as DbClient, REPO_ID, "   ", "workspace-1"),
    ).resolves.toStrictEqual([]);
    await expect(
      workspaceSearchService.search({} as DbClient, REPO_ID, "a", "workspace-1"),
    ).resolves.toStrictEqual([]);

    expect(snapshotSpy).not.toHaveBeenCalled();
    snapshotSpy.mockRestore();
  });

  it("returns nothing when the repo or the analysis payload is missing", async () => {
    const { snapshotSpy } = stubRepo(null);

    await expect(
      workspaceSearchService.search({} as DbClient, REPO_ID, "router", "workspace-1"),
    ).resolves.toStrictEqual([]);
    snapshotSpy.mockRestore();

    stubPipeline();
    const { snapshotSpy: okSpy } = stubRepo();
    searchMocks.coercePayload.mockReturnValue(null);
    await expect(
      workspaceSearchService.search({} as DbClient, REPO_ID, "router", "workspace-1"),
    ).resolves.toStrictEqual([]);
    expect(okSpy).toHaveBeenCalled();
    okSpy.mockRestore();
  });

  it("returns nothing when the structure or entity context is missing", async () => {
    stubPipeline({ getEntityContext: () => ({}), getStructureMap: () => STRUCTURE });
    const { snapshotSpy } = stubRepo();

    await expect(
      workspaceSearchService.search({} as DbClient, REPO_ID, "router", "workspace-1"),
    ).resolves.toStrictEqual([]);

    searchMocks.getContext.mockReturnValue({
      getEntityContext: () => ({ structureContext: STRUCTURE_CONTEXT }),
      getStructureMap: () => null,
    });
    await expect(
      workspaceSearchService.search({} as DbClient, REPO_ID, "router", "workspace-1"),
    ).resolves.toStrictEqual([]);
    snapshotSpy.mockRestore();
  });

  it("scores every result kind, skips non-matches and sorts by score", async () => {
    stubPipeline();
    const { docsSpy, snapshotSpy } = stubRepo();

    const results = await workspaceSearchService.search(
      {} as DbClient,
      REPO_ID,
      "router",
      "workspace-1",
      "analysis-1",
    );

    expect(snapshotSpy).toHaveBeenCalledWith(
      expect.anything(),
      REPO_ID,
      "workspace-1",
      "analysis-1",
    );
    expect(docsSpy).toHaveBeenCalledWith(expect.anything(), REPO_ID, "workspace-1", "analysis-1");
    expect(searchMocks.withGraphLinks).toHaveBeenCalledWith(
      DOC.content,
      STRUCTURE.graph,
      DOC.type,
      DOC.version,
    );

    const byId = new Map(results.map((result) => [result.id, result]));
    expect(byId.get("node:node-router")).toStrictEqual({
      description: "router module",
      docSectionId: null,
      docType: null,
      id: "node:node-router",
      kind: "node",
      label: "router",
      nodeId: "node-router",
      path: "src/router.ts",
      score: 12,
      targetView: "map",
    });
    expect(byId.get("file:src/router.ts")).toMatchObject({
      kind: "file",
      label: "router.ts",
      nodeId: "file:src/router.ts",
      score: 8,
      targetView: "code",
    });
    expect(byId.get("entrypoint:src/routes/router.ts")).toMatchObject({
      description: "Primary entrypoint",
      kind: "entrypoint",
      label: "router.ts",
      nodeId: "file:src/routes/router.ts",
      score: 13,
      targetView: "code",
    });
    expect(byId.get(`route:GET:/router:src/router.ts`)).toMatchObject({
      description: "GET route defined in src/router.ts",
      kind: "route",
      label: "GET /router",
      nodeId: "file:src/router.ts",
      score: 7,
      targetView: "code",
    });
    expect(byId.get(`${DOC.id}:sec-1`)).toMatchObject({
      description: "README section",
      docSectionId: "sec-1",
      docType: "README",
      kind: "doc-section",
      nodeId: "node-router",
      path: null,
      score: 12,
      targetView: "docs",
    });
    expect(byId.get(`${DOC.id}:sec-3`)).toMatchObject({ nodeId: null, score: 8 });

    // Non-matching node/file/entrypoint/route/section are dropped.
    expect(byId.has("node:node-other")).toBe(false);
    expect(byId.has("file:src/unrelated.ts")).toBe(false);
    expect(byId.has("entrypoint:main.ts")).toBe(false);
    expect(byId.has("route:POST:/users:src/users.ts")).toBe(false);
    expect(byId.has(`${DOC.id}:sec-2`)).toBe(false);

    const scores = results.map((result) => result.score);
    expect(scores).toStrictEqual([...scores].sort((a, b) => b - a));
  });

  it("labels an entrypoint without a slash by its own name", async () => {
    stubPipeline();
    searchMocks.coercePayload.mockReturnValue({ metrics: {} });
    searchMocks.getContext.mockReturnValue({
      getEntityContext: () => ({ structureContext: { allInterestingPaths: [] } }),
      getStructureMap: () => ({
        graph: { nodes: [] },
        overview: { primaryEntrypoints: ["router"] },
      }),
    });
    const { snapshotSpy } = stubRepo({ analyses: [{}] }, []);

    const results = await workspaceSearchService.search(
      {} as DbClient,
      REPO_ID,
      "router",
      "workspace-1",
    );

    expect(results).toStrictEqual([
      expect.objectContaining({ id: "entrypoint:router", label: "router", score: 17 }),
    ]);
    snapshotSpy.mockRestore();
  });
});

describe("workspaceSearchService.search result cap", () => {
  it("caps the deduped result list at 20 entries", async () => {
    const nodes = Array.from({ length: 25 }, (_, index) => ({
      description: "",
      id: `node-${index}`,
      kind: "module",
      label: `router${index}`,
      path: `src/router${index}.ts`,
    }));
    searchMocks.getContext.mockReturnValue({
      getEntityContext: () => ({ structureContext: { allInterestingPaths: [] } }),
      getStructureMap: () => ({ graph: { nodes }, overview: { primaryEntrypoints: [] } }),
    });
    searchMocks.coercePayload.mockReturnValue({ metrics: {} });
    const snapshotSpy = vi
      .spyOn(analysisRepo, "getRepoSnapshot")
      .mockResolvedValue({ analyses: [{}] } as never);
    vi.spyOn(analysisRepo, "loadLatestDocumentsWithContent").mockResolvedValue([]);

    const results = await workspaceSearchService.search(
      {} as DbClient,
      REPO_ID,
      "router",
      "workspace-1",
    );

    expect(results).toHaveLength(20);
    snapshotSpy.mockRestore();
  });
});
