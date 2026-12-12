import type { RepoId, WorkspaceId } from "@doxynix/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DbClient } from "@/server/core/db";

const mocks = vi.hoisted(() => ({
  getAnalysisPayloadForRepo: vi.fn(),
  getNodeExplain: vi.fn(),
  getRepoSnapshot: vi.fn(),
  getStructureMap: vi.fn(),
  getStructureNode: vi.fn(),
  loadDocumentsPerType: vi.fn(),
  loadLatestDocumentsWithContent: vi.fn(),
  loadRelatedFixes: vi.fn(),
  loadRelatedPrFindings: vi.fn(),
  matchDocSections: vi.fn((): unknown[] => []),
  toDetailedMetrics: vi.fn(),
  toInteractiveBriefNodePayloadInput: vi.fn(() => ({ title: "app.ts" })),
  toOverview: vi.fn(),
}));

vi.mock("../analysis.mapper", () => ({
  analysisMapper: {
    toDetailedMetrics: mocks.toDetailedMetrics,
    toInteractiveBriefNodePayloadInput: mocks.toInteractiveBriefNodePayloadInput,
    toOverview: mocks.toOverview,
  },
}));

vi.mock("../analysis.repository", () => ({
  analysisRepo: {
    getAnalysisPayloadForRepo: mocks.getAnalysisPayloadForRepo,
    getRepoSnapshot: mocks.getRepoSnapshot,
    loadLatestDocumentsWithContent: mocks.loadLatestDocumentsWithContent,
    loadRelatedFixes: mocks.loadRelatedFixes,
    loadRelatedPrFindings: mocks.loadRelatedPrFindings,
  },
  loadDocumentsPerType: mocks.loadDocumentsPerType,
}));

vi.mock("../logic/analyze-context-builder", () => ({
  createAnalyzeContextBuilder: () => ({
    getNodeExplain: mocks.getNodeExplain,
    getStructureMap: mocks.getStructureMap,
    getStructureNode: mocks.getStructureNode,
  }),
}));

vi.mock("../logic/brief", () => ({
  buildInteractiveBriefNodePayload: () => ({ title: "app.ts" }),
}));

vi.mock("../logic/doc-section-matcher", () => ({
  matchDocSections: mocks.matchDocSections,
}));

import { workspaceService } from "./workspace.service";

const ANALYSIS_ID = "0195f000-0000-7000-8000-000000000001";
const REPO_ID = "0195f000-0000-7000-8000-000000000002" as RepoId;
const WORKSPACE_ID = "0195f000-0000-7000-8000-000000000003" as WorkspaceId;

const NODE_ID = "file:src/app.ts";

const STRUCTURE_NODE = {
  breadcrumbs: [{ id: NODE_ID, label: "app.ts", path: "src/app.ts" }],
  canDrillDeeper: false,
  children: [],
  edges: [],
  inspect: { samplePaths: ["src/app.ts"] },
  node: { label: "app.ts", path: "src/app.ts", previewPaths: [] },
};

const EXPLAIN = {
  confidence: "high" as const,
  nextSuggestedPaths: [],
  relationships: {
    neighborBuckets: { graphNeighbors: [] },
    neighborPaths: [],
    recommendedActions: [],
    reviewPriority: null,
  },
  role: "service",
  sourcePaths: ["src/app.ts"],
  summary: ["Boots the app"],
  whyImportant: "Entrypoint",
};

function makeDb() {
  return {} as unknown as DbClient;
}

describe("workspaceService.getNodeContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getRepoSnapshot.mockResolvedValue({});
    mocks.getStructureMap.mockReturnValue(null);
    mocks.getStructureNode.mockReturnValue(STRUCTURE_NODE);
    mocks.getNodeExplain.mockReturnValue(EXPLAIN);
    mocks.loadLatestDocumentsWithContent.mockResolvedValue([]);
    mocks.loadRelatedFixes.mockResolvedValue([]);
    mocks.loadRelatedPrFindings.mockResolvedValue([]);
  });

  it("pins the related documents to the analysis the page is showing", async () => {
    const db = makeDb();

    await workspaceService.getNodeContext(db, REPO_ID, NODE_ID, WORKSPACE_ID, ANALYSIS_ID);

    expect(mocks.loadLatestDocumentsWithContent).toHaveBeenCalledWith(
      db,
      REPO_ID,
      WORKSPACE_ID,
      ANALYSIS_ID,
    );
  });

  it("leaves the version unset when the view is not pinned", async () => {
    const db = makeDb();

    await workspaceService.getNodeContext(db, REPO_ID, NODE_ID, WORKSPACE_ID);

    expect(mocks.loadLatestDocumentsWithContent).toHaveBeenCalledWith(
      db,
      REPO_ID,
      WORKSPACE_ID,
      undefined,
    );
  });
});

