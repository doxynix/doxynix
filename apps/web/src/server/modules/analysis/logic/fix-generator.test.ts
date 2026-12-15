import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appLogger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  buildCodeFixerSystemPrompt: vi.fn(),
  buildCodeFixerUserPrompt: vi.fn(),
  callWithFallback: vi.fn(),
  getActiveModels: vi.fn(),
  SAFETY_SETTINGS: [{ category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" }],
}));

vi.mock("@/server/core/app-logger", () => ({ appLogger: mocks.appLogger }));
vi.mock("@/server/core/ai/ai-constants", () => ({
  getActiveModels: mocks.getActiveModels,
  SAFETY_SETTINGS: mocks.SAFETY_SETTINGS,
}));
vi.mock("@/server/utils/call", () => ({ callWithFallback: mocks.callWithFallback }));
vi.mock("../ai/prompts-refactored", () => ({
  buildCodeFixerSystemPrompt: mocks.buildCodeFixerSystemPrompt,
  buildCodeFixerUserPrompt: mocks.buildCodeFixerUserPrompt,
}));

import type { OctokitInstance } from "@/server/core/github/github-client";

import { analysisCodeFixerSystem } from "../ai/prompts/code-fixer/generated";
import { FixService } from "./fix-generator";
import type { FindingForFix } from "./pr.types";

const BRANCH_PATTERN = /^doxynix\/\d{6}-\d{4}-[a-z\d]{4}$/;

describe("FixService.applySearchReplace", () => {
  const apply = (original: string, response: string, path = "test.ts") =>
    (FixService as any).applySearchReplace(original, response, path);

  it("applies exact search and replace block", () => {
    const original = `function add(a, b) {\n  return a - b;\n}`;
    const response = `<file path="test.ts">
<<<<<<< SEARCH
  return a - b;
=======
  return a + b;
>>>>>>> REPLACE
</file>`;

    const result = apply(original, response);
    expect(result).toBe(`function add(a, b) {\n  return a + b;\n}`);
  });

  it("applies replace when indentation in target file differs", () => {
    const original = `    const x = 1;\n    const y = 2;`;
    const response = `<<<<<<< SEARCH
const x = 1;
const y = 2;
=======
const x = 10;
const y = 20;
>>>>>>> REPLACE`;

    const result = apply(original, response);
    expect(result).toBe(`    const x = 10;\n    const y = 20;`);
  });

  it("leaves file unchanged when search block has zero match", () => {
    const original = `console.log("hello");`;
    const response = `<<<<<<< SEARCH
const missing = true;
=======
const present = true;
>>>>>>> REPLACE`;

    const result = apply(original, response);
    expect(result).toBe(original);
  });

  it("applies every block in order, including the ORIGINAL/UPDATED spelling", () => {
    const original = "const a = 1;\nconst b = 2;";
    const response = `<<<<<<< SEARCH
const a = 1;
=======
const a = 10;
>>>>>>> REPLACE
<<<<<<< ORIGINAL
const b = 2;
=======
const b = 20;
>>>>>>> UPDATED`;

    expect(apply(original, response)).toBe("const a = 10;\nconst b = 20;");
  });

  it("preserves CRLF line endings and leaves untouched lines byte-identical", () => {
    // breaks when: the normalised LF buffer is returned without restoring the original CRLF endings
    const original = "const a = 1;\r\nconst b = 2;\r\nconst c = 3;";
    const response = `<<<<<<< SEARCH
const b = 2;
=======
const b = 20;
>>>>>>> REPLACE`;

    const result = apply(original, response) as string;

    expect(result).toBe("const a = 1;\r\nconst b = 20;\r\nconst c = 3;");
    expect(result).not.toMatch(/[^\r]\n/u);
    const untouched = result.split("\r\n").filter((line) => line !== "const b = 20;");
    expect(untouched).toEqual(["const a = 1;", "const c = 3;"]);
  });

  it("normalises CRLF inside the search and replace blocks", () => {
    const original = "const a = 1;\nconst b = 2;";
    const response = [
      "<<<<<<< SEARCH",
      "const a = 1;",
      "const b = 2;",
      "=======",
      "const a = 2;",
      "const b = 3;",
      ">>>>>>> REPLACE",
    ].join("\r\n");

    expect(apply(original, response)).toBe("const a = 2;\nconst b = 3;");
  });

  it("falls back to a fuzzy line match when one token drifted", () => {
    const original = `function calculateTotal(items) {\n    return items.reduce((sum, item) => sum + prize, 0);\n}`;
    const response = `<<<<<<< SEARCH
function calculateTotal(items) {
    return items.reduce((sum, item) => sum + price, 0);
=======
function calculateTotal(items) {
    return items.reduce((sum, item) => sum + price, 0) + 1;
>>>>>>> REPLACE`;

    expect(apply(original, response)).toBe(
      `function calculateTotal(items) {\n    return items.reduce((sum, item) => sum + price, 0) + 1;\n}`,
    );
  });
});

