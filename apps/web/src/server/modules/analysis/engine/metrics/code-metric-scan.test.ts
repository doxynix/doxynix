import { describe, expect, it } from "vitest";

import { aggregateScanResults, type FileScanResult } from "./code-metric-scan";

function makeResult(params: {
  comments: number;
  complexity: number;
  maxNesting: number;
  mode: "heuristic" | "tree-sitter" | "typescript-ast";
  path: string;
  prettyName: string;
  securityIssues: number;
  securityScanStatus: "ok" | "partial";
  size: number;
  source: number;
  todos: number;
}): FileScanResult {
  return {
    comments: params.comments,
    complexity: params.complexity,
    maxNesting: params.maxNesting,
    normalizedPath: params.path,
    prettyName: params.prettyName,
    securityFindings:
      params.securityIssues > 0
        ? [{ line: 1, message: "issue", path: params.path, severity: "warning" }]
        : [],
    securityIssues: params.securityIssues,
    securityScanStatus: params.securityScanStatus,
    signal: {
      analysisMode: params.mode,
    } as any,
    size: params.size,
    source: params.source,
    todos: params.todos,
  };
}

describe("aggregateScanResults", () => {
  it("aggregates totals, parser coverage, and the most complex files", () => {
    const results = [
      makeResult({
        comments: 5,
        complexity: 80,
        maxNesting: 9,
        mode: "typescript-ast",
        path: "src/server/core/service.ts",
        prettyName: "TypeScript",
        securityIssues: 1,
        securityScanStatus: "partial",
        size: 500,
        source: 50,
        todos: 2,
      }),
      makeResult({
        comments: 2,
        complexity: 42,
        maxNesting: 4,
        mode: "tree-sitter",
        path: "src/server/utils/cleanup.ts",
        prettyName: "TypeScript",
        securityIssues: 1,
        securityScanStatus: "ok",
        size: 400,
        source: 30,
        todos: 1,
      }),
      makeResult({
        comments: 0,
        complexity: 10,
        maxNesting: 2,
        mode: "heuristic",
        path: "docs/guide.md",
        prettyName: "Markdown",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 200,
        source: 20,
        todos: 0,
      }),
    ];

    const aggregation = aggregateScanResults(results);

    expect(aggregation.totals).toMatchObject({
      comments: 7,
      maxNesting: 9,
      securityIssues: 2,
      size: 1100,
      source: 100,
      todos: 3,
    });
    expect(aggregation.analysisCoverage).toMatchObject({
      parserCoveragePercent: 67,
      totalFiles: 3,
      treeSitterFiles: 1,
      typeScriptAstFiles: 1,
    });
    expect(aggregation.languages.map((language) => language.name)).toEqual([
      "TypeScript",
      "Markdown",
    ]);
    expect(aggregation.mostComplexFiles).toEqual([
      "src/server/core/service.ts",
      "src/server/utils/cleanup.ts",
    ]);
    expect(aggregation.securityScanStatus).toBe("partial");
    expect(aggregation.securityFindings).toHaveLength(2);
  });

  it("falls back to the ranked file list when no file clears the complexity threshold", () => {
    const aggregation = aggregateScanResults([
      makeResult({
        comments: 1,
        complexity: 4,
        maxNesting: 2,
        mode: "heuristic",
        path: "src/server/low-signal.ts",
        prettyName: "UnknownLanguage",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 80,
        source: 12,
        todos: 0,
      }),
    ]);

    expect(aggregation.mostComplexFiles).toEqual(["src/server/low-signal.ts"]);
    expect(aggregation.languages).toEqual([
      expect.objectContaining({ color: "#cccccc", lines: 12, name: "UnknownLanguage" }),
    ]);
    expect(aggregation.securityScanStatus).toBe("ok");
  });

  it("ranks distinct complexity scores and keeps the deepest nesting from any file", () => {
    const aggregation = aggregateScanResults([
      makeResult({
        comments: 0,
        complexity: 1,
        maxNesting: 3,
        mode: "heuristic",
        path: "src/server/one.ts",
        prettyName: "TypeScript",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 1,
        todos: 0,
      }),
      makeResult({
        comments: 0,
        complexity: 2,
        maxNesting: 9,
        mode: "heuristic",
        path: "src/server/two.ts",
        prettyName: "TypeScript",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 1,
        todos: 0,
      }),
      makeResult({
        comments: 0,
        complexity: 3,
        maxNesting: 4,
        mode: "heuristic",
        path: "src/server/three.ts",
        prettyName: "TypeScript",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 1,
        todos: 0,
      }),
    ]);

    expect(aggregation.mostComplexFiles).toEqual([
      "src/server/three.ts",
      "src/server/two.ts",
      "src/server/one.ts",
    ]);
    expect(aggregation.totals.maxNesting).toBe(9);
  });

  it("caps the focused threshold at 8 and keeps only scores at or above the percentile", () => {
    const aggregation = aggregateScanResults([
      makeResult({
        comments: 0,
        complexity: 9,
        maxNesting: 1,
        mode: "heuristic",
        path: "src/server/low.ts",
        prettyName: "TypeScript",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 1,
        todos: 0,
      }),
      makeResult({
        comments: 0,
        complexity: 10,
        maxNesting: 1,
        mode: "heuristic",
        path: "src/server/mid.ts",
        prettyName: "TypeScript",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 1,
        todos: 0,
      }),
      makeResult({
        comments: 0,
        complexity: 11,
        maxNesting: 1,
        mode: "heuristic",
        path: "src/server/high.ts",
        prettyName: "TypeScript",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 1,
        todos: 0,
      }),
      // Config files are never useful candidates but must not raise the percentile either.
      makeResult({
        comments: 0,
        complexity: 100,
        maxNesting: 1,
        mode: "heuristic",
        path: "vite.config.ts",
        prettyName: "TypeScript",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 1,
        todos: 0,
      }),
    ]);

    // Useful scores 9,10,11 -> p85 = 10 -> focused threshold 10 -> mid and high only.
    expect(aggregation.mostComplexFiles).toEqual(["src/server/high.ts", "src/server/mid.ts"]);
  });

  it("keeps the file score stable and records per-function complexity separately", () => {
    const scan = aggregateScanResults([
      {
        comments: 0,
        complexity: 3,
        maxNesting: 2,
        normalizedPath: "src/a.ts",
        prettyName: "TypeScript",
        securityFindings: [],
        securityIssues: 0,
        securityScanStatus: "ok",
        signal: {
          analysisMode: "tree-sitter",
          apiSurface: 0,
          complexityMetrics: { complexity: 3, maxNesting: 2 },
          confidence: 80,
          entrypointHint: false,
          exports: 0,
          functionComplexities: [
            { complexity: 1, line: 1, maxNesting: 1, name: "a" },
            { complexity: 2, line: 2, maxNesting: 2, name: "b" },
          ],
          imports: [],
          path: "src/a.ts",
          source: "extraction",
          symbols: [],
        },
        size: 100,
        source: 10,
        todos: 0,
      },
    ]);

    expect(scan.mostComplexFiles).toEqual(["src/a.ts"]);
    expect(scan.fileSignalsByPath.get("src/a.ts")?.functionComplexities).toHaveLength(2);
  });

  it("sorts the language list of every analysis mode alphabetically", () => {
    const aggregation = aggregateScanResults([
      makeResult({
        comments: 0,
        complexity: 1,
        maxNesting: 1,
        mode: "heuristic",
        path: "src/zeta.ts",
        prettyName: "Zig",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 1,
        todos: 0,
      }),
      makeResult({
        comments: 0,
        complexity: 1,
        maxNesting: 1,
        mode: "heuristic",
        path: "src/alpha.ts",
        prettyName: "Ada",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 2,
        todos: 0,
      }),
      makeResult({
        comments: 0,
        complexity: 1,
        maxNesting: 1,
        mode: "tree-sitter",
        path: "src/rust.rs",
        prettyName: "Rust",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 4,
        todos: 0,
      }),
      makeResult({
        comments: 0,
        complexity: 1,
        maxNesting: 1,
        mode: "tree-sitter",
        path: "src/clojure.clj",
        prettyName: "Clojure",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 4,
        todos: 0,
      }),
      makeResult({
        comments: 0,
        complexity: 1,
        maxNesting: 1,
        mode: "typescript-ast",
        path: "src/zeta.ts",
        prettyName: "Zig",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 5,
        todos: 0,
      }),
      makeResult({
        comments: 0,
        complexity: 1,
        maxNesting: 1,
        mode: "typescript-ast",
        path: "src/beta.ts",
        prettyName: "Ada",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 6,
        todos: 0,
      }),
    ]);

    expect(aggregation.analysisCoverage.languagesByMode).toEqual({
      heuristic: ["Ada", "Zig"],
      treeSitter: ["Clojure", "Rust"],
      typeScriptAst: ["Ada", "Zig"],
    });
    expect(aggregation.analysisCoverage).toMatchObject({
      heuristicFiles: 2,
      parserCoveragePercent: 67,
      totalFiles: 6,
      treeSitterFiles: 2,
      typeScriptAstFiles: 2,
    });
    // Insertion order is Zig, Ada, Rust, Clojure; lines sort descending, ties keep insertion order.
    expect(aggregation.languages).toEqual([
      { color: "#02f88c", lines: 8, name: "Ada" },
      { color: "#ec915c", lines: 6, name: "Zig" },
      { color: "#dea584", lines: 4, name: "Rust" },
      { color: "#db5855", lines: 4, name: "Clojure" },
    ]);
  });

  it("reports zeroed totals and no languages for an empty scan", () => {
    const aggregation = aggregateScanResults([]);

    expect(aggregation.totals).toEqual({
      comments: 0,
      maxNesting: 0,
      securityIssues: 0,
      size: 0,
      source: 0,
      todos: 0,
    });
    expect(aggregation.analysisCoverage).toEqual({
      heuristicFiles: 0,
      languagesByMode: { heuristic: [], treeSitter: [], typeScriptAst: [] },
      parserCoveragePercent: 0,
      totalFiles: 0,
      treeSitterFiles: 0,
      typeScriptAstFiles: 0,
    });
    expect(aggregation.languages).toEqual([]);
    expect(aggregation.mostComplexFiles).toEqual([]);
    expect(aggregation.securityScanStatus).toBe("ok");
  });

  it("caps the fallback most-complex list at the schema limit", () => {
    const results = Array.from({ length: 101 }, (_unused, index) =>
      makeResult({
        comments: 0,
        complexity: 4,
        maxNesting: 1,
        mode: "heuristic",
        path: `src/server/file-${index}.ts`,
        prettyName: "TypeScript",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 10,
        source: 1,
        todos: 0,
      }),
    );

    const aggregation = aggregateScanResults(results);

    expect(aggregation.mostComplexFiles).toHaveLength(100);
    expect(aggregation.mostComplexFiles[0]).toBe("src/server/file-0.ts");
    expect(aggregation.mostComplexFiles.at(-1)).toBe("src/server/file-99.ts");
  });

  it("returns no complex files when no architecture-relevant file qualifies", () => {
    const aggregation = aggregateScanResults([
      makeResult({
        comments: 0,
        complexity: 4,
        maxNesting: 1,
        mode: "heuristic",
        path: "config/app.config.ts",
        prettyName: "Config",
        securityIssues: 0,
        securityScanStatus: "ok",
        size: 50,
        source: 10,
        todos: 0,
      }),
    ]);

    expect(aggregation.mostComplexFiles).toEqual([]);
    expect(aggregation.analysisCoverage.totalFiles).toBe(1);
  });
});
