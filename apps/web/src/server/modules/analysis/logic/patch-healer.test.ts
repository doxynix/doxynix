import { describe, expect, it } from "vitest";

import {
  buildLineMappingFromPatch,
  getCommentableLinesFromPatch,
  healAndPartitionFindings,
  healFindingLine,
} from "./patch-healer";
import type { PRFinding } from "./pr.types";

// New-file line numbering: hunk header sets the cursor to 10, then context/added lines advance it while removals neither
// become commentable nor advance it (a removal is not present in the new file)
const PATCH = [
  "@@ -10,7 +10,8 @@ export function run() {",
  " const untouched = 1;",
  "-const removed = 2;",
  "+const added = 3;",
  "+const alsoAdded = 4;",
  " return added;",
  "}",
  "\\ No newline at end of file",
].join("\n");

function makeFinding(overrides: Partial<PRFinding> = {}): PRFinding {
  return {
    file: "src/app.ts",
    line: 1,
    message: "msg",
    score: 5,
    severity: "MEDIUM",
    title: "title",
    type: "BUG",
    ...overrides,
  };
}

// `noUncheckedIndexedAccess` makes `arr[0]` nullable; these tests always expect one
function only<T>(items: T[]): T {
  expect(items).toHaveLength(1);
  return items[0] as T;
}

describe("getCommentableLinesFromPatch", () => {
  it("returns an empty set for an empty patch", () => {
    expect(getCommentableLinesFromPatch("")).toEqual(new Set());
  });

  it("numbers context and added lines from the hunk header", () => {
    expect([...getCommentableLinesFromPatch(PATCH)]).toEqual([10, 11, 12, 13, 14]);
  });

  it("does not advance the new-file cursor for removed lines", () => {
    // The removed line sits at old-file 11, which is never commentable
    const lines = getCommentableLinesFromPatch(PATCH);
    expect(lines.has(11)).toBe(true); // 11 is "+const added = 3;" in the new file
    expect(getCommentableLinesFromPatch("@@ -1,3 +1,2 @@\n-a\n-b\n+c")).toEqual(new Set([1]));
  });

  it("skips the +++ and --- file headers", () => {
    const withHeaders = [
      "--- a/src/app.ts",
      "+++ b/src/app.ts",
      "@@ -1,2 +1,2 @@",
      " a",
      "+b",
    ].join("\n");

    expect([...getCommentableLinesFromPatch(withHeaders)]).toEqual([1, 2]);
  });

  it("ignores lines appearing before any hunk header", () => {
    expect([...getCommentableLinesFromPatch("stray context\n+stray add")]).toEqual([]);
  });

  it("restarts numbering at each hunk", () => {
    const twoHunks = ["@@ -1,2 +1,2 @@", "+a", "@@ -50,2 +90,2 @@", "+b"].join("\n");
    expect([...getCommentableLinesFromPatch(twoHunks)]).toEqual([1, 90]);
  });

  it("parses a hunk header without line counts", () => {
    expect([...getCommentableLinesFromPatch("@@ -1 +7 @@\n+x")]).toEqual([7]);
  });

  it("ignores +++ and --- lines that appear after a hunk header", () => {
    const malformed = [
      "@@ -1,2 +1,2 @@",
      " context",
      "+++ not a file header",
      "--- not a file header",
      "+added",
    ].join("\n");

    expect([...getCommentableLinesFromPatch(malformed)]).toEqual([1, 2]);
  });

  it("ignores a malformed hunk header and its body", () => {
    expect([...getCommentableLinesFromPatch("@@ not a hunk @@\n+ignored")]).toEqual([]);
  });
});

describe("buildLineMappingFromPatch", () => {
  it("returns an empty map for an empty patch", () => {
    expect(buildLineMappingFromPatch("").size).toBe(0);
  });

  it("maps added lines to their new-file line number", () => {
    const map = buildLineMappingFromPatch(PATCH);
    expect(map.get("const added = 3;")).toBe(11);
    expect(map.get("const alsoAdded = 4;")).toBe(12);
  });

  it("does not map context or removed lines", () => {
    const map = buildLineMappingFromPatch(PATCH);
    expect(map.has("const untouched = 1;")).toBe(false);
    expect(map.has("const removed = 2;")).toBe(false);
  });

  it("skips blank added lines", () => {
    expect(buildLineMappingFromPatch("@@ -1,2 +1,2 @@\n+\n+x").has("")).toBe(false);
  });

  it("keeps the last mapping when the same text is added twice", () => {
    const map = buildLineMappingFromPatch("@@ -1,1 +1,3 @@\n+same\n+y\n+same");
    expect(map.get("same")).toBe(3);
  });
});