describe("FixService.createFixFromAnalysis", () => {
  const fileContents = {
    "src/a.ts": `const token = "secret";`,
    "src/b.ts": `const a = 1;\nconst b = 2;\nconst c = 3;`,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getActiveModels.mockResolvedValue({
      FALLBACK: [{ id: "fallback-model", provider: "google" }],
      POWERFUL: [{ id: "model-a", provider: "google" }],
    });
    mocks.buildCodeFixerSystemPrompt.mockReturnValue("SYSTEM PROMPT");
    mocks.buildCodeFixerUserPrompt.mockReturnValue("USER PROMPT");
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
<<<<<<< SEARCH
const token = "secret";
=======
const token = process.env.TOKEN;
>>>>>>> REPLACE
</file>`);
  });

  const findings: FindingForFix[] = [
    { file: "src/a.ts", line: 1, type: "security" },
    { file: "src/b.ts", line: 1, type: "style" },
    { file: "src/a.ts", line: 1, type: "security" },
  ];

  it.each([
    ["complexity", 40, "Reduce Complexity"],
    ["performance", 60, "Optimize Performance"],
    ["security", 85, "Fix Security Issues"],
    ["style", 20, "Code Style & Formatting"],
    ["accessibility", 30, "Fix accessibility issues"],
  ] as const)("uses the %s title and impact", async (type, impact, title) => {
    const result = await new FixService().createFixFromAnalysis({
      fileContents,
      findings: [{ file: "src/a.ts", line: 1, type }],
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(result.title).toBe(title);
    expect(result.estimatedImpact).toBe(impact);
  });

  it("applies the AI response for the highest-priority finding group", async () => {
    const service = new FixService();

    const result = await service.createFixFromAnalysis({
      fileContents,
      findings,
      prAnalysisId: "pr-analysis-1",
      repoContext: { framework: "next", language: "TypeScript" },
      repoId: "repo-1",
    });

    expect(result.title).toBe("Fix Security Issues");
    expect(result.estimatedImpact).toBe(85);
    expect(result.branch).toMatch(BRANCH_PATTERN);
    expect(result.fixedFiles).toEqual([
      { filePath: "src/a.ts", newContent: "const token = process.env.TOKEN;" },
    ]);
    expect(result.diffs).toEqual([
      {
        additions: 1,
        deletions: 1,
        filePath: "src/a.ts",
        patch: expect.stringContaining(`-const token = "secret";`),
      },
    ]);
    expect(result.diffs[0]?.patch).toContain(`+const token = process.env.TOKEN;`);
  });

  it("sends the models, prompts and policy through the fallback caller", async () => {
    const service = new FixService();

    const result = await service.createFixFromAnalysis({
      fileContents,
      findings,
      prAnalysisId: "pr-analysis-1",
      repoContext: { language: "TypeScript" },
      repoId: "repo-1",
    });

    expect(mocks.buildCodeFixerSystemPrompt).toHaveBeenCalledWith("TypeScript");
    expect(mocks.buildCodeFixerUserPrompt).toHaveBeenCalledWith(findings, fileContents);
    expect(mocks.getActiveModels).toHaveBeenCalledTimes(1);
    expect(mocks.callWithFallback).toHaveBeenCalledWith({
      attemptMetadata: {
        operation: "generate-fix",
        prAnalysisId: "pr-analysis-1",
        repoId: "repo-1",
      },
      models: [{ id: "model-a", provider: "google" }],
      outputSchema: null,
      prompt: "USER PROMPT",
      promptMetadata: {
        hash: analysisCodeFixerSystem.hash,
        id: analysisCodeFixerSystem.id,
        version: analysisCodeFixerSystem.version,
      },
      providerOptions: { google: { safetySettings: mocks.SAFETY_SETTINGS } },
      stream: false,
      system: "SYSTEM PROMPT",
      taskType: "classification",
    });
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      branch: result.branch,
      fixedFileCount: 1,
      impact: 85,
      msg: "fix_generated_from_ai",
      repoId: "repo-1",
      title: "Fix Security Issues",
    });
  });

  it("defaults the prompt language to English when repo context omits it", async () => {
    const service = new FixService();

    await service.createFixFromAnalysis({
      fileContents,
      findings: [findings[0]!],
      repoContext: { language: "" },
      repoId: "repo-1",
    });

    expect(mocks.buildCodeFixerSystemPrompt).toHaveBeenCalledWith("English");
  });

  it("uses the generic fallback config for an unknown finding type", async () => {
    const service = new FixService();

    const result = await service.createFixFromAnalysis({
      fileContents,
      findings: [{ file: "src/a.ts", line: 1, type: "accessibility" }],
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(result.title).toBe("Fix accessibility issues");
    expect(result.estimatedImpact).toBe(30);
  });

  it("only keeps files belonging to the first recommendation, ignoring other groups", async () => {
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
<<<<<<< SEARCH
const token = "secret";
=======
const token = "safe";
>>>>>>> REPLACE
</file>
<file path="src/b.ts">
<<<<<<< SEARCH
const b = 2;
=======
const b = 20;
>>>>>>> REPLACE
</file>`);
    const service = new FixService();

    const result = await service.createFixFromAnalysis({
      fileContents,
      findings,
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(result.fixedFiles.map((file) => file.filePath)).toEqual(["src/a.ts"]);
    expect(result.fixedFiles[0]?.newContent).toBe('const token = "safe";');
    expect(result.diffs).toHaveLength(1);
  });

  it("drops a primary file the AI failed to rewrite and keeps the rest", async () => {
    const securityFindings: FindingForFix[] = [
      { file: "src/a.ts", line: 1, type: "security" },
      { file: "src/b.ts", line: 1, type: "security" },
    ];
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
<<<<<<< SEARCH
const token = "secret";
=======
const token = "safe";
>>>>>>> REPLACE
</file>`);
    const service = new FixService();

    const result = await service.createFixFromAnalysis({
      fileContents,
      findings: securityFindings,
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(result.fixedFiles).toEqual([
      { filePath: "src/a.ts", newContent: 'const token = "safe";' },
    ]);
    expect(result.diffs.map((diff) => diff.filePath)).toEqual(["src/a.ts"]);
  });

  it("rejects when the only file block makes no change", async () => {
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
<<<<<<< SEARCH
const absent = true;
=======
const absent = false;
>>>>>>> REPLACE
</file>`);
    const service = new FixService();

    await expect(
      service.createFixFromAnalysis({
        fileContents,
        findings: [findings[0]!],
        repoContext: { language: "English" },
        repoId: "repo-1",
      }),
    ).rejects.toThrow("AI failed to generate any fixed file content");
  });

  it("rejects when the AI response contains no usable file block", async () => {
    mocks.callWithFallback.mockResolvedValue("I could not find anything to fix.");
    const service = new FixService();

    await expect(
      service.createFixFromAnalysis({
        fileContents,
        findings: [findings[0]!],
        repoContext: { language: "English" },
        repoId: "repo-1",
      }),
    ).rejects.toThrow("AI failed to generate any fixed file content");
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        error: "AI failed to generate any fixed file content",
        msg: "fix_generation_failed",
        repoId: "repo-1",
      }),
    );
  });

  it("ignores a file block whose path is blank after trimming", async () => {
    mocks.callWithFallback.mockResolvedValue(`<file path=" ">
<<<<<<< SEARCH
const token = "secret";
=======
const token = "safe";
>>>>>>> REPLACE
</file>`);
    const service = new FixService();

    await expect(
      service.createFixFromAnalysis({
        fileContents,
        findings: [findings[0]!],
        repoContext: { language: "English" },
        repoId: "repo-1",
      }),
    ).rejects.toThrow("AI failed to generate any fixed file content");
  });

  it("ignores a file block for a path outside fileContents", async () => {
    mocks.callWithFallback.mockResolvedValue(`<file path="src/missing.ts">
<<<<<<< SEARCH
const token = "secret";
=======
const token = "safe";
>>>>>>> REPLACE
</file>`);
    const service = new FixService();

    await expect(
      service.createFixFromAnalysis({
        fileContents,
        findings: [findings[0]!],
        repoContext: { language: "English" },
        repoId: "repo-1",
      }),
    ).rejects.toThrow("AI failed to generate any fixed file content");
  });

  it("logs a non-Error model failure as a string and rethrows it", async () => {
    mocks.callWithFallback.mockRejectedValue("all models exhausted");
    const service = new FixService();

    await expect(
      service.createFixFromAnalysis({
        fileContents,
        findings: [findings[0]!],
        repoContext: { language: "English" },
        repoId: "repo-1",
      }),
    ).rejects.toBe("all models exhausted");
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        error: "all models exhausted",
        msg: "fix_generation_failed",
        repoId: "repo-1",
      }),
    );
  });

  it("rejects before calling the model when there are no findings to group", async () => {
    const service = new FixService();

    await expect(
      service.createFixFromAnalysis({
        fileContents,
        findings: [],
        repoContext: { language: "English" },
        repoId: "repo-1",
      }),
    ).rejects.toThrow("No fix recommendations generated");
    expect(mocks.callWithFallback).not.toHaveBeenCalled();
  });

  it("rethrows model failures unchanged and logs them", async () => {
    const failure = new Error("all models exhausted");
    mocks.callWithFallback.mockRejectedValue(failure);
    const service = new FixService();

    await expect(
      service.createFixFromAnalysis({
        fileContents,
        findings: [findings[0]!],
        repoContext: { language: "English" },
        repoId: "repo-1",
      }),
    ).rejects.toBe(failure);
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: "all models exhausted", msg: "fix_generation_failed" }),
    );
  });
});

