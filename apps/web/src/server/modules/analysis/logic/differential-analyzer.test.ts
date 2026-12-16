// secretlint-disable

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), flush: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock("@/server/utils/call", () => ({ callWithFallback: vi.fn() }));

vi.mock("@/server/core/ai/ai-constants", () => ({
  getActiveModels: vi.fn(async () => ({
    POWERFUL: [{ id: "powerful-model", provider: "google" }],
  })),
}));

vi.mock("@/server/domain/ai/ai-tools", () => ({ buildRepositoryToolProfile: vi.fn(() => ({})) }));

vi.mock("../ai/prompts-refactored", () => ({
  buildPrReviewSystemPrompt: vi.fn(() => "system-prompt"),
  buildPrReviewUserPrompt: vi.fn(() => "user-prompt"),
}));

vi.mock("../analysis.schemas", () => ({ PrAiReviewOutputSchema: {} }));

vi.mock("./git-diff-parser", async (importOriginal) => {
  const actual = await importOriginal<typeof gitDiffParserModule>();
  return { ...actual, extractAddedLinesFromPatch: vi.fn(actual.extractAddedLinesFromPatch) };
});

vi.mock("./diff-node-mapper", async (importOriginal) => {
  const actual = await importOriginal<typeof diffNodeMapperModule>();
  return { ...actual, mapAddedLinesToNodes: vi.fn(actual.mapAddedLinesToNodes) };
});

vi.mock("../engine/extractors/security-signals", async (importOriginal) => {
  const actual = await importOriginal<typeof securitySignalsModule>();
  return { ...actual, collectAstSecurityFindings: vi.fn(actual.collectAstSecurityFindings) };
});

import { appLogger } from "@/server/core/app-logger";
import { buildRepositoryToolProfile } from "@/server/domain/ai/ai-tools";
import { callWithFallback } from "@/server/utils/call";

import { buildPrReviewSystemPrompt, buildPrReviewUserPrompt } from "../ai/prompts-refactored";
import type * as securitySignalsModule from "../engine/extractors/security-signals";
import { collectAstSecurityFindings } from "../engine/extractors/security-signals";
import type * as diffNodeMapperModule from "./diff-node-mapper";
import { mapAddedLinesToNodes } from "./diff-node-mapper";
import { DifferentialAnalyzer } from "./differential-analyzer";
import type * as gitDiffParserModule from "./git-diff-parser";
import { extractAddedLinesFromPatch } from "./git-diff-parser";
import type { PRAnalysisConfig } from "./pr.types";

// Assembled at runtime so the fixture never looks like a real credential to secret scanners.
const STRIPE_LIVE_KEY = ["sk", "live", "a".repeat(24)].join("_");

const SECRET_PATCH = `--- a/src/auth.ts
+++ b/src/auth.ts
@@ -10,0 +11,4 @@
+const stripe = "${STRIPE_LIVE_KEY}";
+const node = eval("1 + 1");
+db.execute("SELECT * FROM users");
+// TODO: replace
`;

const RATIO_PATCH = `--- a/src/refactor.ts
+++ b/src/refactor.ts
@@ -1,0 +1,3 @@
+first
+second
+third
`;

const AST_SINK_PATCH = `--- a/src/sink.ts
+++ b/src/sink.ts
@@ -1,1 +1,2 @@
 const a = 1;
+eval(userInput);
`;

const AST_PREEXISTING_PATCH = `--- a/src/sink.ts
+++ b/src/sink.ts
@@ -1,2 +1,3 @@
 eval(existing);
 const a = 1;
+eval(added);
`;

const makeConfig = (overrides: Partial<PRAnalysisConfig> = {}): PRAnalysisConfig => ({
  ciSkip: false,
  commentStyle: "DETAILED",
  enabled: true,
  excludePatterns: [],
  focusAreas: [],
  tokenBudget: 40_000,
  ...overrides,
});

