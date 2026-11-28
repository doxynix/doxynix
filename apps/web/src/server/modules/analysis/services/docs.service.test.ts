import { MessageCode } from "@doxynix/shared";
import { describe, expect, it, vi } from "vitest";

const { cacheMock, highlightMock } = vi.hoisted(() => ({
  cacheMock: vi.fn((fn: () => unknown) => fn),
  highlightMock: vi.fn(async () => ({ html: "" })),
}));

vi.mock("next/cache", () => ({ unstable_cache: cacheMock }));
vi.mock("@/shared/lib/shiki", () => ({ highlightCode: highlightMock }));
// The real pipeline loads every Shiki grammar, which costs seconds per call in a unit test.
vi.mock("@/server/modules/analysis/services/markdown-to-html", () => ({
  markdownToHtml: vi.fn(async () => "<p>rendered</p>"),
}));

import type { DbClient } from "@/server/core/db";
import { REDIS_CONFIG } from "@/server/utils/redis";

import { analysisRepo } from "../analysis.repository";
import { DocumentFormatter } from "../logic/section-graph-linker";
import { markdownToHtml } from "../services/markdown-to-html";
import {
  docsService,
  GetWithGraphLinksInput,
  GetWithGraphLinksOutput,
  PinAuditToDocsOutput,
} from "./docs.service";

const ANALYSIS_ID = "0195f000-0000-7000-8000-000000000001";
const REPO_ID = "0195f000-0000-7000-8000-000000000002";

const INPUT = { analysisId: ANALYSIS_ID, docType: "README" as const, repoId: REPO_ID };

const EXPECTED_SELECT = ["content", "createdAt", "id", "path", "type", "updatedAt", "version"];

const CONTENT =
  "# doxynix\n\nBootstrapped by file app.ts which mounts the router.\n\n## API\n\nRoutes live here.\n";

const GRAPH = { nodes: [{ id: "file:src/app.ts", label: "app.ts" }] };

type RowBuilder = (keys: string[]) => Record<string, unknown>;

function makeDb(rowByKey: RowBuilder) {
  const captured: {
    analysisQueried: boolean;
    analysisSelect?: unknown;
    documentSelect?: unknown;
    documentWhere?: Record<string, unknown>;
    repoSelect?: unknown;
  } = { analysisQueried: false };

  const db = {
    analysis: {
      findUnique: (args: { select?: unknown }) => {
        captured.analysisQueried = true;
        captured.analysisSelect = args.select;
        return {
          metricsJson: null,
          resultJson: { dependencyGraph: GRAPH },
        };
      },
    },
    document: {
      findFirst: (args: { select?: unknown; where?: Record<string, unknown> }) => {
        captured.documentSelect = args.select;
        captured.documentWhere = args.where;
        const keys = Object.keys(args.select ?? {});
        return rowByKey(keys);
      },
    },
    repo: {
      findUnique: (args: { select?: unknown }) => {
        captured.repoSelect = args.select;
        return {
          analyses: [{ id: ANALYSIS_ID }],
          defaultBranch: "main",
          id: REPO_ID,
          name: "doxynix",
          owner: "doxynix-org",
          url: "https://github.com/doxynix-org/doxynix",
        };
      },
    },
  } as unknown as DbClient;

  return { captured, db };
}

const makeRow: RowBuilder = (keys) => {
  const values: Record<string, unknown> = {
    content: CONTENT,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    id: "0195f000-0000-7000-8000-000000000003",
    path: "README.md",
    type: "README",
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    version: "abc123",
  };

  return Object.fromEntries(keys.map((key) => [key, values[key]]));
};

