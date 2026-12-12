import type { RepoSearchResult } from "@doxynix/shared";
import type { Repo } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  FileActionInput,
  FileActionNodeContext,
  QuickFileAuditResult,
} from "./analysis.schemas";
import {
  buildAuditFallback,
  buildContextPromptGuidance,
  buildContextSection,
  buildDocumentFallback,
  dedupeSearchResults,
  deriveMaintenanceStatus,
  describeContextQualifier,
  formatQuickFileAuditMarkdown,
  getContextStrength,
  getNonActionableReason,
  isBinaryLikeContent,
  isProbablyMinifiedContent,
  scoreSearchMatch,
} from "./analysis.utils";

const MONTH_MS = 1000 * 60 * 60 * 24 * 30;
const NOW = Date.parse("2026-01-15T00:00:00Z");

const Q = {
  graphLight: "Only light graph-backed repository context was available.",
  graphModerate: "Graph-backed repository context was available, but only partially rich.",
  graphStrong: "Strong graph-backed repository context was available.",
  nodeLevel: "Node-level repository context was available, but it was not graph-backed.",
  nodeLight: "Only light node-level repository context was available.",
  none: "No selected-node repository context was available.",
};

function nodeContext(overrides: Partial<FileActionNodeContext> = {}): FileActionNodeContext {
  return {
    confidence: "medium",
    role: "service",
    title: "Billing service",
    whyImportant: "processes payments",
    ...overrides,
  };
}

function searchResult(id: string, label: string, score: number): RepoSearchResult {
  return {
    description: "d",
    docSectionId: null,
    docType: null,
    id,
    kind: "file",
    label,
    nodeId: null,
    path: null,
    score,
    targetView: "code",
  };
}

function repoAt(pushedAtMs: null | number, updatedAtMs = pushedAtMs ?? NOW): Repo {
  return {
    pushedAt: pushedAtMs == null ? null : new Date(pushedAtMs),
    updatedAt: new Date(updatedAtMs),
  } as Repo;
}

// n pretend paths, e.g. for padding getContextStrength signal counts.
function paths(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `p${i}.ts`);
}

// count lines of `lineLen` chars joined by newlines, for minification probes.
function manyLines(lineLen: number, count: number): string {
  return Array.from({ length: count }, () => "a".repeat(lineLen)).join("\n");
}

// one line of `lineLen` chars with `spaces` inserted mid-line, so trim() cannot strip them.
function spacedLine(lineLen: number, spaces: number): string {
  const before = Math.floor((lineLen - spaces) / 2);
  return `${"a".repeat(before)}${" ".repeat(spaces)}${"a".repeat(lineLen - spaces - before)}`;
}

describe("isBinaryLikeContent", () => {
  it.each([
    ["\\u0000 NUL", "\u0000", true],
    ["\\u0007 bell", "text\u0007more", true],
    ["\\u001A SUB", "a\u001Ab", true],
    ["wildcard bytes", "abc\u0015def", true],
    ["plain text", "const x = 1;", false],
    ["newlines only", "line1\nline2\rline3", false],
    ["tab only", "\t", false],
    ["CRLF text", "a\r\nb", false],
  ])(`%s → %s`, (_name, content, expected) => {
    expect(isBinaryLikeContent(content)).toBe(expected);
  });
});

describe("isProbablyMinifiedContent", () => {
  it.each([
    ["short source", "const x = 1;", false],
    ["2000-char single line", "a".repeat(2000), true],
    ["3000-char single line", "a".repeat(3000), true],
    ["5000-char single line (len > 4000)", "a".repeat(5000), true],
    ["1300-char line, near-zero whitespace", `${"a".repeat(1300)}\n${"a".repeat(701)}`, true],
    ["3000 chars across many newlines", manyLines(10, 300), false],
    ["2399 chars with whitespace and newlines", manyLines(5, 400), false],
    ["empty string", "", false],
  ])(`%s → %s`, (_name, content, expected) => {
    expect(isProbablyMinifiedContent(content)).toBe(expected);
  });
});