describe("FixService.createFixFromAnalysis patch shape", () => {
  const findings: FindingForFix[] = [{ file: "src/a.ts", line: 1, type: "security" }];

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getActiveModels.mockResolvedValue({
      FALLBACK: [],
      POWERFUL: [{ id: "model-a", provider: "google" }],
    });
    mocks.buildCodeFixerSystemPrompt.mockReturnValue("SYSTEM PROMPT");
    mocks.buildCodeFixerUserPrompt.mockReturnValue("USER PROMPT");
  });

  it("emits the exact unified diff for a single-line replacement", async () => {
    const fileContents = { "src/a.ts": 'const token = "secret";' };
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
<<<<<<< SEARCH
const token = "secret";
=======
const token = process.env.TOKEN;
>>>>>>> REPLACE
</file>`);

    const result = await new FixService().createFixFromAnalysis({
      fileContents,
      findings,
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(result.diffs).toEqual([
      {
        additions: 1,
        deletions: 1,
        filePath: "src/a.ts",
        patch:
          "Index: src/a.ts\n" +
          "===================================================================\n" +
          "--- src/a.ts\tOriginal\n" +
          "+++ src/a.ts\tAI Fixed\n" +
          "@@ -1,1 +1,1 @@\n" +
          '-const token = "secret";\n' +
          "\\ No newline at end of file\n" +
          "+const token = process.env.TOKEN;\n" +
          "\\ No newline at end of file\n",
      },
    ]);
  });

  it("counts every added and removed line in a multi-line hunk", async () => {
    const fileContents = { "src/a.ts": "a\nb\nc\nd" };
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
<<<<<<< SEARCH
a
b
c
d
=======
a
B
c
D
>>>>>>> REPLACE
</file>`);

    const result = await new FixService().createFixFromAnalysis({
      fileContents,
      findings,
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(result.diffs).toEqual([
      {
        additions: 2,
        deletions: 2,
        filePath: "src/a.ts",
        patch:
          "Index: src/a.ts\n" +
          "===================================================================\n" +
          "--- src/a.ts\tOriginal\n" +
          "+++ src/a.ts\tAI Fixed\n" +
          "@@ -1,4 +1,4 @@\n" +
          " a\n" +
          "-b\n" +
          "+B\n" +
          " c\n" +
          "-d\n" +
          "\\ No newline at end of file\n" +
          "+D\n" +
          "\\ No newline at end of file\n",
      },
    ]);
  });

  it("counts a changed line whose own text ends in three plus or minus signs", async () => {
    const fileContents = { "src/a.ts": "// -----\nconst a = 1;" };
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
<<<<<<< SEARCH
// -----
=======
// +++++
>>>>>>> REPLACE
</file>`);

    const result = await new FixService().createFixFromAnalysis({
      fileContents,
      findings,
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(result.diffs).toEqual([
      {
        additions: 1,
        deletions: 1,
        filePath: "src/a.ts",
        patch: expect.stringContaining("+// +++++"),
      },
    ]);
  });
});

describe("FixService.applySearchReplace logging", () => {
  const fuzzyOriginal =
    "function calculateTotal(items) {\n    return items.reduce((sum, item) => sum + prize, 0);\n}";
  const fileContents = { "src/a.ts": fuzzyOriginal };
  const findings: FindingForFix[] = [{ file: "src/a.ts", line: 1, type: "security" }];

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getActiveModels.mockResolvedValue({
      FALLBACK: [],
      POWERFUL: [{ id: "model-a", provider: "google" }],
    });
    mocks.buildCodeFixerSystemPrompt.mockReturnValue("SYSTEM PROMPT");
    mocks.buildCodeFixerUserPrompt.mockReturnValue("USER PROMPT");
  });

  it("reports a fuzzy match with a similarity percentage on the 0-100 scale", async () => {
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
<<<<<<< SEARCH
function calculateTotal(items) {
    return items.reduce((sum, item) => sum + price, 0);
=======
function calculateTotal(items) {
    return items.reduce((sum, item) => sum + price, 0) + 1;
>>>>>>> REPLACE
</file>`);

    await new FixService().createFixFromAnalysis({
      fileContents,
      findings,
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(mocks.appLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: "src/a.ts",
        msg: expect.stringMatching(
          /^Fuzzy search-replace applied successfully \(similarity score: [1-9]\d*%\)$/,
        ),
      }),
    );
  });

  it("does not report a fuzzy or failed match for an exact replacement", async () => {
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
<<<<<<< SEARCH
    return items.reduce((sum, item) => sum + prize, 0);
=======
    return items.reduce((sum, item) => sum + prize, 1);
>>>>>>> REPLACE
</file>`);

    await new FixService().createFixFromAnalysis({
      fileContents,
      findings,
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(mocks.appLogger.info).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: expect.stringContaining("Fuzzy") }),
    );
    expect(mocks.appLogger.error).not.toHaveBeenCalledWith(
      expect.objectContaining({ msg: expect.stringContaining("Surgical block match failed") }),
    );
  });

  it("logs the failed search block truncated to 250 characters", async () => {
    const missing = `const missing = "${"x".repeat(300)}";`;
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
<<<<<<< SEARCH
${missing}
=======
const present = true;
>>>>>>> REPLACE
</file>`);

    await expect(
      new FixService().createFixFromAnalysis({
        fileContents,
        findings,
        repoContext: { language: "English" },
        repoId: "repo-1",
      }),
    ).rejects.toThrow("AI failed to generate any fixed file content");

    const failure = mocks.appLogger.error.mock.calls
      .map((args) => args[0])
      .find(
        (entry) =>
          entry.msg === "Surgical block match failed. Search content did not match any section.",
      );
    expect(failure).toMatchObject({ filePath: "src/a.ts" });
    expect(failure?.failedSearchBlock).toHaveLength(250);
  });
});