describe("docsService.getWithGraphLinks", () => {
  it("selects exactly the seven columns the endpoint documents", async () => {
    const { captured, db } = makeDb(makeRow);

    await docsService.getWithGraphLinks(db, INPUT, "workspace-1");

    expect(Object.keys(captured.documentSelect as Record<string, unknown>)).toStrictEqual(
      EXPECTED_SELECT,
    );
  });

  it("does not query the analysis row, because no column ever held a dependency graph", async () => {
    const { captured, db } = makeDb(makeRow);

    await docsService.getWithGraphLinks(db, INPUT, "workspace-1");

    // `dependencyGraph` is computed per analysis but never written to `resultJson`/`metricsJson`, so reading it back could only yield `undefined`; asserting the query is not made is the honest contract.
    expect(captured.analysisSelect).toBeUndefined();
    expect(captured.analysisQueried).toBe(false);
  });

  it("hands the formatter a complete content string and version", async () => {
    const { db } = makeDb(makeRow);

    const result = await docsService.getWithGraphLinks(db, INPUT, "workspace-1");

    expect(result.content).toBe(CONTENT);
    expect(result.version).toBe("abc123");
    expect(result.sections).toStrictEqual(
      DocumentFormatter.withGraphLinks(CONTENT, null, INPUT.docType, "abc123").sections,
    );
    expect(result.sections.length).toBeGreaterThan(0);
  });

  it("emits every selected field with a defined value, plus sections", async () => {
    const { db } = makeDb(makeRow);

    const result = await docsService.getWithGraphLinks(db, INPUT, "workspace-1");

    expect(Object.keys(result).sort()).toStrictEqual([...EXPECTED_SELECT, "sections"].sort());
    for (const key of EXPECTED_SELECT) {
      expect(result[key as keyof typeof result]).toBeDefined();
    }
  });

  it("produces no graph links, because this endpoint has no graph to link against", async () => {
    const { db } = makeDb(makeRow);

    const result = await docsService.getWithGraphLinks(db, INPUT, "workspace-1");

    // `withGraphLinks` accepts `null` and guards on `graph?.nodes`; the two endpoints that DO link are covered by `section-graph-linker.test.ts`.
    for (const section of result.sections) {
      expect(section.graphNodeIds).toStrictEqual([]);
    }
  });

  it("returns the document id but no longer leaks repoId / analysisId", async () => {
    const { db } = makeDb(makeRow);

    const result = await docsService.getWithGraphLinks(db, INPUT, "workspace-1");

    expect(result.id).toBeDefined();
    for (const key of ["analysisId", "repoId"]) {
      expect(Object.hasOwn(result, key)).toBe(false);
    }
  });

  it("keeps a null document path rather than dropping the key", async () => {
    const { db } = makeDb((keys) => ({ ...makeRow(keys), path: null }));

    const result = await docsService.getWithGraphLinks(db, INPUT, "workspace-1");

    expect(result.path).toBeNull();
    expect(Object.hasOwn(result, "path")).toBe(true);
  });
});

describe("docsService.getAvailableDocs", () => {
  type Query = { sql: string; values: readonly unknown[] };

  const DOC_ROW = {
    analysisId: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    id: "0195f000-0000-7000-8000-000000000031",
    path: null,
    type: "README" as const,
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    version: "abc123",
  };

  function makeDocsDb(rows: unknown[], target: unknown = null) {
    const queries: Query[] = [];
    const db = {
      $queryRawTyped: async (query: Query) => {
        queries.push(query);
        return rows;
      },
      analysis: { findFirst: async () => target },
      repo: {
        findUnique: async () => ({
          analyses: [{ id: ANALYSIS_ID, metricsJson: null, resultJson: null }],
        }),
      },
    } as unknown as DbClient;

    return { db, queries };
  }

  it("lists one row per document kind, capped per kind rather than per repo", async () => {
    const { db, queries } = makeDocsDb([
      DOC_ROW,
      { ...DOC_ROW, id: "0195f000-0000-7000-8000-000000000032", type: "API" },
      {
        ...DOC_ROW,
        id: "0195f000-0000-7000-8000-000000000033",
        path: "src/a.ts",
        type: "CODE_DOC",
      },
      {
        ...DOC_ROW,
        id: "0195f000-0000-7000-8000-000000000034",
        path: "src/b.ts",
        type: "CODE_DOC",
      },
    ]);

    const docs = await docsService.getAvailableDocs(db, REPO_ID, "workspace-1");

    expect(queries[0]?.values).toStrictEqual([REPO_ID, "workspace-1", null, 1]);
    expect(docs.map((doc) => [doc.type, doc.path])).toStrictEqual([
      ["README", null],
      ["API", null],
      ["CODE_DOC", "src/a.ts"],
      ["CODE_DOC", "src/b.ts"],
    ]);
  });

  it("keeps the payload scoped to the pinned analysis", async () => {
    const { db, queries } = makeDocsDb([DOC_ROW], {
      id: ANALYSIS_ID,
      metricsJson: null,
      resultJson: null,
    });

    await docsService.getAvailableDocs(db, REPO_ID, "workspace-1", ANALYSIS_ID);

    expect(queries[0]?.values[2]).toBe(ANALYSIS_ID);
  });
});