describe("scoreSearchMatch", () => {
  it("scores exact > prefix > partial per term", () => {
    const exact = scoreSearchMatch(["auth"], ["auth"]);
    const prefix = scoreSearchMatch(["auth"], ["auth-service"]);
    const partial = scoreSearchMatch(["auth"], ["my-auth-handler"]);
    const none = scoreSearchMatch(["auth"], ["billing"]);

    expect(exact).toBe(12);
    expect(prefix).toBe(8);
    expect(partial).toBe(4);
    expect(none).toBe(0);
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(partial);
    expect(partial).toBeGreaterThan(none);
  });

  it("accumulates points across multiple matching terms", () => {
    // "auth" matches by prefix (8), "server" matches by substring (4).
    expect(scoreSearchMatch(["auth", "server"], ["auth-server"])).toBe(12);
    expect(scoreSearchMatch(["auth", "server"], ["billing"])).toBe(0);
  });

  it("returns 0 for no terms, no usable values, or case-mismatched terms", () => {
    expect(scoreSearchMatch([], ["auth"])).toBe(0);
    expect(scoreSearchMatch(["auth"], [null, undefined, ""])).toBe(0);
    // values are lowercased, terms are not — case must match the term casing.
    expect(scoreSearchMatch(["Auth"], ["auth"])).toBe(0);
  });
});

describe("dedupeSearchResults", () => {
  it("keeps the highest-scoring entry per id", () => {
    const results = [
      searchResult("r1", "zeta", 10),
      searchResult("r2", "alpha", 10),
      searchResult("r1", "zeta-old", 3),
      searchResult("r3", "beta", 1),
    ];

    expect(dedupeSearchResults(results)).toEqual([
      searchResult("r2", "alpha", 10),
      searchResult("r1", "zeta", 10),
      searchResult("r3", "beta", 1),
    ]);
  });

  it("sorts equal scores by label ascending and returns [] for empty input", () => {
    const results = [searchResult("x", "zebra", 8), searchResult("y", "apple", 8)];
    expect(dedupeSearchResults(results).map((r) => r.label)).toEqual(["apple", "zebra"]);
    expect(dedupeSearchResults([])).toEqual([]);
  });
});

describe("deriveMaintenanceStatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["13 months old", NOW - 13 * MONTH_MS, "dead"],
    ["exactly 12 months old", NOW - 12 * MONTH_MS, "stale"],
    ["7 months old", NOW - 7 * MONTH_MS, "stale"],
    ["exactly 6 months old", NOW - 6 * MONTH_MS, "active"],
    ["1 month old", NOW - MONTH_MS, "active"],
    ["future pushedAt", NOW + MONTH_MS, "active"],
  ])(`%s → %s`, (_name, pushedAtMs, expected) => {
    expect(deriveMaintenanceStatus(repoAt(pushedAtMs))).toBe(expected);
  });

  it("falls back to updatedAt when pushedAt is null", () => {
    expect(deriveMaintenanceStatus(repoAt(null, NOW - 13 * MONTH_MS))).toBe("dead");
    expect(deriveMaintenanceStatus(repoAt(null, NOW - MONTH_MS))).toBe("active");
  });
});

describe("describeContextQualifier", () => {
  it.each([
    ["no context", undefined, Q.none],
    ["light, node-level", nodeContext({ sourcePaths: ["a.ts"] }), Q.nodeLight],
    ["strong, node-level", nodeContext({ sourcePaths: paths(12) }), Q.nodeLevel],
    ["moderate, node-level", nodeContext({ sourcePaths: paths(7) }), Q.nodeLevel],
    [
      "strong, graph-backed",
      nodeContext({ graphNeighbors: ["g"], sourcePaths: paths(11) }),
      Q.graphStrong,
    ],
    [
      "moderate, graph-backed",
      nodeContext({ graphNeighbors: ["g"], sourcePaths: paths(6) }),
      Q.graphModerate,
    ],
    ["light, graph-backed", nodeContext({ graphNeighbors: ["g"] }), Q.graphLight],
  ])(`%s → %s`, (_name, ctx, expected) => {
    expect(describeContextQualifier(ctx)).toBe(expected);
  });
});