describe("FixService.createFixFromAnalysis file tag parsing", () => {
  const fileContents = { "src/a.ts": 'const token = "secret";' };
  const findings: FindingForFix[] = [{ file: "src/a.ts", line: 1, type: "security" }];
  const replacementBlock = `<<<<<<< SEARCH
const token = "secret";
=======
const token = "safe";
>>>>>>> REPLACE`;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getActiveModels.mockResolvedValue({
      FALLBACK: [],
      POWERFUL: [{ id: "model-a", provider: "google" }],
    });
    mocks.buildCodeFixerSystemPrompt.mockReturnValue("SYSTEM PROMPT");
    mocks.buildCodeFixerUserPrompt.mockReturnValue("USER PROMPT");
  });

  it("trims whitespace around the file path before lookup", async () => {
    mocks.callWithFallback.mockResolvedValue(`<file path=" src/a.ts ">
${replacementBlock}
</file>`);

    const result = await new FixService().createFixFromAnalysis({
      fileContents,
      findings,
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(result.fixedFiles).toEqual([
      { filePath: "src/a.ts", newContent: 'const token = "safe";' },
    ]);
  });

  it.each([
    ["a missing space after file", `<filepath="src/a.ts">${replacementBlock}</file>`],
    ["a non-space before the equals sign", `<file pathX="src/a.ts">${replacementBlock}</file>`],
    [
      "text between the equals sign and quote",
      `<file path=tag"src/a.ts">${replacementBlock}</file>`,
    ],
    [
      "text between the path quote and closing bracket",
      `<file path="src/a.ts"tag>${replacementBlock}</file>`,
    ],
  ])("ignores a file tag with %s", async (_label, response) => {
    mocks.callWithFallback.mockResolvedValue(response);

    await expect(
      new FixService().createFixFromAnalysis({
        fileContents,
        findings,
        repoContext: { language: "English" },
        repoId: "repo-1",
      }),
    ).rejects.toThrow("AI failed to generate any fixed file content");
  });

  it("ignores a search fence with fewer than seven markers", async () => {
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
< SEARCH
const token = "secret";
=======
const token = "safe";
>>>>>>> REPLACE
</file>`);

    await expect(
      new FixService().createFixFromAnalysis({
        fileContents,
        findings,
        repoContext: { language: "English" },
        repoId: "repo-1",
      }),
    ).rejects.toThrow("AI failed to generate any fixed file content");
  });

  it("accepts extra whitespace between the tag name and the path attribute", async () => {
    mocks.callWithFallback.mockResolvedValue(`<file  path="src/a.ts">
${replacementBlock}
</file>`);

    const result = await new FixService().createFixFromAnalysis({
      fileContents,
      findings,
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(result.fixedFiles).toEqual([
      { filePath: "src/a.ts", newContent: 'const token = "safe";' },
    ]);
  });

  it("drops a file whose SEARCH block matched nothing instead of shipping it unchanged", async () => {
    const twoFiles = { "src/a.ts": 'const token = "secret";', "src/b.ts": "const b = 2;" };
    mocks.callWithFallback.mockResolvedValue(`<file path="src/a.ts">
<<<<<<< SEARCH
const token = "secret";
=======
const token = "safe";
>>>>>>> REPLACE
</file>
<file path="src/b.ts">
<<<<<<< SEARCH
const absent = true;
=======
const absent = false;
>>>>>>> REPLACE
</file>`);

    const result = await new FixService().createFixFromAnalysis({
      fileContents: twoFiles,
      findings: [
        { file: "src/a.ts", line: 1, type: "security" },
        { file: "src/b.ts", line: 1, type: "security" },
      ],
      repoContext: { language: "English" },
      repoId: "repo-1",
    });

    expect(result.fixedFiles).toEqual([
      { filePath: "src/a.ts", newContent: 'const token = "safe";' },
    ]);
    expect(result.diffs.map((entry) => entry.filePath)).toEqual(["src/a.ts"]);
  });
});

describe("FixService.applyFix", () => {
  const fixedFiles = [
    { filePath: "src/a.ts", newContent: "const token = process.env.TOKEN;" },
    { filePath: "src/b.ts", newContent: "const b = 20;" },
  ];

  const input = {
    branch: "doxynix/260301-1200-abcd",
    defaultBranch: "main",
    fixedFiles,
    fixId: "fix-1",
    owner: "acme",
    repoId: "repo-1",
    repoName: "doxynix",
    title: "Fix Security Issues",
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("opens one pull request carrying every fixed file", async () => {
    const createPullRequest = vi.fn().mockResolvedValue({
      data: { html_url: "https://github.com/acme/doxynix/pull/7", number: 7 },
    });
    const service = new FixService();

    const result = await service.applyFix(
      { createPullRequest } as unknown as OctokitInstance,
      input,
    );

    expect(createPullRequest).toHaveBeenCalledWith({
      base: "main",
      body: "This PR was automatically generated by Doxynix.",
      changes: [
        {
          commit: "Fix Security Issues",
          files: {
            "src/a.ts": "const token = process.env.TOKEN;",
            "src/b.ts": "const b = 20;",
          },
        },
      ],
      head: "doxynix/260301-1200-abcd",
      owner: "acme",
      repo: "doxynix",
      title: "Fix Security Issues",
      update: true,
    });
    expect(result).toEqual({
      prNumber: 7,
      prUrl: "https://github.com/acme/doxynix/pull/7",
    });
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      branch: input.branch,
      fixId: "fix-1",
      msg: "fix_applying",
      repoId: "repo-1",
    });
    expect(mocks.appLogger.info).toHaveBeenCalledWith({
      branch: input.branch,
      fixId: "fix-1",
      msg: "fix_applied",
      prNumber: 7,
      repoId: "repo-1",
    });
  });

  it("fails loudly when GitHub returns a null pull request", async () => {
    const createPullRequest = vi.fn().mockResolvedValue(null);
    const service = new FixService();

    await expect(
      service.applyFix({ createPullRequest } as unknown as OctokitInstance, input),
    ).rejects.toThrow("Failed to create pull request: received null response");
    expect(mocks.appLogger.error).toHaveBeenCalledWith({
      branch: input.branch,
      error: "Failed to create pull request: received null response",
      fixId: "fix-1",
      msg: "fix_apply_failed",
      repoId: "repo-1",
    });
  });

  it("rethrows the GitHub failure after logging it", async () => {
    const failure = new Error("permission denied");
    const createPullRequest = vi.fn().mockRejectedValue(failure);
    const service = new FixService();

    await expect(
      service.applyFix({ createPullRequest } as unknown as OctokitInstance, input),
    ).rejects.toBe(failure);
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: "permission denied", msg: "fix_apply_failed" }),
    );
  });

  it("logs a non-Error GitHub failure as a string and rethrows it", async () => {
    const createPullRequest = vi.fn().mockRejectedValue("permission denied");
    const service = new FixService();

    await expect(
      service.applyFix({ createPullRequest } as unknown as OctokitInstance, input),
    ).rejects.toBe("permission denied");
    expect(mocks.appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: "permission denied", msg: "fix_apply_failed" }),
    );
  });
});