describe("docsService.getDocumentContent", () => {
  // `getDocumentContent` runs no `select` on the document, so the fake must return the whole row.
  const fullRow: RowBuilder = () => makeRow(EXPECTED_SELECT);

  it("reads a narrow repo ref instead of the whole snapshot", async () => {
    const { captured, db } = makeDb(fullRow);
    const snapshotSpy = vi.spyOn(analysisRepo, "getRepoSnapshot");

    await docsService.getDocumentContent(db, REPO_ID, "README", "workspace-1", ANALYSIS_ID);

    expect(snapshotSpy).not.toHaveBeenCalled();
    snapshotSpy.mockRestore();

    const select = captured.repoSelect as Record<string, unknown>;
    expect(Object.keys(select).sort()).toStrictEqual([
      "analyses",
      "defaultBranch",
      "id",
      "name",
      "owner",
      "url",
    ]);
    expect(select).not.toHaveProperty("resultJson");
    expect(select).not.toHaveProperty("metricsJson");
    expect((select.analyses as { select?: unknown }).select).toStrictEqual({ id: true });
    expect(vi.mocked(markdownToHtml)).toHaveBeenCalledWith({
      content: CONTENT,
      name: "doxynix",
      owner: "doxynix-org",
    });
  });

  it("still pins the document lookup to the selected analysis", async () => {
    const { captured, db } = makeDb(fullRow);

    const result = await docsService.getDocumentContent(
      db,
      REPO_ID,
      "README",
      "workspace-1",
      ANALYSIS_ID,
    );

    expect(captured.documentWhere?.analysis).toStrictEqual({ id: ANALYSIS_ID });
    expect(captured.documentWhere).not.toHaveProperty("path");
    expect(result.id).toBe("0195f000-0000-7000-8000-000000000003");
  });

  it("throws REPO_NOT_FOUND when the repo is missing", async () => {
    const db = { repo: { findUnique: async () => null } } as unknown as DbClient;

    await expect(
      docsService.getDocumentContent(db, REPO_ID, "README", "workspace-1", ANALYSIS_ID),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.REPO_NOT_FOUND,
      publicMessage: "Repository not found",
    });
  });
});