describe("buildContextPromptGuidance", () => {
  it("returns the no-context guidance verbatim", () => {
    const guidance = buildContextPromptGuidance(undefined);
    expect(guidance).toContain("No repository node context is available.");
    expect(guidance).toContain('set exactly to a literal string value: "high", "medium", or "low"');
  });

  it.each([
    [
      "strong, graph-backed",
      nodeContext({ graphNeighbors: ["g", "g2"], sourcePaths: paths(10) }),
      "Strong graph-backed repository context is available.",
    ],
    [
      "moderate, graph-backed",
      nodeContext({ graphNeighbors: ["g"], sourcePaths: paths(6) }),
      "Moderate graph-backed repository context is available.",
    ],
    [
      "light, graph-backed",
      nodeContext({ graphNeighbors: ["g"] }),
      "Only light graph-backed context is available.",
    ],
    [
      "moderate, node-level",
      nodeContext({ sourcePaths: paths(7) }),
      "Node-level repository context is available, but it is not graph-backed.",
    ],
    [
      "light, node-level",
      nodeContext({ sourcePaths: ["a.ts"] }),
      "Only light node-level repository context is available.",
    ],
  ])(`%s → %s`, (_name, ctx, expected) => {
    expect(buildContextPromptGuidance(ctx)).toContain(expected);
  });
});

describe("buildContextSection", () => {
  const fullContext = nodeContext({
    confidence: "high",
    graphNeighbors: ["g1", "g2"],
    neighborBuckets: { empty: [], imports: ["a/b.ts"] },
    neighborPaths: ["a/c.ts"],
    nextSuggestedPaths: ["a/d.ts"],
    recommendedActions: ["extract helper"],
    reviewPriority: { level: "high", reason: "hot path" },
    sourcePaths: ["a/b.ts"],
    summary: ["handles", "billing"],
  });

  it("renders an empty string when there is no node context or context block", () => {
    const input: FileActionInput = {
      branch: "main",
      content: "code",
      language: "ts",
      path: "src/a.ts",
      repoId: "r1",
      workspaceId: "w1",
    };
    expect(buildContextSection(input)).toBe("");
    expect(buildContextSection({ ...input, contextBlock: "   " })).toBe("");
  });

  it("renders every labeled section with data present", () => {
    const input: FileActionInput = {
      branch: "main",
      content: "code",
      contextBlock: "context data",
      language: "ts",
      nodeContext: fullContext,
      path: "src/billing.ts",
      repoId: "r1",
      workspaceId: "w1",
    };

    const section = buildContextSection(input);
    const expectedLabels = [
      "<repository_context>",
      "</repository_context>",
      "Node title: Billing service",
      "Node role: service",
      "Node confidence: high",
      "Why important: processes payments",
      "Review priority: high - hot path",
      "Recommended actions: extract helper",
      "Next suggested paths: a/d.ts",
      "Neighbor paths: a/c.ts",
      "Graph neighbors: g1, g2",
      "Source paths: a/b.ts",
      "imports: a/b.ts",
      "Node summary: handles billing",
      "[Context Block]\ncontext data",
    ];
    for (const label of expectedLabels) {
      expect(section).toContain(label);
    }
    expect(section).not.toContain("empty:");
  });
});

describe("getNonActionableReason", () => {
  it.each([
    [".env", "anything", "The file looks sensitive"],
    ["src/assets/logo.svg", "anything", "asset, vendored dependency, or build artifact"],
    ["node_modules/a/index.js", "anything", "asset, vendored dependency, or build artifact"],
    ["src/generated/types.ts", "anything", "The file looks generated"],
    ["package-lock.json", "anything", "low-signal lock or build metadata"],
  ])(`%s → message contains %s`, (path, content, expected) => {
    expect(getNonActionableReason(path, content)).toContain(expected);
  });

  it("flags minified content only when the path is otherwise actionable", () => {
    expect(getNonActionableReason("src/index.ts", "a".repeat(3000))).toContain(
      "minified or machine-packed",
    );
  });

  it("returns null for an actionable file and appends the context qualifier otherwise", () => {
    expect(getNonActionableReason("src/index.ts", "const x = 1;")).toBeNull();
    const withContext = getNonActionableReason(".env", "x", nodeContext({ sourcePaths: ["a.ts"] }));
    expect(withContext).toContain(Q.nodeLight);
  });
});