describe("workspaceService.getWorkspace", () => {
  const STRUCTURE = {
    analysisRef: { id: ANALYSIS_ID },
    graph: { edges: [], nodes: [{ id: "file:src/app.ts", path: "src/app.ts" }] },
    overview: {
      architectureStyle: "layered",
      primaryEntrypoints: ["src/app.ts"],
      primaryModules: [],
      purpose: "test",
      repositoryKind: "app",
      stack: ["TypeScript"],
    },
    selection: { defaultNodeId: "file:src/app.ts" },
  };
  const DOCUMENTS = [{ id: "doc-1", type: "README" }];
  const OVERVIEW = {
    docs: { availableCount: 1, availableTypes: ["README"], hasSwagger: false, items: DOCUMENTS },
    languages: [],
    maintenance: "active",
    mostComplexFiles: ["src/app.ts"],
    repo: {
      defaultBranch: "main",
      description: null,
      forks: 0,
      id: REPO_ID,
      language: "TypeScript",
      languageColor: "#3178c6",
      license: "MIT",
      name: "doxynix",
      openIssues: 0,
      owner: "ivan",
      ownerAvatarUrl: "",
      pushedAt: new Date("2026-01-01T00:00:00.000Z"),
      size: 1,
      stars: 1,
      topics: [],
      url: "https://github.com/ivan/doxynix",
      visibility: "public",
    },
    scores: {},
    signals: {},
    stats: {},
    topRisks: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getRepoSnapshot.mockResolvedValue({ analyses: [{ id: ANALYSIS_ID }], id: REPO_ID });
    mocks.loadDocumentsPerType.mockResolvedValue(DOCUMENTS);
    mocks.toOverview.mockReturnValue(OVERVIEW);
    mocks.getStructureMap.mockReturnValue(STRUCTURE);
  });

  it("reads one row per document kind instead of every version", async () => {
    const db = makeDb();

    await workspaceService.getWorkspace(db, REPO_ID, WORKSPACE_ID);

    expect(mocks.getRepoSnapshot).toHaveBeenCalledWith(db, REPO_ID, WORKSPACE_ID, undefined);
    expect(mocks.loadDocumentsPerType).toHaveBeenCalledWith(db, REPO_ID, WORKSPACE_ID, {
      aid: undefined,
      perType: 1,
    });
    expect(mocks.toOverview).toHaveBeenCalledWith(
      expect.objectContaining({ documents: DOCUMENTS }),
    );
  });

  it("scopes the documents to the pinned analysis and returns the composed payload", async () => {
    const db = makeDb();

    const payload = await workspaceService.getWorkspace(db, REPO_ID, WORKSPACE_ID, ANALYSIS_ID);

    expect(mocks.loadDocumentsPerType).toHaveBeenCalledWith(db, REPO_ID, WORKSPACE_ID, {
      aid: ANALYSIS_ID,
      perType: 1,
    });
    expect(payload?.repo.name).toBe("doxynix");
    expect(payload?.docs.items.map((item) => item.type)).toEqual(["README"]);
    expect(payload?.navigation.defaultNodeId).toBe("file:src/app.ts");
    expect(payload?.analysisRef).toEqual({ id: ANALYSIS_ID });
  });

  it("returns null without reading documents when the repo is missing", async () => {
    mocks.getRepoSnapshot.mockResolvedValue(null);

    await expect(
      workspaceService.getWorkspace(makeDb(), REPO_ID, WORKSPACE_ID),
    ).resolves.toBeNull();
    expect(mocks.loadDocumentsPerType).not.toHaveBeenCalled();
  });
});

describe("workspaceService.getDetailedMetrics", () => {
  it("returns null without mapping when the repo has no analysis", async () => {
    mocks.getAnalysisPayloadForRepo.mockResolvedValue(null);

    await expect(
      workspaceService.getDetailedMetrics({} as DbClient, REPO_ID, WORKSPACE_ID),
    ).resolves.toBeNull();
    expect(mocks.toDetailedMetrics).not.toHaveBeenCalled();
  });

  it("maps the analysis payload the repository read returned", async () => {
    const payload = { analysisId: ANALYSIS_ID };
    mocks.getAnalysisPayloadForRepo.mockResolvedValue(payload);
    mocks.toDetailedMetrics.mockReturnValue({ complexity: 42 });

    await expect(
      workspaceService.getDetailedMetrics({} as DbClient, REPO_ID, WORKSPACE_ID, ANALYSIS_ID),
    ).resolves.toStrictEqual({ complexity: 42 });

    expect(mocks.getAnalysisPayloadForRepo).toHaveBeenCalledWith(
      expect.anything(),
      REPO_ID,
      WORKSPACE_ID,
      ANALYSIS_ID,
    );
    expect(mocks.toDetailedMetrics).toHaveBeenCalledWith(payload);
  });
});