describe("docsService.pinAuditToDocs", () => {
  const COMMIT_SHA = "deadbeef";
  const AUDIT_PATH = "src/app.ts";

  // The blob `analyze-file.task.ts` writes: the preview plus top-level ref keys.
  function makeRedis(overrides: Record<string, unknown> = {}) {
    return {
      get: async () => ({
        action: "quick-file-audit",
        analysisId: ANALYSIS_ID,
        analysisRef: null,
        commitSha: COMMIT_SHA,
        confidence: "high",
        consistency: "matched",
        consistencyNote: null,
        content: "# app.ts\n\nExports the router.\n",
        contextDiagnostics: {},
        contextMeta: {},
        path: AUDIT_PATH,
        summary: "s",
        title: "t",
        ...overrides,
      }),
    } as unknown as Parameters<typeof docsService.pinAuditToDocs>[1];
  }

  function makePinDb(created: { analysis?: unknown } = {}) {
    const captured: { createData?: Record<string, unknown> } = {};
    const db = {
      analysis: { findFirst: async () => ({ id: ANALYSIS_ID }) },
      document: {
        create: async (args: { data: Record<string, unknown> }) => {
          captured.createData = args.data;
          return { id: "0195f000-0000-7000-8000-000000000004" };
        },
      },
      repo: { findUnique: async () => ({ id: REPO_ID }) },
    } as unknown as DbClient;
    return { captured, created, db };
  }

  it("records the commit sha as the version and links the document to its analysis", async () => {
    const { captured, db } = makePinDb();

    await docsService.pinAuditToDocs(
      db,
      makeRedis(),
      "user-1",
      {
        path: AUDIT_PATH,
        repoId: REPO_ID,
      },
      "workspace-1",
    );

    expect(captured.createData?.version).toBe(COMMIT_SHA);
    expect(captured.createData?.analysis).toStrictEqual({ connect: { id: ANALYSIS_ID } });
  });

  it("falls back to a manual version when the cached audit carries no analysis ref", async () => {
    const { captured, db } = makePinDb();

    await docsService.pinAuditToDocs(
      db,
      makeRedis({ analysisId: undefined, commitSha: undefined }),
      "user-1",
      { path: AUDIT_PATH, repoId: REPO_ID },
      "workspace-1",
    );

    expect(captured.createData?.version).toBe("manual");
    expect(captured.createData?.analysis).toBeUndefined();
  });

  it("still links the analysis when only the commit sha is missing", async () => {
    const { captured, db } = makePinDb();

    await docsService.pinAuditToDocs(
      db,
      makeRedis({ commitSha: undefined }),
      "user-1",
      {
        path: AUDIT_PATH,
        repoId: REPO_ID,
      },
      "workspace-1",
    );

    expect(captured.createData?.version).toBe("manual");
    expect(captured.createData?.analysis).toStrictEqual({ connect: { id: ANALYSIS_ID } });
  });

  it("reads the analysis and the repo concurrently", async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    async function gated(name: string, value: unknown) {
      order.push(name);
      if (order.length === 2) {
        release();
      }
      await gate;
      return value;
    }

    const formatted = await docsService.pinAuditToDocs(
      {
        analysis: { findFirst: () => gated("analysis", { id: ANALYSIS_ID }) },
        document: { create: async () => ({ id: "0195f000-0000-7000-8000-000000000004" }) },
        repo: { findUnique: () => gated("repo", { id: REPO_ID }) },
      } as unknown as DbClient,
      makeRedis(),
      "user-1",
      { path: AUDIT_PATH, repoId: REPO_ID },
      "workspace-1",
    );

    // The gate opens only once both reads are in flight, so a sequential body would hang.
    expect(order.sort()).toEqual(["analysis", "repo"]);
    expect(formatted.documentId).toBe("0195f000-0000-7000-8000-000000000004");
  });
});

describe("docsService exported schemas", () => {
  it("accepts the wire shape and rejects a non-uuid analysis id", () => {
    expect(GetWithGraphLinksInput.safeParse(INPUT).success).toBe(true);
    expect(GetWithGraphLinksInput.safeParse({ ...INPUT, analysisId: "not-a-uuid" }).success).toBe(
      false,
    );
  });

  it("parses a full output without stripping the documented fields", () => {
    const output = GetWithGraphLinksOutput.parse({
      content: "c",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      id: ANALYSIS_ID,
      path: null,
      sections: [{ content: "s", graphNodeIds: ["n"], id: "sec", title: "T" }],
      type: "README",
      updatedAt: new Date("2026-01-02T00:00:00Z"),
      version: "v1",
    });

    expect(output.id).toBe(ANALYSIS_ID);
    expect(output.sections[0]).toStrictEqual({
      content: "s",
      graphNodeIds: ["n"],
      id: "sec",
      title: "T",
    });
    expect(PinAuditToDocsOutput.parse({ documentId: ANALYSIS_ID }).documentId).toBe(ANALYSIS_ID);
  });
});