describe("fallback builders and markdown", () => {
  it("buildAuditFallback returns a low-confidence empty result", () => {
    expect(buildAuditFallback("src/a.ts", "no evidence")).toEqual<QuickFileAuditResult>({
      confidence: "low",
      issues: [],
      path: "src/a.ts",
      strengths: [],
      suggestions: [],
      summary: "no evidence",
    });
  });

  it("buildDocumentFallback returns a low-confidence empty doc preview", () => {
    expect(buildDocumentFallback("src/a.ts", "outline")).toEqual({
      confidence: "low",
      documentation: "outline",
      edits: [],
      path: "src/a.ts",
      summary: "outline",
    });
  });

  it("formatQuickFileAuditMarkdown renders sections only when non-empty", () => {
    const minimal: QuickFileAuditResult = {
      confidence: "low",
      issues: [],
      path: "src/a.ts",
      strengths: [],
      suggestions: [],
      summary: "short summary",
    };
    expect(formatQuickFileAuditMarkdown(minimal)).toBe(
      "# Quick File Audit\n**Path:** `src/a.ts`\n**Confidence:** low\n\nshort summary",
    );
    const full: QuickFileAuditResult = {
      ...minimal,
      confidence: "high",
      issues: ["memory leak"],
      strengths: ["uses hooks"],
      suggestions: ["add cleanup"],
      summary: "summary",
    };
    const markdown = formatQuickFileAuditMarkdown(full);
    expect(markdown).toContain("## Strengths\n- uses hooks");
    expect(markdown).toContain("## Issues\n- memory leak");
    expect(markdown).toContain("## Suggestions\n- add cleanup");
  });

  it("separates each rendered section with exactly one blank line", () => {
    const full: QuickFileAuditResult = {
      confidence: "high",
      issues: ["memory leak"],
      path: "src/a.ts",
      strengths: ["uses hooks"],
      suggestions: ["add cleanup"],
      summary: "summary",
    };
    expect(formatQuickFileAuditMarkdown(full)).toBe(
      [
        "# Quick File Audit",
        "**Path:** `src/a.ts`",
        "**Confidence:** high",
        "",
        "summary",
        "",
        "## Strengths",
        "- uses hooks",
        "",
        "## Issues",
        "- memory leak",
        "",
        "## Suggestions",
        "- add cleanup",
      ].join("\n"),
    );
  });
});