const makeDiffInfo = (
  changedFiles: Array<{
    additions?: number;
    deletions?: number;
    filename: string;
    patch?: string;
  }>,
): Parameters<DifferentialAnalyzer["analyzePRDiff"]>[0] => ({
  baseSha: "base-sha",
  changedFiles: changedFiles.map((file) => ({ additions: 0, deletions: 0, ...file })),
  headSha: "head-sha",
  owner: "acme",
  prNumber: 42,
  repoName: "demo",
});

const USER_ID = "0195a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d";
const PR_METADATA = {
  branch: "main",
  repoId: "repo-1",
  userId: USER_ID,
  workspaceId: "workspace-1",
};

describe("DifferentialAnalyzer.analyzePRDiff", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(callWithFallback).mockResolvedValue({ findings: [], summary: "" });
  });

  it("returns an empty result when no relevant files are present", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig());

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([{ additions: 2000, deletions: 0, filename: "src/big.ts" }]),
      "{}",
      PR_METADATA,
    );

    expect(result).toMatchObject({
      analyzedLines: 0,
      changedFiles: 0,
      findings: [],
      riskScore: 0,
      summary: "",
    });
    expect(callWithFallback).not.toHaveBeenCalled();
    expect(appLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({ msg: "pr_no_relevant_files", prNumber: 42 }),
    );
    expect(result.totalDuration).toBeLessThan(60_000);
  });

  it("filters files by excludePatterns and a >1000-line limit", async () => {
    const analyzer = new DifferentialAnalyzer(
      makeConfig({ excludePatterns: ["**/node_modules/**"] }),
    );

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([
        { additions: 10, deletions: 2, filename: "src/keep.ts" },
        { additions: 1, deletions: 0, filename: "node_modules/pkg/x.ts", patch: SECRET_PATCH },
        { additions: 1500, deletions: 0, filename: "src/big.ts" },
      ]),
      "{}",
      PR_METADATA,
    );

    expect(result.changedFiles).toBe(1);
    expect(result.analyzedLines).toBe(12);
    expect(result.findings).toEqual([]);
  });

  it("sentinel phase finds secrets, vulnerabilities, SQL and TODOs with correct line numbers", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig());

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([{ additions: 4, deletions: 0, filename: "src/auth.ts", patch: SECRET_PATCH }]),
      "{}",
      PR_METADATA,
    );

    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          file: "src/auth.ts",
          line: 11,
          score: 10,
          severity: "CRITICAL",
          suggestion:
            "Remove the secret from the code immediately and revoke it. Use Environment Variables or a Secret Manager.",
          title: "Stripe Live Key",
          type: "SECURITY",
        }),
        expect.objectContaining({
          line: 12,
          score: 8,
          severity: "HIGH",
          suggestion:
            "Using unsafe functions can lead to RCE or XSS. Use safe alternatives (e.g., parameterized queries).",
          title: "Dynamic Code Execution (eval)",
        }),
        expect.objectContaining({
          line: 12,
          score: 8,
          severity: "HIGH",
          suggestion:
            "Using unsafe functions can lead to RCE or XSS. Use safe alternatives (e.g., parameterized queries).",
          title: "PHP Code/Command Injection",
        }),
        expect.objectContaining({
          line: 13,
          score: 9,
          severity: "HIGH",
          suggestion:
            "Potential SQL injection detected. Use an ORM (Prisma/Drizzle) or Parameterized Queries.",
          title: "Raw SQL Execution",
        }),
        expect.objectContaining({
          line: 14,
          score: 2,
          severity: "LOW",
          suggestion: "Finish the implementation or remove the marker before merging.",
          title: "TODO/FIXME marker found",
          type: "STYLE",
        }),
      ]),
    );
    expect(result.findings).toHaveLength(5);
    expect(result.riskScore).toBe(8); // ceil(mean(10, 8, 8, 9, 2) = 7.4)
    expect(result.analyzedLines).toBe(4);
  });

  it("mapper phase detects high change density (ratio > 2)", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig());

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([
        { additions: 1, deletions: 0, filename: "src/refactor.ts", patch: RATIO_PATCH },
      ]),
      "{}",
      PR_METADATA,
    );

    expect(result.findings).toEqual([
      expect.objectContaining({
        file: "src/refactor.ts",
        line: 1,
        message: "File contains 4 new lines. High density of changes makes review difficult.",
        score: 5,
        severity: "MEDIUM",
        suggestion: "Split the changes into several smaller logical modules or PRs.",
        title: "High change complexity",
        type: "PERFORMANCE",
      }),
    ]);
    expect(result.riskScore).toBe(5);
  });

  it("mapper phase triggers at more than 300 added lines", async () => {
    const bigPatch = `--- a/src/huge.ts
+++ b/src/huge.ts
@@ -0,0 +1,301 @@
${"+a\n".repeat(301)}`;
    const analyzer = new DifferentialAnalyzer(makeConfig());

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([{ additions: 301, deletions: 0, filename: "src/huge.ts", patch: bigPatch }]),
      "{}",
      PR_METADATA,
    );

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      file: "src/huge.ts",
      line: 1,
      score: 5,
      type: "PERFORMANCE",
    });
  });

  it("applyFocusFilters keeps only the specified focusAreas", async () => {
    vi.mocked(callWithFallback).mockResolvedValue({
      findings: [
        { file: "src/api.ts", line: 1, message: "AI bug", score: 6, title: "AI bug", type: "BUG" },
      ],
      summary: "",
    });
    const analyzer = new DifferentialAnalyzer(makeConfig({ focusAreas: ["SECURITY"] }));

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([{ additions: 4, deletions: 0, filename: "src/auth.ts", patch: SECRET_PATCH }]),
      "{}",
      PR_METADATA,
    );

    expect(result.findings).toHaveLength(4); // TODO(STYLE) and AI BUG dropped
    expect(result.findings.every((f) => f.type === "SECURITY")).toBe(true);
  });

  it("deduplicates matching file:line:type:message findings", async () => {
    vi.mocked(callWithFallback).mockResolvedValue({
      findings: [
        {
          codeSnippet: `const stripe = "${STRIPE_LIVE_KEY}";`,
          file: "src/auth.ts",
          line: 11,
          message: "Stripe Live Key",
          score: 10,
          suggestion: "use env",
          title: "Stripe Live Key",
          type: "SECURITY",
        },
      ],
      summary: "mocked summary",
    });
    const analyzer = new DifferentialAnalyzer(makeConfig());

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([{ additions: 4, deletions: 0, filename: "src/auth.ts", patch: SECRET_PATCH }]),
      "{}",
      PR_METADATA,
    );

    expect(result.findings).toHaveLength(5);
    expect(result.summary).toBe("mocked summary");
  });

  it("AI phase maps severity by CRITICAL/HIGH/MEDIUM/LOW thresholds", async () => {
    vi.mocked(callWithFallback).mockResolvedValue({
      findings: [
        { file: "src/a.ts", line: 1, message: "c", score: 10, title: "A", type: "SECURITY" },
        { file: "src/a.ts", line: 2, message: "b", score: 7, title: "B", type: "ARCHITECTURE" },
        { file: "src/a.ts", line: 3, message: "d", score: 4, title: "C", type: "COMPLEXITY" },
        { file: "src/a.ts", line: 4, message: "e", score: 2, title: "D", type: "STYLE" },
        { file: "src/a.ts", line: 5, message: "f", score: 9, title: "E", type: "SECURITY" },
      ],
      summary: "",
    });
    const analyzer = new DifferentialAnalyzer(makeConfig());

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([{ additions: 4, deletions: 0, filename: "src/auth.ts", patch: SECRET_PATCH }]),
      "{}",
      PR_METADATA,
    );

    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ file: "src/a.ts", line: 1, score: 10, severity: "CRITICAL" }),
        expect.objectContaining({ file: "src/a.ts", line: 5, score: 9, severity: "CRITICAL" }),
        expect.objectContaining({ file: "src/a.ts", line: 2, score: 7, severity: "HIGH" }),
        expect.objectContaining({ file: "src/a.ts", line: 3, score: 4, severity: "MEDIUM" }),
        expect.objectContaining({ file: "src/a.ts", line: 4, score: 2, severity: "LOW" }),
      ]),
    );
  });

  it("full pipeline: sentinel + mapper + AI findings are merged and scored", async () => {
    vi.mocked(callWithFallback).mockResolvedValue({
      findings: [
        {
          file: "src/lib.ts",
          line: 9,
          message: "races",
          score: 7,
          title: "Race",
          type: "COMPLEXITY",
        },
      ],
      summary: "PR summary",
    });
    const analyzer = new DifferentialAnalyzer(
      makeConfig({ excludePatterns: ["**/node_modules/**"] }),
    );

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([
        { additions: 4, deletions: 0, filename: "src/auth.ts", patch: SECRET_PATCH },
        { additions: 1, deletions: 0, filename: "src/refactor.ts", patch: RATIO_PATCH },
        { additions: 1, deletions: 0, filename: "node_modules/pkg/a.ts", patch: SECRET_PATCH },
        { additions: 1500, deletions: 0, filename: "src/big.ts" },
      ]),
      "{}",
      PR_METADATA,
    );

    expect(result.changedFiles).toBe(2);
    expect(result.analyzedLines).toBe(5);
    expect(result.findings).toHaveLength(7); // 5 sentinel (incl. PHP Code/Command Injection) + 1 mapper + 1 AI
    expect(result.summary).toBe("PR summary");
    expect(result.riskScore).toBe(7); // ceil(mean(10, 8, 8, 9, 2, 5, 7) = 7)
    expect(result.totalDuration).toBeLessThan(60_000);
    expect(appLogger.info).toHaveBeenCalledWith({
      duration: expect.any(Number),
      findings: 7,
      msg: "pr_differential_analysis_completed",
      prNumber: 42,
      riskScore: 7,
    });
  });

  it("AI phase failure → warn and fallback to local analysis", async () => {
    vi.mocked(callWithFallback).mockRejectedValue(new Error("model exploded"));
    const analyzer = new DifferentialAnalyzer(makeConfig());

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([{ additions: 4, deletions: 0, filename: "src/auth.ts", patch: SECRET_PATCH }]),
      "{}",
      PR_METADATA,
    );

    expect(result.findings).toHaveLength(5);
    expect(result.summary).toBe("");
    expect(appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "AI Diff Review failed, falling back to local static analysis only",
        prNumber: 42,
      }),
    );
  });

  it("does not call AI when no patch data is present", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig());

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([{ additions: 2, deletions: 1, filename: "src/no-patch.ts" }]),
      "{}",
      PR_METADATA,
    );

    expect(callWithFallback).not.toHaveBeenCalled();
    expect(result.findings).toEqual([]);
    expect(result.summary).toBe("");
    expect(result.analyzedLines).toBe(3);
    expect(result.changedFiles).toBe(1);
    expect(result.riskScore).toBe(0);
  });

  it("never parses a file that has no patch", async () => {
    const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([{ additions: 5, deletions: 1, filename: "src/no-patch.ts" }]),
      "{}",
      PR_METADATA,
      new Map([["src/no-patch.ts", "eval(userInput);"]]),
    );

    expect(result.findings).toEqual([]);
    expect(extractAddedLinesFromPatch).not.toHaveBeenCalled();
    expect(collectAstSecurityFindings).not.toHaveBeenCalled();
    expect(mapAddedLinesToNodes).not.toHaveBeenCalled();
  });

  it("uses AST nodes for changed files when content is available", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig());
    const result = await analyzer.analyzePRDiff(
      {
        baseSha: "a",
        changedFiles: [
          {
            additions: 1,
            deletions: 0,
            filename: "src/a.ts",
            patch: "@@ -1,2 +1,3 @@\n function a() {\n+  return 1;\n }",
          },
        ],
        headSha: "b",
        owner: "o",
        prNumber: 1,
        repoName: "r",
      },
      "{}",
      PR_METADATA,
      new Map([["src/a.ts", "function a() {\n  return 1;\n}"]]),
    );

    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          codeSnippet: "return 1;",
          file: "src/a.ts",
          line: 2,
          type: "ARCHITECTURE",
        }),
      ]),
    );
  });

  it("names an arrow-function change after its variable declarator", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig());
    const result = await analyzer.analyzePRDiff(
      {
        baseSha: "a",
        changedFiles: [
          {
            additions: 1,
            deletions: 0,
            filename: "src/handler.ts",
            patch: "@@ -1,2 +1,3 @@\n const handler = () => {\n+  return 1;\n };",
          },
        ],
        headSha: "b",
        owner: "o",
        prNumber: 1,
        repoName: "r",
      },
      "{}",
      PR_METADATA,
      new Map([["src/handler.ts", "const handler = () => {\n  return 1;\n};"]]),
    );

    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          codeSnippet: "return 1;",
          file: "src/handler.ts",
          line: 2,
          message: "Changed arrow function: handler",
          type: "ARCHITECTURE",
        }),
      ]),
    );
  });

  it("emits one ARCHITECTURE finding per changed declaration, not per line", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig());
    const result = await analyzer.analyzePRDiff(
      {
        baseSha: "a",
        changedFiles: [
          {
            additions: 2,
            deletions: 0,
            filename: "src/a.ts",
            patch: "@@ -1,3 +1,4 @@\n function a() {\n+  return 1;\n+  return 2;\n }",
          },
        ],
        headSha: "b",
        owner: "o",
        prNumber: 1,
        repoName: "r",
      },
      "{}",
      PR_METADATA,
      new Map([["src/a.ts", "function a() {\n  return 1;\n  return 2;\n}"]]),
    );

    const architectureFindings = result.findings.filter((f) => f.type === "ARCHITECTURE");

    expect(architectureFindings).toHaveLength(1);
    expect(architectureFindings[0]).toMatchObject({
      codeSnippet: "return 1;",
      file: "src/a.ts",
      line: 2,
    });
  });

  it("adds an AST sink finding from fileContents", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig());
    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([
        { additions: 1, deletions: 0, filename: "src/sink.ts", patch: AST_SINK_PATCH },
      ]),
      "{}",
      PR_METADATA,
      new Map([["src/sink.ts", "const a = 1;\neval(userInput);"]]),
    );

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      file: "src/sink.ts",
      line: 2,
      score: 8,
      severity: "HIGH",
      suggestion: "Replace the unsafe sink with a safe API or validate the input.",
      type: "SECURITY",
    });
    expect(result.findings[0]?.message).toContain("AST sink detected");
    expect(result.riskScore).toBe(8);
  });

  it("emits one finding for an added eval line instead of AST plus regex", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig());
    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([
        { additions: 1, deletions: 0, filename: "src/sink.ts", patch: AST_SINK_PATCH },
      ]),
      "{}",
      PR_METADATA,
      new Map([["src/sink.ts", "const a = 1;\neval(userInput);"]]),
    );

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.title).toBe("AST sink detected: eval");
    expect(result.findings.some((f) => f.title === "Dynamic Code Execution (eval)")).toBe(false);
  });

  it("ignores AST sinks outside the added lines", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig());
    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([
        {
          additions: 1,
          deletions: 0,
          filename: "src/sink.ts",
          patch: AST_PREEXISTING_PATCH,
        },
      ]),
      "{}",
      PR_METADATA,
      new Map([["src/sink.ts", "eval(existing);\nconst a = 1;\neval(added);"]]),
    );

    const astFindings = result.findings.filter((f) => f.title.startsWith("AST sink detected"));

    expect(result.findings).toHaveLength(1);
    expect(astFindings).toHaveLength(1);
    expect(astFindings[0]).toMatchObject({ line: 3 });
    expect(result.findings.some((f) => f.line === 1)).toBe(false);
  });

  it("ignores fileContents when the file has no patch", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig());
    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([{ additions: 1, deletions: 0, filename: "src/sink.ts" }]),
      "{}",
      PR_METADATA,
      new Map([["src/sink.ts", "eval(userInput);"]]),
    );

    expect(result.findings).toEqual([]);
  });

  it("logs the start of analysis", async () => {
    const analyzer = new DifferentialAnalyzer(makeConfig({ tokenBudget: 40_000 }));

    const result = await analyzer.analyzePRDiff(
      makeDiffInfo([{ additions: 4, deletions: 0, filename: "src/auth.ts", patch: SECRET_PATCH }]),
      "{}",
      PR_METADATA,
    );

    expect(appLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        focusAreas: [],
        msg: "pr_differential_analysis_started",
        prNumber: 42,
        tokenBudget: 40_000,
      }),
    );
    expect(result.totalDuration).toBeGreaterThanOrEqual(0);
  });

  it.each([
    ["an Error", new Error("diff exploded")],
    ["a thrown string", "diff exploded"],
  ])("logs and rethrows when the diff parser fails with %s", async (_label, thrown) => {
    vi.mocked(extractAddedLinesFromPatch).mockImplementationOnce(() => {
      throw thrown;
    });
    const analyzer = new DifferentialAnalyzer(makeConfig());

    await expect(
      analyzer.analyzePRDiff(
        makeDiffInfo([{ filename: "src/broken.ts", patch: "@@ -1,0 +1,1 @@\n+a" }]),
        "{}",
        PR_METADATA,
      ),
    ).rejects.toBe(thrown);

    expect(appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        error: thrown instanceof Error ? thrown.message : String(thrown),
        msg: "pr_differential_analysis_failed",
        prNumber: 42,
      }),
    );
  });

  it("skips non-declaration nodes and falls back when a declaration has no name", async () => {
    vi.mocked(mapAddedLinesToNodes).mockResolvedValueOnce([
      { line: 1, nodeType: "expression_statement", path: "src/a.ts" },
      { line: 99, nodeType: "function_declaration", path: "src/a.ts" },
    ]);

    const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([
        {
          additions: 1,
          deletions: 0,
          filename: "src/a.ts",
          patch: "@@ -1,0 +1,1 @@\n+const a = 1;",
        },
      ]),
      "{}",
      PR_METADATA,
      new Map([["src/a.ts", "const a = 1;"]]),
    );

    const architectureFindings = result.findings.filter((f) => f.type === "ARCHITECTURE");
    expect(architectureFindings).toHaveLength(1);
    expect(architectureFindings[0]).toMatchObject({
      codeSnippet: "function_declaration",
      file: "src/a.ts",
      line: 99,
      message: "Changed function declaration: (anonymous)",
    });
  });

  it.each([
    ["an Error", new Error("ast exploded")],
    ["a thrown string", "ast exploded"],
  ])("warns and keeps going when the AST mapper rejects with %s", async (_label, thrown) => {
    vi.mocked(mapAddedLinesToNodes).mockRejectedValueOnce(thrown);

    const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([
        {
          additions: 1,
          deletions: 0,
          filename: "src/a.ts",
          patch: "@@ -1,0 +1,1 @@\n+const a = 1;",
        },
      ]),
      "{}",
      PR_METADATA,
      new Map([["src/a.ts", "const a = 1;"]]),
    );

    expect(result.findings).toEqual([]);
    expect(appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        error: thrown instanceof Error ? thrown.message : String(thrown),
        msg: "pr_ast_mapping_failed",
        path: "src/a.ts",
      }),
    );
  });

  it("defaults an AST finding without a line to line 1 and suppresses the duplicate regex finding", async () => {
    vi.mocked(collectAstSecurityFindings).mockResolvedValueOnce([
      { message: "AST sink detected: eval", path: "src/sink.ts", severity: "warning" },
    ]);

    const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([
        {
          additions: 1,
          deletions: 0,
          filename: "src/sink.ts",
          patch: "@@ -0,0 +1,1 @@\n+eval(userInput);",
        },
      ]),
      "{}",
      PR_METADATA,
      new Map([["src/sink.ts", "eval(userInput);"]]),
    );

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      file: "src/sink.ts",
      line: 1,
      message: "AST sink detected: eval",
      score: 8,
      severity: "HIGH",
      title: "AST sink detected: eval",
    });
  });

  it.each([
    ["an Error", new Error("scan exploded")],
    ["a thrown string", "scan exploded"],
  ])(
    "warns and keeps the regex findings when the AST scan rejects with %s",
    async (_label, thrown) => {
      vi.mocked(collectAstSecurityFindings).mockRejectedValueOnce(thrown);

      const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
        makeDiffInfo([
          { additions: 4, deletions: 0, filename: "src/auth.ts", patch: SECRET_PATCH },
        ]),
        "{}",
        PR_METADATA,
        new Map([["src/auth.ts", "placeholder"]]),
      );

      expect(result.findings).toHaveLength(5);
      expect(appLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          error: thrown instanceof Error ? thrown.message : String(thrown),
          msg: "pr_ast_security_scan_failed",
        }),
      );
    },
  );

  it("falls back locally when the AI caller rejects with a non-Error", async () => {
    vi.mocked(callWithFallback).mockRejectedValueOnce("model string");

    const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([{ additions: 4, deletions: 0, filename: "src/auth.ts", patch: SECRET_PATCH }]),
      "{}",
      PR_METADATA,
    );

    expect(result.findings).toHaveLength(5);
    expect(appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        error: "model string",
        msg: "AI Diff Review failed, falling back to local static analysis only",
      }),
    );
  });

  it("keeps a file at exactly the 1000-line change limit and logs the filter counts", async () => {
    const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([
        { additions: 600, deletions: 400, filename: "src/limit.ts" },
        { additions: 1500, deletions: 600, filename: "src/deleting.ts" },
      ]),
      "{}",
      PR_METADATA,
    );

    expect(result.changedFiles).toBe(1);
    expect(result.analyzedLines).toBe(1000);
    expect(appLogger.debug).toHaveBeenCalledWith({
      excluded: 1,
      msg: "pr_files_filtered",
      relevant: 1,
      total: 2,
    });
  });

  it("does not flag a file with exactly 300 added lines as dense", async () => {
    const patch = `@@ -0,0 +1,300 @@\n${"+a\n".repeat(300)}`;
    const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([{ additions: 300, deletions: 0, filename: "src/edge.ts", patch }]),
      "{}",
      PR_METADATA,
    );

    expect(result.changedFiles).toBe(1);
    expect(result.findings).toEqual([]);
    expect(result.riskScore).toBe(0);
  });

  it("deduplicates AI findings whose messages share the first 30 characters", async () => {
    const sharedPrefix = "x".repeat(30);
    vi.mocked(callWithFallback).mockResolvedValue({
      findings: [
        {
          file: "src/clean.ts",
          line: 1,
          message: `${sharedPrefix} first`,
          score: 3,
          title: "First",
          type: "STYLE",
        },
        {
          file: "src/clean.ts",
          line: 1,
          message: `${sharedPrefix} second`,
          score: 3,
          title: "Second",
          type: "STYLE",
        },
      ],
      summary: "",
    });

    const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([
        {
          additions: 1,
          deletions: 0,
          filename: "src/clean.ts",
          patch: "@@ -1,0 +1,1 @@\n+const ok = 1;",
        },
      ]),
      "{}",
      PR_METADATA,
    );

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.message).toBe(`${sharedPrefix} first`);
  });

  it("sends only patched files to the AI review with the full diff scope", async () => {
    const patchA = "@@ -1,0 +1,1 @@\n+const a = 1;";
    const patchB = "@@ -1,0 +1,1 @@\n+const b = 2;";

    await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([
        { additions: 1, deletions: 0, filename: "src/no-patch.ts" },
        { additions: 1, deletions: 0, filename: "src/a.ts", patch: patchA },
        { additions: 1, deletions: 0, filename: "src/b.ts", patch: patchB },
      ]),
      "{}",
      PR_METADATA,
    );

    const expectedPayload =
      '<untrusted_file_patch path="src/a.ts" trust="none">\n<![CDATA[\n' +
      "@@ -1,0 +1,1 @@\n+const a = 1;\n]]>\n</untrusted_file_patch>\n" +
      '<untrusted_file_patch path="src/b.ts" trust="none">\n<![CDATA[\n' +
      "@@ -1,0 +1,1 @@\n+const b = 2;\n]]>\n</untrusted_file_patch>";

    expect(buildPrReviewUserPrompt).toHaveBeenCalledWith({
      diffPayload: expectedPayload,
      projectOverviewJson: "{}",
    });
    expect(buildPrReviewSystemPrompt).toHaveBeenCalledWith("English");
    expect(buildRepositoryToolProfile).toHaveBeenCalledWith(
      "pr_review",
      USER_ID,
      "workspace-1",
      "repo-1",
      "main",
    );
    expect(callWithFallback).toHaveBeenCalledWith(
      expect.objectContaining({
        attemptMetadata: { operation: "pr-ai-diff-review", prNumber: 42, repoId: "repo-1" },
        models: [{ id: "powerful-model", provider: "google" }],
        outputSchema: expect.anything(),
        taskType: "classification",
      }),
    );
  });

  it("emits a LOW review finding for each changed declaration", async () => {
    const patch =
      "@@ -1,4 +1,6 @@\n function a() {\n+  return 1;\n }\n function b() {\n+  return 2;\n }";
    const content = "function a() {\n  return 1;\n}\nfunction b() {\n  return 2;\n}";

    const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([{ additions: 2, deletions: 0, filename: "src/functions.ts", patch }]),
      "{}",
      PR_METADATA,
      new Map([["src/functions.ts", content]]),
    );

    const architectureFindings = result.findings.filter((f) => f.type === "ARCHITECTURE");

    expect(architectureFindings).toHaveLength(2);
    expect(architectureFindings[0]).toMatchObject({
      codeSnippet: "return 1;",
      file: "src/functions.ts",
      line: 2,
      message: "Changed function declaration: a",
      severity: "LOW",
      suggestion: "Review the changed declaration and its callers before merging.",
      type: "ARCHITECTURE",
    });
    expect(architectureFindings[1]).toMatchObject({
      file: "src/functions.ts",
      line: 5,
      message: "Changed function declaration: b",
    });
  });

  it("trims surrounding whitespace from the finding code snippet", async () => {
    const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([
        {
          additions: 1,
          deletions: 0,
          filename: "src/todo.ts",
          patch: "@@ -1,0 +1,1 @@\n+    // TODO: replace",
        },
      ]),
      "{}",
      PR_METADATA,
    );

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      codeSnippet: "// TODO: replace",
      file: "src/todo.ts",
      line: 1,
      title: "TODO/FIXME marker found",
    });
  });

  it("falls back to the declaration name when the changed source line is blank", async () => {
    vi.mocked(mapAddedLinesToNodes).mockResolvedValueOnce([
      { line: 2, nodeType: "function_declaration", path: "src/a.ts" },
    ]);

    const result = await new DifferentialAnalyzer(makeConfig()).analyzePRDiff(
      makeDiffInfo([
        { additions: 1, deletions: 0, filename: "src/a.ts", patch: "@@ -1,0 +2,1 @@\n+x" },
      ]),
      "{}",
      PR_METADATA,
      new Map([["src/a.ts", "function a() {\n   \n}"]]),
    );

    const architectureFindings = result.findings.filter((f) => f.type === "ARCHITECTURE");

    expect(architectureFindings).toHaveLength(1);
    expect(architectureFindings[0]).toMatchObject({
      codeSnippet: "function_declaration",
      file: "src/a.ts",
      line: 2,
      message: "Changed function declaration: (anonymous)",
    });
  });
});