describe("healFindingLine", () => {
  const lineMap = buildLineMappingFromPatch(PATCH);

  it("resolves an exact snippet match", () => {
    expect(healFindingLine(lineMap, "const added = 3;", 999)).toBe(11);
  });

  it("strips a leading +/- prefix from the snippet", () => {
    expect(healFindingLine(lineMap, "+const alsoAdded = 4;", 999)).toBe(12);
  });

  it("resolves when the snippet contains a mapped line", () => {
    expect(healFindingLine(lineMap, "  // ctx\n  const added = 3;", 999)).toBe(11);
  });

  it("falls back to the reported line when nothing matches", () => {
    expect(healFindingLine(lineMap, "totally unrelated text", 42)).toBe(42);
  });

  it("falls back to the reported line for an empty snippet", () => {
    expect(healFindingLine(lineMap, "   \n  ", 7)).toBe(7);
  });

  it("resolves a near-identical line above the fuzzy threshold", () => {
    // Token Jaccard = 6/7 = 0.857 > 0.75, no substring check fires
    const map = new Map([
      ["const total = computeTotal(items) + applyTax(total) + round(total)", 5],
    ]);

    expect(
      healFindingLine(
        map,
        "const total = computeTotal(items) + applyTax(total) + round(totals)",
        1,
      ),
    ).toBe(5);
  });

  it("does not fuzzy-match below the threshold", () => {
    // Token Jaccard = 3/5 = 0.6 < 0.75
    const map = new Map([["const total = computeTotal(items);", 5]]);

    expect(healFindingLine(map, "const total = computeTotal(item);", 1)).toBe(1);
  });

  it("resolves a snippet that is a fragment of a mapped added line", () => {
    expect(healFindingLine(buildLineMappingFromPatch(PATCH), "added = 3", 999)).toBe(11);
  });
});

describe("healAndPartitionFindings", () => {
  it("partitions findings that land on commentable lines", () => {
    const { commentable, findings } = healAndPartitionFindings({
      changedFiles: [{ filename: "src/app.ts", patch: PATCH }],
      findings: [makeFinding({ codeSnippet: "const added = 3;", line: 999 })],
    });

    expect(commentable).toHaveLength(1);
    expect(only(findings).line).toBe(11);
  });

  it("excludes findings whose corrected line falls outside the patch", () => {
    const { commentable, findings } = healAndPartitionFindings({
      changedFiles: [{ filename: "src/app.ts", patch: PATCH }],
      findings: [makeFinding({ codeSnippet: "const never = 0;", line: 500 })],
    });

    expect(commentable).toHaveLength(0);
    expect(only(findings).line).toBe(500);
  });

  it("corrects the line in place so the caller's array is repaired too", () => {
    const input = [makeFinding({ codeSnippet: "const alsoAdded = 4;", line: 1 })];
    const { findings } = healAndPartitionFindings({
      changedFiles: [{ filename: "src/app.ts", patch: PATCH }],
      findings: input,
    });

    expect(findings).toBe(input);
    expect(only(input).line).toBe(12);
  });

  it("passes findings through untouched when the file has no patch", () => {
    const { commentable, findings } = healAndPartitionFindings({
      changedFiles: [{ filename: "src/app.ts" }],
      findings: [makeFinding({ line: 3 })],
    });

    expect(commentable).toHaveLength(0);
    expect(only(findings).line).toBe(3);
  });

  it("leaves the line alone when the finding has no code snippet", () => {
    const { commentable, findings } = healAndPartitionFindings({
      changedFiles: [{ filename: "src/app.ts", patch: PATCH }],
      findings: [makeFinding({ line: 12 })],
    });

    expect(only(findings).line).toBe(12);
    expect(commentable).toHaveLength(1);
  });

  it("normalises the finding path before matching a patch", () => {
    const { commentable } = healAndPartitionFindings({
      changedFiles: [{ filename: "src/app.ts", patch: PATCH }],
      findings: [makeFinding({ file: "./src/app.ts", line: 11 })],
    });

    expect(commentable).toHaveLength(1);
  });

  it("matches each finding against its own file patch", () => {
    const otherPatch = ["@@ -1,2 +40,2 @@", "+alpha", "+beta"].join("\n");
    const { commentable } = healAndPartitionFindings({
      changedFiles: [
        { filename: "src/app.ts", patch: PATCH },
        { filename: "src/other.ts", patch: otherPatch },
      ],
      findings: [makeFinding({ file: "src/other.ts", line: 41 })],
    });

    expect(commentable).toHaveLength(1);
    expect(only(commentable).line).toBe(41);
  });

  it("returns an empty partition for no findings", () => {
    const result = healAndPartitionFindings({
      changedFiles: [{ filename: "src/app.ts", patch: PATCH }],
      findings: [],
    });

    expect(result.commentable).toEqual([]);
    expect(result.findings).toEqual([]);
  });

  it("re-healing an already-corrected finding is idempotent", () => {
    const findings = [makeFinding({ codeSnippet: "const added = 3;", line: 999 })];
    const changedFiles = [{ filename: "src/app.ts", patch: PATCH }];

    const first = healAndPartitionFindings({ changedFiles, findings });
    const second = healAndPartitionFindings({ changedFiles, findings });

    expect(only(first.findings).line).toBe(11);
    expect(only(second.findings).line).toBe(11);
    expect(second.commentable).toHaveLength(1);
    expect(second.findings).toBe(findings);
  });
});