describe("isProbablyMinifiedContent decision boundaries", () => {
  const CASES: Array<[string, string, boolean]> = [
    // 1900 chars is below the 2000-char floor; the single line is long but must not be flagged.
    ["1900-char single line", "a".repeat(1900), false],
    // Raw content is 2150 chars ending in padding; trim() brings it to 1950 and under the floor.
    [
      "padding pushes raw length over the floor but trimmed length stays under",
      `${" ".repeat(100)}${"a".repeat(1950)}${" ".repeat(100)}`,
      false,
    ],
    // Only the first 8000 chars are sampled; a 3000-char line after the window must not count.
    [
      "long line past the 8000-char sample window is ignored",
      `${"a\n".repeat(4000)}${"b".repeat(3000)}`,
      false,
    ],
    // 3 lines, len 4202. newlineCount is lines.length - 1 (2) and len > 4000, so minified.
    [
      "three 1400-char lines with 400 spaces each",
      Array.from({ length: 3 }, () => spacedLine(1400, 400)).join("\n"),
      true,
    ],
    // No newlines, len 2000: the >1800 longest-line rule fires even at a 0.125 whitespace ratio.
    ["single 2000-char line with 250 spaces", spacedLine(2000, 250), true],
    // Exactly 1800 chars on the longest line, len 2101: >1800 is false and ratio 0.095 >= 0.08.
    [
      "1800-char line with 199 spaces plus a second line",
      `${spacedLine(1800, 199)}\n${"a".repeat(300)}`,
      false,
    ],
    // 5 lines, len 5004, longest 1000: newlineCount > 3 so the short-line rule must not fire.
    ["five 1000-char lines", manyLines(1000, 5), false],
    // 4 lines, 3 newlines, len 4403 > 4000: the <= 3 boundary includes exactly 3 newlines.
    ["four 1100-char lines", manyLines(1100, 4), true],
    // 4 lines, 3 newlines, len exactly 4000: len > 4000 is strict.
    [
      "four lines totalling exactly 4000 chars",
      ["a".repeat(1000), "a".repeat(1000), "a".repeat(1000), "a".repeat(997)].join("\n"),
      false,
    ],
    // 5 lines, longest exactly 1200: > 1200 is strict.
    ["five 1200-char lines", manyLines(1200, 5), false],
    // 2100 chars total with 168 whitespace chars: ratio is exactly 0.08, and < 0.08 is strict.
    [
      "2100-char sample with exactly 8% whitespace",
      `${spacedLine(1700, 167)}\n${"a".repeat(399)}`,
      false,
    ],
    // 1500 chars incl 200 spaces, then a 600-char line: total ratio 0.0956 keeps the rule off.
    [
      "single 1500-char line with 200 spaces plus a second line",
      `${spacedLine(1500, 200)}\n${"a".repeat(600)}`,
      false,
    ],
    // Tabs count as whitespace; 200 tabs + the newline give ratio 0.0956.
    [
      "single 1500-char line with 200 tabs plus a second line",
      `${"a".repeat(100)}${"\t".repeat(200)}${"a".repeat(1200)}\n${"a".repeat(600)}`,
      false,
    ],
    // Newlines count as whitespace; 301 newlines in 2301 chars give ratio 0.131.
    [
      "1300-char line followed by 301 newlines",
      `${"a".repeat(1300)}${"\n".repeat(301)}${"b".repeat(700)}`,
      false,
    ],
    // Carriage returns count as whitespace; 300 CRs + the newline give ratio 0.143.
    [
      "1700-char line with 300 carriage returns plus a second line",
      `${"a".repeat(100)}${"\r".repeat(300)}${"a".repeat(1300)}\n${"b".repeat(400)}`,
      false,
    ],
  ];

  it.each(CASES)("%s", (_name, content, expected) => {
    expect(isProbablyMinifiedContent(content)).toBe(expected);
  });
});

describe("getContextStrength signal aggregation", () => {
  const CASES: Array<[string, FileActionNodeContext, string]> = [
    // 10 source paths + 1 non-empty bucket of 2 keys = 11 → moderate; counting the empty bucket gives 12.
    [
      "empty bucket does not raise the signal count",
      nodeContext({ neighborBuckets: { a: ["x"], b: [] }, sourcePaths: paths(10) }),
      "moderate",
    ],
    // 10 source paths + 2 non-empty buckets = 12 → strong; counting only empty buckets gives 10.
    [
      "two non-empty buckets raise a 10-signal context to strong",
      nodeContext({ neighborBuckets: { a: ["x"], b: ["y"] }, sourcePaths: paths(10) }),
      "strong",
    ],
    // 11 source paths + 1 bucket = 12 → strong; subtracting the bucket term gives 10.
    [
      "bucket term adds to the signal count",
      nodeContext({ neighborBuckets: { a: ["x"] }, sourcePaths: paths(11) }),
      "strong",
    ],
    // 10 source paths + 2 recommended actions = 12 → strong; subtracting them gives 8.
    [
      "recommended actions add to the signal count",
      nodeContext({ recommendedActions: ["a", "b"], sourcePaths: paths(10) }),
      "strong",
    ],
    // 10 source paths + 2 next paths = 12 → strong; subtracting them gives 8.
    [
      "next suggested paths add to the signal count",
      nodeContext({ nextSuggestedPaths: ["a", "b"], sourcePaths: paths(10) }),
      "strong",
    ],
    // 10 source paths + 2 neighbor paths = 12 → strong; subtracting them gives 8.
    [
      "neighbor paths add to the signal count",
      nodeContext({ neighborPaths: ["a", "b"], sourcePaths: paths(10) }),
      "strong",
    ],
  ];

  it.each(CASES)("%s", (_name, ctx, expected) => {
    expect(getContextStrength(ctx)).toBe(expected);
  });
});