describe("workspaceService structure readers", () => {
  it("returns null for a missing repo in getStructureMap", async () => {
    mocks.getRepoSnapshot.mockResolvedValue(null);

    await expect(
      workspaceService.getStructureMap({} as DbClient, REPO_ID, WORKSPACE_ID),
    ).resolves.toBeNull();
    expect(mocks.getStructureMap).not.toHaveBeenCalled();
  });

  it("returns the structure map for a loaded repo", async () => {
    mocks.getRepoSnapshot.mockResolvedValue({ analyses: [] });
    mocks.getStructureMap.mockReturnValue({ graph: { nodes: [] } });

    await expect(
      workspaceService.getStructureMap({} as DbClient, REPO_ID, WORKSPACE_ID, ANALYSIS_ID),
    ).resolves.toStrictEqual({ graph: { nodes: [] } });
  });

  it("returns null for a missing repo in getStructureNode", async () => {
    mocks.getRepoSnapshot.mockResolvedValue(null);

    await expect(
      workspaceService.getStructureNode({} as DbClient, REPO_ID, NODE_ID, WORKSPACE_ID),
    ).resolves.toBeNull();
    expect(mocks.getStructureNode).not.toHaveBeenCalled();
  });

  it("returns the requested node for a loaded repo", async () => {
    mocks.getRepoSnapshot.mockResolvedValue({ analyses: [] });
    mocks.getStructureNode.mockReturnValue(STRUCTURE_NODE);

    await expect(
      workspaceService.getStructureNode({} as DbClient, REPO_ID, NODE_ID, WORKSPACE_ID),
    ).resolves.toBe(STRUCTURE_NODE);
    expect(mocks.getStructureNode).toHaveBeenCalledWith(NODE_ID);
  });
});

describe("workspaceService.getNodeContext edges", () => {
  it("returns null when the repo is missing", async () => {
    mocks.getRepoSnapshot.mockResolvedValue(null);

    await expect(
      workspaceService.getNodeContext({} as DbClient, REPO_ID, NODE_ID, WORKSPACE_ID),
    ).resolves.toBeNull();
    expect(mocks.getStructureNode).not.toHaveBeenCalled();
  });

  it("returns null when the node is unknown or has no explanation", async () => {
    mocks.getRepoSnapshot.mockResolvedValue({ analyses: [] });
    mocks.getStructureNode.mockReturnValue(null);
    mocks.getNodeExplain.mockReturnValue(EXPLAIN);

    await expect(
      workspaceService.getNodeContext({} as DbClient, REPO_ID, NODE_ID, WORKSPACE_ID),
    ).resolves.toBeNull();

    mocks.getStructureNode.mockReturnValue(STRUCTURE_NODE);
    mocks.getNodeExplain.mockReturnValue(null);

    await expect(
      workspaceService.getNodeContext({} as DbClient, REPO_ID, NODE_ID, WORKSPACE_ID),
    ).resolves.toBeNull();
    expect(mocks.loadRelatedPrFindings).not.toHaveBeenCalled();
  });

  it("normalises and de-duplicates the related files, then loads findings and fixes", async () => {
    const node = {
      ...STRUCTURE_NODE,
      inspect: { samplePaths: ["src/app.ts"] },
      node: { ...STRUCTURE_NODE.node, previewPaths: ["src\\app.ts", "src/app.ts"] },
    };
    const explain = { ...EXPLAIN, sourcePaths: ["lib/x.ts", "src/app.ts"] };
    const findings = [{ prAnalysisId: "pa-1" }, { prAnalysisId: "pa-1" }];
    mocks.getRepoSnapshot.mockResolvedValue({ analyses: [] });
    mocks.getStructureNode.mockReturnValue(node);
    mocks.getNodeExplain.mockReturnValue(explain);
    mocks.getStructureMap.mockReturnValue({ graph: { nodes: [] } });
    mocks.loadRelatedPrFindings.mockResolvedValue(findings);
    mocks.loadRelatedFixes.mockResolvedValue([{ id: "fix-1" }]);
    mocks.loadLatestDocumentsWithContent.mockResolvedValue([]);
    mocks.matchDocSections.mockReturnValue([{ id: "section-1" }]);

    const result = await workspaceService.getNodeContext(
      {} as DbClient,
      REPO_ID,
      NODE_ID,
      WORKSPACE_ID,
      ANALYSIS_ID,
    );

    expect(result?.related.files).toStrictEqual(["src/app.ts", "lib/x.ts"]);
    expect(mocks.loadRelatedPrFindings).toHaveBeenCalledWith(
      expect.anything(),
      REPO_ID,
      WORKSPACE_ID,
      ["src/app.ts", "lib/x.ts"],
    );
    expect(mocks.loadRelatedFixes).toHaveBeenCalledWith(
      expect.anything(),
      ["pa-1", "pa-1"],
      WORKSPACE_ID,
    );
    expect(mocks.matchDocSections).toHaveBeenCalledWith({
      docs: [],
      graph: { nodes: [] },
      nodeId: NODE_ID,
      nodeLabel: "app.ts",
      relatedFiles: ["src/app.ts", "lib/x.ts"],
    });
    expect(mocks.toInteractiveBriefNodePayloadInput).toHaveBeenCalledWith({
      explain,
      structureNode: node,
    });
    expect(result?.related).toStrictEqual({
      docs: [{ id: "section-1" }],
      files: ["src/app.ts", "lib/x.ts"],
      findings,
      fixes: [{ id: "fix-1" }],
    });
  });
});