describe("docsService.getAvailableDocs missing repo", () => {
  it("returns an empty list instead of throwing when the repo is gone", async () => {
    const db = {} as unknown as DbClient;
    const spy = vi.spyOn(analysisRepo, "getRepoDocsPayload").mockResolvedValueOnce(null);

    await expect(docsService.getAvailableDocs(db, REPO_ID, "workspace-1")).resolves.toStrictEqual(
      [],
    );
    spy.mockRestore();
  });
});

describe("docsService.getDocumentContent path and cache", () => {
  it("looks a document up by path without pinning an analysis", async () => {
    const { captured, db } = makeDb(() => makeRow(EXPECTED_SELECT));

    await docsService.getDocumentContent(
      db,
      REPO_ID,
      "README",
      "workspace-1",
      ANALYSIS_ID,
      "docs/README.md",
    );

    expect(captured.documentWhere).toStrictEqual({
      path: "docs/README.md",
      repo: { id: REPO_ID, workspaceId: "workspace-1" },
      type: "README",
    });
  });

  it("caches the rendered html by document id with a docs tag", async () => {
    const { db } = makeDb(() => makeRow(EXPECTED_SELECT));

    const result = await docsService.getDocumentContent(db, REPO_ID, "README", "workspace-1");

    const docId = result.id;
    expect(cacheMock).toHaveBeenCalledWith(expect.any(Function), [`doc-html-${docId}`], {
      revalidate: false,
      tags: ["docs", docId],
    });
    expect(result.html).toBe("<p>rendered</p>");
    expect(result.raw).toBe(CONTENT);
  });

  it("answers DOCUMENT_NOT_FOUND when the row is missing", async () => {
    const { db } = makeDb(() => null as never);

    await expect(
      docsService.getDocumentContent(db, REPO_ID, "README", "workspace-1"),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.DOCUMENT_NOT_FOUND,
      publicMessage: "Document not found",
    });
  });
});

describe("docsService.getWithGraphLinks request shape", () => {
  it("selects the seven columns and scopes the lookup to the repo and analysis", async () => {
    const { captured, db } = makeDb((keys) => makeRow(keys));

    await docsService.getWithGraphLinks(db, INPUT, "workspace-1");

    expect(captured.documentSelect).toStrictEqual({
      content: true,
      createdAt: true,
      id: true,
      path: true,
      type: true,
      updatedAt: true,
      version: true,
    });
    expect(captured.documentWhere).toStrictEqual({
      analysisId: ANALYSIS_ID,
      repo: { id: REPO_ID, workspaceId: "workspace-1" },
      type: "README",
    });
  });

  it("answers DOCUMENT_NOT_FOUND for a missing document", async () => {
    const { db } = makeDb(() => null as never);

    await expect(docsService.getWithGraphLinks(db, INPUT, "workspace-1")).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.DOCUMENT_NOT_FOUND,
      publicMessage: "Document not found",
    });
  });
});

describe("docsService.highlightFile", () => {
  it("lowercases the extension and asks the highlighter for that language", async () => {
    highlightMock.mockResolvedValue({ html: "<pre>code</pre>" });

    await expect(docsService.highlightFile("const a = 1;", "src/A.TS")).resolves.toStrictEqual({
      html: { html: "<pre>code</pre>" },
    });
    expect(highlightMock).toHaveBeenCalledWith("const a = 1;", "ts");
  });

  it("falls back to plain text when the file has no extension", async () => {
    highlightMock.mockResolvedValue({ html: "" });

    await docsService.highlightFile("#!/bin/sh", "Dockerfile");

    expect(highlightMock).toHaveBeenCalledWith("#!/bin/sh", "txt");
  });
});

