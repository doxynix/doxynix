import { beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";

const mocks = vi.hoisted(() => ({
  apiForUser: vi.fn(),
  appLogger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  CodeOptimizer: {
    cleanForTool: vi.fn(async (c: string) => "clean:" + c),
    optimize: vi.fn(async (c: string) => "optimized:" + c),
  },
  githubBrowseService: {
    getBranches: vi.fn(),
    getFileContent: vi.fn(),
    getRepoFiles: vi.fn(),
  },
  prisma: {
    document: { findFirst: vi.fn() },
    repo: { findUnique: vi.fn() },
  },
  tool: vi.fn((def: unknown) => def),
}));

vi.mock("ai", () => ({ tool: mocks.tool }));
vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/db", () => ({ prisma: mocks.prisma }));
vi.mock("@/server/core/github/github-content", () => ({
  githubBrowseService: mocks.githubBrowseService,
}));
vi.mock("@/server/core/trpc/server", () => ({ apiForUser: mocks.apiForUser }));
vi.mock("@/server/utils/optimizers", () => ({ CodeOptimizer: mocks.CodeOptimizer }));

import { buildRepositoryToolProfile, type RepositoryToolProfile } from "./ai-tools";

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const WORKSPACE_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a6e";
const EXPLICIT_REPO_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a6f";

beforeEach(() => {
  mocks.apiForUser.mockReset();
  mocks.appLogger.error.mockReset();
  mocks.appLogger.info.mockReset();
  mocks.appLogger.warn.mockReset();
  mocks.githubBrowseService.getBranches.mockReset();
  mocks.githubBrowseService.getFileContent.mockReset();
  mocks.githubBrowseService.getRepoFiles.mockReset();
  mocks.prisma.document.findFirst.mockReset();
  mocks.prisma.repo.findUnique.mockReset();
});

function buildTools(profile: RepositoryToolProfile) {
  return buildRepositoryToolProfile(profile, USER_ID, WORKSPACE_ID, "repo-uuid", "main");
}

type ToolValue = {
  description: string;
  execute: (input: Record<string, unknown>) => Promise<unknown>;
  inputSchema: z.ZodType;
};

function getTool(toolSet: Record<string, unknown>, name: string): ToolValue {
  return toolSet[name] as ToolValue;
}

describe("ai-tools profile composition", () => {
  const profileExpectedKeys: Record<RepositoryToolProfile, string[]> = {
    architect: ["readFile", "readMultipleFiles", "searchCode"],
    file_action: ["readFile", "readMultipleFiles", "searchCode"],
    fixer: ["readFile", "readMultipleFiles"],
    github_agent: [
      "getBranches",
      "getLatestAnalysis",
      "listFiles",
      "readFile",
      "readMultipleFiles",
      "readPreviousDocument",
      "searchCode",
      "triggerRepositoryAnalysis",
    ],
    mapper: ["listFiles", "readFile", "searchCode"],
    pr_review: ["readFile", "readMultipleFiles", "searchCode"],
    writer_api: ["readFile", "readMultipleFiles", "searchCode"],
    writer_architecture: ["readFile", "readMultipleFiles", "readPreviousDocument", "searchCode"],
    writer_contributing: ["readFile", "readPreviousDocument", "searchCode"],
    writer_readme: ["readFile", "readPreviousDocument"],
  };

  for (const [profile, expected] of Object.entries(profileExpectedKeys)) {
    it(`configures correct tools for profile "${profile}"`, () => {
      const tools = buildTools(profile as RepositoryToolProfile);
      expect(Object.keys(tools).sort()).toEqual(expected.sort());
    });
  }

  it("throws for unrecognized profile key", () => {
    expect(() =>
      // @ts-expect-error -- runtime guard: unknown profile must throw; the type must keep rejecting it
      buildRepositoryToolProfile("invalid_profile", 1, WORKSPACE_ID, "repo-uuid", "main"),
    ).toThrow("is not iterable");
  });
});

describe("ai-tools input schemas", () => {
  it("validates readFile schema", () => {
    const schema = getTool(buildTools("architect"), "readFile").inputSchema;
    expect(schema.safeParse({ path: "src/index.ts" }).success).toBe(true);
    expect(schema.safeParse({ path: "src/index.ts", skeletonize: false }).success).toBe(true);
    expect(schema.safeParse({}).success).toBe(false);
  });

  it("validates readPreviousDocument docType enum", () => {
    const schema = getTool(buildTools("writer_readme"), "readPreviousDocument").inputSchema;
    expect(schema.safeParse({ docType: "README" }).success).toBe(true);
    expect(schema.safeParse({ docType: "INVALID" }).success).toBe(false);
  });

  it("validates the optional repoId on getLatestAnalysis as a uuid", () => {
    const schema = getTool(buildTools("github_agent"), "getLatestAnalysis").inputSchema;
    expect(schema.safeParse({}).success).toBe(true);
    expect(schema.safeParse({ repoId: EXPLICIT_REPO_ID }).success).toBe(true);
    expect(schema.safeParse({ repoId: "not-a-uuid" }).success).toBe(false);
  });

  it("validates listFiles accepts only an optional string prefix", () => {
    const schema = getTool(buildTools("mapper"), "listFiles").inputSchema;
    expect(schema.safeParse({}).success).toBe(true);
    expect(schema.safeParse({ prefix: "src/" }).success).toBe(true);
    expect(schema.safeParse({ prefix: 42 }).success).toBe(false);
  });

  it("bounds readMultipleFiles to between 1 and 10 paths", () => {
    const schema = getTool(buildTools("architect"), "readMultipleFiles").inputSchema;
    expect(schema.safeParse({ paths: ["a.ts"] }).success).toBe(true);
    expect(schema.safeParse({ paths: [] }).success).toBe(false);
    expect(schema.safeParse({ paths: Array.from({ length: 11 }, () => "a.ts") }).success).toBe(
      false,
    );
  });

  it("requires a search term of at least two characters", () => {
    const schema = getTool(buildTools("mapper"), "searchCode").inputSchema;
    expect(schema.safeParse({ search: "ab" }).success).toBe(true);
    expect(schema.safeParse({ search: "a" }).success).toBe(false);
  });

  it("validates triggerRepositoryAnalysis branch and optional repoId", () => {
    const schema = getTool(buildTools("github_agent"), "triggerRepositoryAnalysis").inputSchema;
    expect(schema.safeParse({}).success).toBe(true);
    expect(schema.safeParse({ branch: "dev", repoId: EXPLICIT_REPO_ID }).success).toBe(true);
    expect(schema.safeParse({ repoId: "not-a-uuid" }).success).toBe(false);
  });
});

describe("ai-tools execution logic", () => {
  describe("getBranches", () => {
    it("lists the branches of the configured repository", async () => {
      mocks.prisma.repo.findUnique.mockResolvedValue({ name: "doxynix", owner: "ivan" });
      mocks.githubBrowseService.getBranches.mockResolvedValue(["main", "dev"]);

      const result = await getTool(buildTools("github_agent"), "getBranches").execute({});

      expect(mocks.prisma.repo.findUnique).toHaveBeenCalledWith({ where: { id: "repo-uuid" } });
      expect(mocks.githubBrowseService.getBranches).toHaveBeenCalledWith(
        mocks.prisma,
        USER_ID,
        "ivan",
        "doxynix",
      );
      expect(result).toEqual(["main", "dev"]);
    });

    it("reports a missing repository instead of calling GitHub", async () => {
      mocks.prisma.repo.findUnique.mockResolvedValue(null);

      const result = await getTool(buildTools("github_agent"), "getBranches").execute({});

      expect(result).toBe("Error: Repository not found.");
      expect(mocks.githubBrowseService.getBranches).not.toHaveBeenCalled();
    });

    it("returns a readable error string when GitHub fails", async () => {
      mocks.prisma.repo.findUnique.mockResolvedValue({ name: "doxynix", owner: "ivan" });
      mocks.githubBrowseService.getBranches.mockRejectedValue(new Error("403"));

      const result = await getTool(buildTools("github_agent"), "getBranches").execute({});

      expect(result).toBe("Error fetching repository branches.");
      expect(mocks.appLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ msg: "AI Tool Failed: getBranches" }),
      );
    });

    it("takes no input", () => {
      const schema = getTool(buildTools("github_agent"), "getBranches").inputSchema;

      expect(schema.safeParse({}).success).toBe(true);
    });
  });

  describe("readFile & readMultipleFiles", () => {
    it("returns skeletonized code by default and raw code when skeletonize is false", async () => {
      mocks.githubBrowseService.getFileContent.mockResolvedValue({ content: "const x = 1;" });
      const tool = getTool(buildTools("architect"), "readFile");

      const defaultResult = (await tool.execute({ path: "src/a.ts" })) as any;
      expect(defaultResult.content).toBe("optimized:const x = 1;");
      expect(defaultResult.skeletonized).toBe(true);

      const rawResult = (await tool.execute({ path: "src/a.ts", skeletonize: false })) as any;
      expect(rawResult.content).toBe("clean:const x = 1;");
      expect(rawResult.skeletonized).toBe(false);
    });

    it("passes the user's workspace scope through to getFileContent", async () => {
      mocks.githubBrowseService.getFileContent.mockResolvedValue({ content: "const x = 1;" });
      const tool = getTool(buildTools("architect"), "readFile");

      await tool.execute({ path: "src/a.ts", skeletonize: false });

      expect(mocks.githubBrowseService.getFileContent).toHaveBeenCalledWith({
        branch: "main",
        db: expect.anything(),
        path: "src/a.ts",
        prisma: expect.anything(),
        repoId: "repo-uuid",
        userId: USER_ID,
        workspaceId: WORKSPACE_ID,
      });
    });

    it("readMultipleFiles isolates errors per file without failing the whole batch", async () => {
      mocks.githubBrowseService.getFileContent
        .mockResolvedValueOnce({ content: "file-1" })
        .mockRejectedValueOnce(new Error("File not found"));

      const tool = getTool(buildTools("architect"), "readMultipleFiles");
      const result = (await tool.execute({ paths: ["a.ts", "missing.ts"] })) as any[];

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        content: "optimized:file-1",
        path: "a.ts",
        skeletonized: true,
        success: true,
      });
      expect(result[1]).toEqual({
        content: "Error: Could not read missing.ts",
        path: "missing.ts",
        success: false,
      });
    });

    it("bounds a single readFile payload to 50k characters", async () => {
      const content = "START" + "x".repeat(60_000) + "END";
      mocks.githubBrowseService.getFileContent.mockResolvedValue({ content });

      const tool = getTool(buildTools("architect"), "readFile");
      const result = (await tool.execute({ path: "big.ts" })) as any;

      expect(result.content.length).toBe(50_000);
      expect(result.content).toContain("START");
      expect(result.content).not.toContain("END");
      expect(result.path).toBe("big.ts");
    });

    it("returns a readable error instead of throwing when readFile fails", async () => {
      mocks.githubBrowseService.getFileContent.mockRejectedValue(new Error("416 too large"));

      const tool = getTool(buildTools("architect"), "readFile");
      const result = await tool.execute({ path: "src/huge.ts" });

      expect(result).toBe("Error: Could not read file src/huge.ts. Proceed with available info.");
      expect(mocks.appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ msg: "AI Tool Failed: readFile", path: "src/huge.ts" }),
      );
    });

    it("caps readMultipleFiles at ten files and 15k characters each", async () => {
      mocks.githubBrowseService.getFileContent.mockResolvedValue({ content: "y".repeat(20_000) });

      const paths = Array.from({ length: 12 }, (_, index) => `src/file-${index}.ts`);
      const tool = getTool(buildTools("architect"), "readMultipleFiles");
      const result = (await tool.execute({ paths })) as any[];

      expect(mocks.githubBrowseService.getFileContent).toHaveBeenCalledTimes(10);
      expect(result).toHaveLength(10);
      expect(result[0].content.length).toBe(15_000);
      expect(result[9].path).toBe("src/file-9.ts");
      expect(result.every((file) => file.success === true)).toBe(true);
    });
  });

  describe("listFiles", () => {
    it("lists files and applies prefix filtering", async () => {
      mocks.prisma.repo.findUnique.mockResolvedValue({ name: "repo", owner: "acme" });
      mocks.githubBrowseService.getRepoFiles.mockResolvedValue([
        ["src/app.ts"],
        ["src/utils/math.ts"],
        ["docs/readme.md"],
      ]);

      const tool = getTool(buildTools("mapper"), "listFiles");

      const allFiles = await tool.execute({});
      expect(allFiles).toBe("src/app.ts\nsrc/utils/math.ts\ndocs/readme.md");

      const filtered = await tool.execute({ prefix: "src/utils" });
      expect(filtered).toBe("src/utils/math.ts");
    });

    it("returns a readable error when the repository row is missing", async () => {
      mocks.prisma.repo.findUnique.mockResolvedValue(null);

      const tool = getTool(buildTools("mapper"), "listFiles");
      const result = await tool.execute({});

      expect(result).toBe("Error: Repo not found");
      expect(mocks.githubBrowseService.getRepoFiles).not.toHaveBeenCalled();
    });

    it("returns a readable error instead of throwing when the tree lookup fails", async () => {
      mocks.prisma.repo.findUnique.mockResolvedValue({ name: "repo", owner: "acme" });
      mocks.githubBrowseService.getRepoFiles.mockRejectedValue(new Error("rate limited"));

      const tool = getTool(buildTools("mapper"), "listFiles");
      const result = await tool.execute({});

      expect(result).toBe("Error listing files.");
      expect(mocks.appLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ msg: "AI Tool Failed: listFiles" }),
      );
    });

    it("caps the listing at 500 paths", async () => {
      const tree = Array.from({ length: 600 }, (_, index) => [`file-${index}.ts`]);
      mocks.prisma.repo.findUnique.mockResolvedValue({ name: "repo", owner: "acme" });
      mocks.githubBrowseService.getRepoFiles.mockResolvedValue(tree);

      const tool = getTool(buildTools("mapper"), "listFiles");
      const result = (await tool.execute({})) as string;
      const lines = result.split("\n");

      expect(lines).toHaveLength(500);
      expect(lines[0]).toBe("file-0.ts");
      expect(lines.at(-1)).toBe("file-499.ts");
    });
  });

  describe("readPreviousDocument", () => {
    it("returns previous document content when found in database", async () => {
      mocks.prisma.repo.findUnique.mockResolvedValue({ id: 10 });
      mocks.prisma.document.findFirst.mockResolvedValue({
        content: "# Existing API",
        type: "API",
        version: "v1",
      });

      const tool = getTool(buildTools("writer_readme"), "readPreviousDocument");
      const result = (await tool.execute({ docType: "API" })) as any;

      expect(result.content).toBe("# Existing API");
      expect(result.type).toBe("API");
    });

    it("returns friendly note when no previous document exists (first analysis)", async () => {
      mocks.prisma.repo.findUnique.mockResolvedValue({ id: 10 });
      mocks.prisma.document.findFirst.mockResolvedValue(null);

      const tool = getTool(buildTools("writer_readme"), "readPreviousDocument");
      const result = await tool.execute({ docType: "README" });

      expect(result).toContain('No previous documentation of type "README" exists yet');
      expect(result).toContain("This is the first analysis");
    });

    it("returns a readable error when the repository row is missing", async () => {
      mocks.prisma.repo.findUnique.mockResolvedValue(null);

      const tool = getTool(buildTools("writer_readme"), "readPreviousDocument");
      const result = await tool.execute({ docType: "README" });

      expect(result).toBe("Error: Repository not found.");
      expect(mocks.prisma.document.findFirst).not.toHaveBeenCalled();
    });

    it("returns a readable error instead of throwing when the database read fails", async () => {
      mocks.prisma.repo.findUnique.mockResolvedValue({ id: 10 });
      mocks.prisma.document.findFirst.mockRejectedValue(new Error("connection reset"));

      const tool = getTool(buildTools("writer_readme"), "readPreviousDocument");
      const result = await tool.execute({ docType: "README" });

      expect(result).toBe("Error reading previous document from database.");
      expect(mocks.appLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ msg: "AI Tool Failed: readPreviousDocument" }),
      );
    });
  });

  describe("searchCode", () => {
    it("formats search results with [[path]] notation for LLM grounding", async () => {
      mocks.apiForUser.mockResolvedValue({
        analysis: {
          searchWorkspace: vi.fn().mockResolvedValue([
            {
              description: "auth helper",
              docSectionId: null,
              docType: null,
              label: "checkAuth",
              path: "src/auth.ts",
              score: 0.95,
            },
          ]),
        },
      });

      const tool = getTool(buildTools("mapper"), "searchCode");
      const result = (await tool.execute({ search: "checkAuth" })) as string;

      expect(result).toContain("[[src/auth.ts]]");
      expect(result).toContain("checkAuth: auth helper");
      // The pinned workspace, not the user's first membership: quotas and search scope follow it.
      expect(mocks.apiForUser).toHaveBeenCalledWith(USER_ID, WORKSPACE_ID);
    });

    it("tells the model how to recover when the search finds nothing", async () => {
      mocks.apiForUser.mockResolvedValue({
        analysis: { searchWorkspace: vi.fn().mockResolvedValue([]) },
      });

      const tool = getTool(buildTools("mapper"), "searchCode");
      const result = await tool.execute({ search: "missingSymbol" });

      expect(result).toContain(
        'No relevant code snippets or files found for search term "missingSymbol"',
      );
      expect(result).toContain("Try a different query.");
    });

    it("returns a readable error instead of throwing when the search fails", async () => {
      mocks.apiForUser.mockResolvedValue({
        analysis: { searchWorkspace: vi.fn().mockRejectedValue(new Error("index down")) },
      });

      const tool = getTool(buildTools("mapper"), "searchCode");
      const result = await tool.execute({ search: "checkAuth" });

      expect(result).toBe('Error: Could not perform code search for "checkAuth".');
      expect(mocks.appLogger.error).toHaveBeenCalledWith(
        expect.objectContaining({ msg: "AI Tool Failed: searchCode", search: "checkAuth" }),
      );
    });

    it("bounds the formatted search response to 1000 characters", async () => {
      const hits = Array.from({ length: 100 }, (_, index) => ({
        description: "a description long enough to overflow",
        docSectionId: null,
        docType: null,
        label: `hit-${index}`,
        path: `src/file-${index}.ts`,
        score: 0.5,
      }));
      mocks.apiForUser.mockResolvedValue({
        analysis: { searchWorkspace: vi.fn().mockResolvedValue(hits) },
      });

      const tool = getTool(buildTools("mapper"), "searchCode");
      const result = (await tool.execute({ search: "long" })) as string;

      expect(result.length).toBe(1000);
      expect(result.startsWith("- hit-0: ")).toBe(true);
    });
  });

  describe("getLatestAnalysis", () => {
    it("defaults to the profile repository using the pinned workspace client", async () => {
      const getLatest = vi.fn().mockResolvedValue({ status: "COMPLETED" });
      mocks.apiForUser.mockResolvedValue({ analysis: { getLatest } });

      const tool = getTool(buildTools("github_agent"), "getLatestAnalysis");
      const result = await tool.execute({});

      expect(result).toEqual({ status: "COMPLETED" });
      expect(mocks.apiForUser).toHaveBeenCalledWith(USER_ID, WORKSPACE_ID);
      expect(getLatest).toHaveBeenCalledWith({ repoId: "repo-uuid" });
    });

    it("honours an explicit repoId over the profile repository", async () => {
      const getLatest = vi.fn().mockResolvedValue({ status: "PENDING" });
      mocks.apiForUser.mockResolvedValue({ analysis: { getLatest } });

      const tool = getTool(buildTools("github_agent"), "getLatestAnalysis");
      await tool.execute({ repoId: EXPLICIT_REPO_ID });

      expect(getLatest).toHaveBeenCalledWith({ repoId: EXPLICIT_REPO_ID });
    });
  });

  describe("triggerRepositoryAnalysis", () => {
    it("queues the run in the pinned workspace with full-scan defaults", async () => {
      const analyze = vi.fn().mockResolvedValue({ runId: "run_1" });

      mocks.apiForUser.mockResolvedValue({ analysis: { analyze } });

      const tool = getTool(buildTools("github_agent"), "triggerRepositoryAnalysis");
      await tool.execute({});

      expect(mocks.apiForUser).toHaveBeenCalledWith(USER_ID, WORKSPACE_ID);
      expect(analyze).toHaveBeenCalledWith({
        branch: "main",
        docTypes: ["README", "API", "ARCHITECTURE", "CONTRIBUTING", "CHANGELOG"],
        files: ["**/*"],
        language: "English",
        repoId: "repo-uuid",
      });
    });

    it("targets an explicit branch and repository when supplied", async () => {
      const analyze = vi.fn().mockResolvedValue({ runId: "run_2" });
      mocks.apiForUser.mockResolvedValue({ analysis: { analyze } });

      const tool = getTool(buildTools("github_agent"), "triggerRepositoryAnalysis");
      await tool.execute({ branch: "release", repoId: EXPLICIT_REPO_ID });

      expect(analyze).toHaveBeenCalledWith(
        expect.objectContaining({ branch: "release", repoId: EXPLICIT_REPO_ID }),
      );
    });
  });
});