describe("workspaceService.getWorkspace edges", () => {
  const OVERVIEW = {
    docs: { availableCount: 0, availableTypes: [], hasSwagger: false, items: [] },
    languages: [],
    maintenance: "active",
    mostComplexFiles: [],
    repo: {
      defaultBranch: "main",
      description: null,
      forks: 0,
      id: REPO_ID,
      language: "TypeScript",
      languageColor: "#3178c6",
      license: "MIT",
      name: "doxynix",
      openIssues: 0,
      owner: "ivan",
      ownerAvatarUrl: "",
      pushedAt: new Date("2026-01-01T00:00:00.000Z"),
      size: 1,
      stars: 1,
      topics: [],
      url: "https://github.com/ivan/doxynix",
      visibility: "public",
    },
    scores: {},
    signals: {},
    stats: {},
    topRisks: [],
  };
  const STRUCTURE = {
    analysisRef: null,
    graph: { edges: [], nodes: [] },
    overview: {
      architectureStyle: "layered",
      primaryEntrypoints: [],
      primaryModules: [],
      purpose: "test",
      repositoryKind: "app",
      stack: [],
    },
    selection: { defaultNodeId: null },
  };

  it("returns null when the repo is missing", async () => {
    mocks.getRepoSnapshot.mockResolvedValue(null);

    await expect(
      workspaceService.getWorkspace({} as DbClient, REPO_ID, WORKSPACE_ID),
    ).resolves.toBeNull();
    expect(mocks.loadDocumentsPerType).not.toHaveBeenCalled();
  });

  it("reads one document per type for the pinned analysis", async () => {
    mocks.getRepoSnapshot.mockResolvedValue({ analyses: [], documents: [] });
    mocks.loadDocumentsPerType.mockResolvedValue([]);
    mocks.toOverview.mockReturnValue(OVERVIEW);
    mocks.getStructureMap.mockReturnValue(STRUCTURE);

    await workspaceService.getWorkspace({} as DbClient, REPO_ID, WORKSPACE_ID, ANALYSIS_ID);

    expect(mocks.loadDocumentsPerType).toHaveBeenCalledWith(
      expect.anything(),
      REPO_ID,
      WORKSPACE_ID,
      { aid: ANALYSIS_ID, perType: 1 },
    );
  });

  it("returns null when the overview or the structure is unavailable", async () => {
    mocks.getRepoSnapshot.mockResolvedValue({ analyses: [], documents: [] });
    mocks.loadDocumentsPerType.mockResolvedValue([]);
    mocks.getStructureMap.mockReturnValue(STRUCTURE);
    mocks.toOverview.mockReturnValue(null);

    await expect(
      workspaceService.getWorkspace({} as DbClient, REPO_ID, WORKSPACE_ID),
    ).resolves.toBeNull();

    mocks.toOverview.mockReturnValue(OVERVIEW);
    mocks.getStructureMap.mockReturnValue(null);

    await expect(
      workspaceService.getWorkspace({} as DbClient, REPO_ID, WORKSPACE_ID),
    ).resolves.toBeNull();
  });
});