describe("patch-healer: hunk header with multi-digit counts", () => {
  it("parses old and new ranges whose counts have two or more digits", () => {
    const wide = ["@@ -12,10 +30,12 @@", "+alpha", "+beta"].join("\n");

    expect([...getCommentableLinesFromPatch(wide)]).toEqual([30, 31]);
    expect(buildLineMappingFromPatch(wide).get("beta")).toBe(31);
  });
});

describe("patch-healer: added-line text normalisation", () => {
  it("trims surrounding whitespace from mapped added-line text", () => {
    const padded = ["@@ -1,1 +1,2 @@", "+   ", "+  const value = 1;  "].join("\n");
    const map = buildLineMappingFromPatch(padded);

    // a whitespace-only added line is not a mappable anchor
    expect(map.has("   ")).toBe(false);
    expect(map.size).toBe(1);
    expect(map.get("const value = 1;")).toBe(2);
  });

  it("strips only a leading diff marker, never a sign inside the snippet", () => {
    // "count-1" tokenises to {count, 1}; dropping the inner dash would yield "count1" and miss.
    const map = new Map([["total = count-1", 5]]);

    expect(healFindingLine(map, "total = count-1", 1)).toBe(5);
  });
});

describe("patch-healer: snippet resolution precedence", () => {
  it("prefers an exact snippet match over an earlier substring entry", () => {
    const map = new Map([
      ["return value", 1],
      ["return value + extra", 2],
    ]);

    expect(healFindingLine(map, "return value + extra", 1)).toBe(2);
  });

  it("trims a padded snippet so the exact mapping still wins", () => {
    const map = new Map([
      ["return value", 1],
      ["return value + extra", 2],
    ]);

    expect(healFindingLine(map, "  return value + extra  ", 1)).toBe(2);
  });
});

describe("patch-healer: fuzzy candidate selection", () => {
  it("keeps the highest-scoring fuzzy line instead of the last candidate", () => {
    const map = new Map([
      ["alpha beta gamma epsilon delta zeta", 5],
      ["epsilon gamma beta alpha", 9],
    ]);

    expect(healFindingLine(map, "alpha beta gamma delta epsilon", 1)).toBe(5);
  });

  it("keeps the first of two equally similar fuzzy candidates", () => {
    const map = new Map([
      ["alpha beta gamma epsilon delta zeta", 5],
      ["alpha beta gamma epsilon delta eta", 9],
    ]);

    expect(healFindingLine(map, "alpha beta gamma delta epsilon", 1)).toBe(5);
  });

  it("does not fuzzy-match a line that sits exactly on the threshold", () => {
    // 3 of 4 shared tokens: Jaccard 3/4 = 0.75, which is not strictly above the threshold
    const map = new Map([["alpha beta delta gamma", 5]]);

    expect(healFindingLine(map, "alpha beta gamma", 1)).toBe(1);
  });
});

describe("patch-healer: missing patch guard", () => {
  it("leaves a snippet-bearing finding unchanged when its file has no patch", () => {
    const { commentable, findings } = healAndPartitionFindings({
      changedFiles: [{ filename: "src/app.ts" }],
      findings: [makeFinding({ codeSnippet: "const added = 3;", line: 8 })],
    });

    expect(commentable).toHaveLength(0);
    expect(only(findings).line).toBe(8);
  });
});