describe("context prompt guidance exact copy", () => {
  const STRICT_ENUM_GUARD =
    'CRITICAL: The JSON property "confidence" MUST be set exactly to a literal string value: "high", "medium", or "low". Do not invent other strings.';

  const CASES: Array<[string, undefined | FileActionNodeContext, string]> = [
    [
      "no context",
      undefined,
      `No repository node context is available. Stay file-local and avoid broad architectural claims. Set the JSON "confidence" field strictly to "low" or "medium". ${STRICT_ENUM_GUARD}`,
    ],
    [
      "strong graph-backed",
      nodeContext({ graphNeighbors: ["g", "g2"], sourcePaths: paths(10) }),
      `Strong graph-backed repository context is available. You may use nearby structural neighbors and selected-node relationships when explaining impact or responsibilities. Still avoid claims that are not supported by the provided file and context block. ${STRICT_ENUM_GUARD}`,
    ],
    [
      "moderate graph-backed",
      nodeContext({ graphNeighbors: ["g"], sourcePaths: paths(6) }),
      `Moderate graph-backed repository context is available. Use structural-neighbor hints carefully, but keep conclusions anchored to the current file. Set the JSON "confidence" field strictly to "medium". ${STRICT_ENUM_GUARD}`,
    ],
    [
      "light graph-backed",
      nodeContext({ graphNeighbors: ["g"] }),
      `Only light graph-backed context is available. Treat repository-level relationships as hints rather than strong facts. Set the JSON "confidence" field strictly to "low" or "medium". ${STRICT_ENUM_GUARD}`,
    ],
    [
      "strong node-level",
      nodeContext({ sourcePaths: paths(12) }),
      `Node-level repository context is available, but it is not graph-backed. You may use it to frame likely role and surrounding concerns, but avoid overstating dependency relationships. Set the JSON "confidence" field strictly to "medium". ${STRICT_ENUM_GUARD}`,
    ],
    [
      "moderate node-level",
      nodeContext({ sourcePaths: paths(7) }),
      `Node-level repository context is available, but it is not graph-backed. You may use it to frame likely role and surrounding concerns, but avoid overstating dependency relationships. Set the JSON "confidence" field strictly to "medium". ${STRICT_ENUM_GUARD}`,
    ],
    [
      "light node-level",
      nodeContext({ sourcePaths: paths(1) }),
      `Only light node-level repository context is available. Keep the result conservative and mostly file-local. Set the JSON "confidence" field strictly to "low". ${STRICT_ENUM_GUARD}`,
    ],
  ];

  it.each(CASES)("%s guidance is exact", (_name, ctx, expected) => {
    expect(buildContextPromptGuidance(ctx)).toBe(expected);
  });
});