describe("docsService.pinAuditToDocs guards", () => {
  function redisWith(value: unknown) {
    return { get: vi.fn().mockResolvedValue(value) } as unknown as Parameters<
      typeof docsService.pinAuditToDocs
    >[1];
  }

  function pinDb(repo: unknown = { id: REPO_ID }, analysis: unknown = { id: ANALYSIS_ID }) {
    const analysisFindFirst = vi.fn().mockResolvedValue(analysis);
    const create = vi.fn().mockResolvedValue({ id: "doc-1" });
    const findUnique = vi.fn().mockResolvedValue(repo);

    return {
      analysisFindFirst,
      create,
      db: {
        analysis: { findFirst: analysisFindFirst },
        document: { create },
        repo: { findUnique },
      } as unknown as DbClient,
      findUnique,
    };
  }

  it("answers AUDIT_RESULT_EXPIRED when the cached blob is gone", async () => {
    const { db } = pinDb();

    await expect(
      docsService.pinAuditToDocs(
        db,
        redisWith(null),
        "user-1",
        { path: "src/app.ts", repoId: REPO_ID },
        "workspace-1",
      ),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.AUDIT_RESULT_EXPIRED,
      publicMessage: "Audit result expired or not found. Please run audit again.",
    });
  });

  it("answers REPO_NOT_FOUND when the repo row is missing", async () => {
    const { db } = pinDb(null);

    await expect(
      docsService.pinAuditToDocs(
        db,
        redisWith({ analysisId: ANALYSIS_ID, commitSha: "sha", content: "# doc" }),
        "user-1",
        { path: "src/app.ts", repoId: REPO_ID },
        "workspace-1",
      ),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      messageCode: MessageCode.REPO_NOT_FOUND,
      publicMessage: "Repository not found",
    });
  });

  it("reads the cached audit by the quick-file-audit key and writes the full row", async () => {
    const { analysisFindFirst, create, db, findUnique } = pinDb();
    const get = vi.fn().mockResolvedValue({
      analysisId: ANALYSIS_ID,
      commitSha: "sha-1",
      content: "# doc",
    });
    const redis = { get } as unknown as Parameters<typeof docsService.pinAuditToDocs>[1];

    await expect(
      docsService.pinAuditToDocs(
        db,
        redis,
        "user-1",
        { path: "src/app.ts", repoId: REPO_ID },
        "workspace-1",
      ),
    ).resolves.toStrictEqual({ documentId: "doc-1" });

    expect(get).toHaveBeenCalledWith(
      REDIS_CONFIG.keys.fileAction("user-1", "src/app.ts", "quick-file-audit"),
    );
    expect(analysisFindFirst).toHaveBeenCalledWith({
      select: { id: true },
      where: { id: ANALYSIS_ID, repo: { workspaceId: "workspace-1" } },
    });
    expect(findUnique).toHaveBeenCalledWith({
      select: { id: true },
      where: { id: REPO_ID, workspaceId: "workspace-1" },
    });
    expect(create).toHaveBeenCalledWith({
      data: {
        analysis: { connect: { id: ANALYSIS_ID } },
        content: "# doc",
        path: "src/app.ts",
        repo: { connect: { id: REPO_ID } },
        type: "CODE_DOC",
        version: "sha-1",
      },
      select: { id: true },
    });
  });

  it("skips the analysis read when the cached blob carries no ref", async () => {
    const { analysisFindFirst, create, db } = pinDb();

    await docsService.pinAuditToDocs(
      db,
      redisWith({ commitSha: "sha-1", content: "# doc" }),
      "user-1",
      { path: "src/app.ts", repoId: REPO_ID },
      "workspace-1",
    );

    expect(analysisFindFirst).not.toHaveBeenCalled();
    expect(create.mock.calls[0]?.[0].data).toStrictEqual({
      content: "# doc",
      path: "src/app.ts",
      repo: { connect: { id: REPO_ID } },
      type: "CODE_DOC",
      version: "sha-1",
    });
  });
});