describe("buildContextSection omitted fields and separators", () => {
  function section(nodeContextValue?: FileActionNodeContext): string {
    return buildContextSection({
      branch: "main",
      content: "code",
      language: "ts",
      nodeContext: nodeContextValue,
      path: "src/a.ts",
      repoId: "r1",
      workspaceId: "w1",
    });
  }

  it("omits every optional line when only the required node fields exist", () => {
    expect(section(nodeContext())).toBe(
      [
        "<repository_context>",
        "Node title: Billing service",
        "Node role: service",
        "Node confidence: medium",
        "Why important: processes payments",
        "</repository_context>",
      ].join("\n"),
    );
  });

  it("omits an empty recommended-action style field instead of printing an empty label", () => {
    const ctx = nodeContext({
      graphNeighbors: [],
      neighborBuckets: {},
      neighborPaths: [],
      nextSuggestedPaths: [],
      recommendedActions: [],
      sourcePaths: [],
      summary: [],
    });
    const rendered = section(ctx);
    for (const label of [
      "Recommended actions:",
      "Next suggested paths:",
      "Neighbor paths:",
      "Graph neighbors:",
      "Source paths:",
      "Node summary:",
    ]) {
      expect(rendered).not.toContain(label);
    }
    expect(rendered).toBe(
      [
        "<repository_context>",
        "Node title: Billing service",
        "Node role: service",
        "Node confidence: medium",
        "Why important: processes payments",
        "</repository_context>",
      ].join("\n"),
    );
  });

  it("joins multi-value lists with their documented separators and skips empty buckets", () => {
    const ctx = nodeContext({
      graphNeighbors: ["g1", "g2"],
      neighborBuckets: { empty: [], imports: ["a/b.ts", "a/h.ts"] },
      neighborPaths: ["a/c.ts", "a/f.ts"],
      nextSuggestedPaths: ["a/d.ts", "a/e.ts"],
      recommendedActions: ["extract helper", "add tests"],
      reviewPriority: { level: "high", reason: "hot path" },
      sourcePaths: ["a/b.ts", "a/g.ts"],
      summary: ["handles", "billing"],
    });
    expect(section(ctx)).toBe(
      [
        "<repository_context>",
        "Node title: Billing service",
        "Node role: service",
        "Node confidence: medium",
        "Why important: processes payments",
        "Review priority: high - hot path",
        "Recommended actions: extract helper; add tests",
        "Next suggested paths: a/d.ts, a/e.ts",
        "Neighbor paths: a/c.ts, a/f.ts",
        "Graph neighbors: g1, g2",
        "Source paths: a/b.ts, a/g.ts",
        "imports: a/b.ts, a/h.ts",
        "Node summary: handles billing",
        "</repository_context>",
      ].join("\n"),
    );
  });
});

describe("scoreSearchMatch boundaries", () => {
  it("requires every haystack value to match for prefix and partial credit", () => {
    // "auth" is a prefix of the first value only: one of many is enough (8, not 4 or 0).
    expect(scoreSearchMatch(["auth"], ["auth-service", "billing"])).toBe(8);
    // "auth" is a substring of the first value only: one of many is enough (4, not 0).
    expect(scoreSearchMatch(["auth"], ["my-auth", "billing"])).toBe(4);
  });

  it("returns 0 when any term fails, even after an earlier term scored", () => {
    expect(scoreSearchMatch(["auth"], ["auth"])).toBe(12);
    // "zzz" fails after "auth" already scored 12; one miss must zero the whole result.
    expect(scoreSearchMatch(["auth", "zzz"], ["auth"])).toBe(0);
  });

  it("drops blank values before scoring", () => {
    // The only value is blank, so the haystack is empty and a blank term has nothing to match.
    expect(scoreSearchMatch([""], [""])).toBe(0);
  });
});

describe("dedupeSearchResults ranking and cap", () => {
  it("keeps the highest-scoring duplicate even when it appears later", () => {
    const results = [searchResult("r1", "zzz-old", 3), searchResult("r1", "aaa-best", 10)];
    expect(dedupeSearchResults(results)).toEqual([searchResult("r1", "aaa-best", 10)]);
  });

  it("returns at most 20 results, best scores first", () => {
    const results = Array.from({ length: 22 }, (_, i) =>
      searchResult(`r${i}`, `label-${String(i).padStart(2, "0")}`, i + 1),
    );
    const ranked = dedupeSearchResults(results);
    expect(ranked).toHaveLength(20);
    expect(ranked[0]?.label).toBe("label-21");
    expect(ranked[19]?.label).toBe("label-02");
  });
});
