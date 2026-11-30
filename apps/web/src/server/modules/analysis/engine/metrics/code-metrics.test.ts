import { presetCanary } from "@secretlint/core/builtin";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { taskLogger } from "@/server/utils/task-logger";

import type * as CodeCounterModule from "./code-counter";
import { calculateCodeMetrics } from "./code-metrics";

const secretlint = vi.hoisted(() => ({
  lintSource: vi.fn(),
}));

vi.mock("@secretlint/core", () => ({
  lintSource: secretlint.lintSource,
}));

vi.mock("@/server/core/app-logger", () => ({
  appLogger: {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock("@/server/utils/task-logger", () => ({
  taskLogger: {
    info: vi.fn(),
    log: vi.fn(),
    success: vi.fn(),
    warn: vi.fn(),
  },
}));

const SECRET_FINDINGS = [
  { line: 2, message: "API key detected", severity: "error" },
  { message: "Suspicious token", severity: "warning" },
  { line: 1, message: "not a finding", severity: "info" },
  { line: 3, message: "not a finding either", severity: "hint" },
];

beforeEach(() => {
  vi.mocked(taskLogger.info).mockClear();
  secretlint.lintSource.mockReset();
  secretlint.lintSource.mockImplementation(async (source: { source: { content: string } }) => {
    if (source.source.content.includes("ANALYZER_FAIL")) {
      throw new Error("secretlint analyzer failed");
    }
    const secretCount = /SECRETS_(\d+)/u.exec(source.source.content);
    if (secretCount != null) {
      const count = Number(secretCount[1]);
      return {
        messages: Array.from({ length: count }, (_unused, index) => ({
          line: index + 1,
          message: `secret ${index + 1}`,
          severity: "error",
        })),
      };
    }
    if (source.source.content.includes("/* header */")) {
      return { messages: SECRET_FINDINGS };
    }
    return { messages: [] };
  });
});

describe("calculateCodeMetrics", () => {
  it("scans each file, keeps error and warning findings, and sums the per-file counters", async () => {
    const metrics = await calculateCodeMetrics([
      {
        content: "/* header */\nbody { color: red; }\n/* TODO: restyle */",
        path: "src/app.css",
      },
      { content: '{"ok": true}', path: "data/config.json" },
      { content: "alpha\nbeta", path: "data/notes.xyz" },
    ]);

    expect(metrics.securityScanStatus).toBe("ok");
    expect(metrics.securityScore).toBe(76);
    expect(metrics.securityFindings).toEqual([
      { line: 2, message: "API key detected", path: "src/app.css", severity: "error" },
      { line: undefined, message: "Suspicious token", path: "src/app.css", severity: "warning" },
    ]);

    // CSS: 1 source + 2 comments, JSON: 1 source, unknown: 2 source.
    expect(metrics.totalLoc).toBe(6);
    expect(metrics.languages).toEqual([
      { color: "#cccccc", lines: 2, name: "XYZ" },
      { color: "#663399", lines: 1, name: "CSS" },
      { color: "#292929", lines: 1, name: "JSON" },
    ]);
    expect(metrics.analysisCoverage).toMatchObject({
      heuristicFiles: 3,
      languagesByMode: { heuristic: ["CSS", "JSON", "XYZ"] },
      parserCoveragePercent: 0,
      totalFiles: 3,
    });
    expect(metrics.changeCoupling).toEqual([]);
    expect(metrics.churnHotspots).toEqual([]);
    expect(metrics.teamRoles).toEqual([]);
    expect(metrics.maintenanceStatus).toBe("active");
    expect(secretlint.lintSource.mock.calls[0]?.[0]).toMatchObject({
      source: { contentType: "text", filePath: "src/app.css" },
    });
  });

  it("keeps the healthy files when one analyzer call throws, and caps the score", async () => {
    const metrics = await calculateCodeMetrics([
      {
        content: "/* header */\nbody { color: red; }",
        path: "src/app.css",
      },
      { content: "ANALYZER_FAIL", path: "src/broken.css" },
    ]);

    expect(metrics.securityScanStatus).toBe("partial");
    expect(metrics.securityScore).toBe(60);
    expect(metrics.securityFindings).toEqual([
      { line: 2, message: "API key detected", path: "src/app.css", severity: "error" },
      { line: undefined, message: "Suspicious token", path: "src/app.css", severity: "warning" },
    ]);
    // The broken file contributes its raw line count; one failing analyzer does not drop it.
    expect(metrics.totalLoc).toBe(3);
    expect(metrics.languages).toEqual([{ color: "#663399", lines: 2, name: "CSS" }]);
  });

  it("reports a clean scan as ok with a full score, unlike the analyzer fallback", async () => {
    const metrics = await calculateCodeMetrics([
      { content: '{"ok": true}', path: "data/config.json" },
    ]);

    expect(metrics.securityScanStatus).toBe("ok");
    expect(metrics.securityFindings).toEqual([]);
    expect(metrics.securityScore).toBe(100);
    expect(metrics.techDebtScore).toBe(82);
  });

  it("scores clean scans by the issue weight and clamps at both ends", async () => {
    const scoreFor = async (count: number) => {
      const metrics = await calculateCodeMetrics([
        { content: `SECRETS_${count}`, path: "src/secret.css" },
      ]);
      return { score: metrics.securityScore, status: metrics.securityScanStatus };
    };

    await expect(scoreFor(0)).resolves.toEqual({ score: 100, status: "ok" });
    await expect(scoreFor(1)).resolves.toEqual({ score: 88, status: "ok" });
    await expect(scoreFor(3)).resolves.toEqual({ score: 64, status: "ok" });
    await expect(scoreFor(9)).resolves.toEqual({ score: 0, status: "ok" });
  });

  it("caps a partial scan below the ceiling when the issue weight dominates", async () => {
    const metrics = await calculateCodeMetrics([
      { content: "SECRETS_5", path: "src/secret.css" },
      { content: "ANALYZER_FAIL", path: "src/broken.css" },
    ]);

    expect(metrics.securityScanStatus).toBe("partial");
    expect(metrics.securityScore).toBe(40);
    expect(metrics.securityFindings).toHaveLength(5);
  });

  it("returns the exact partial security result when every analyzer call fails", async () => {
    const metrics = await calculateCodeMetrics([
      { content: "ANALYZER_FAIL", path: "src/broken.css" },
    ]);

    expect(metrics.securityScanStatus).toBe("partial");
    expect(metrics.securityFindings).toEqual([]);
    expect(metrics.securityScore).toBe(60);
  });

  it("keeps the API surface separate from routes and converts size to KB", async () => {
    const content = `@GET\n${"x".repeat(1495)}`;

    const metrics = await calculateCodeMetrics([{ content, path: "src/app.dart" }]);

    expect(metrics.apiSurface).toBe(1);
    expect(metrics.routeInventory?.estimatedOperations).toBe(0);
    expect(metrics.totalSizeKb).toBe(1);
  });

  it("reports progress at the 40-file boundary and after the final batch", async () => {
    const files = Array.from({ length: 48 }, (_unused, index) => ({
      content: `{"i":${index}}`,
      path: `src/file-${index}.json`,
    }));

    const metrics = await calculateCodeMetrics(files);

    const progress = vi
      .mocked(taskLogger.info)
      .mock.calls.map(([message]) => message)
      .filter((message) => message.startsWith("Metrics: Processed"));
    expect(progress).toEqual([
      "Metrics: Processed 40/48 files...",
      "Metrics: Processed 48/48 files...",
    ]);
    expect(metrics.fileCount).toBe(48);
    expect(metrics.totalLoc).toBe(48);
  });

  it("sorts the detected tech stack alphabetically", async () => {
    const metrics = await calculateCodeMetrics([
      {
        content: '{"dependencies":{"react":"1","express":"1","hono":"1"}}',
        path: "package.json",
      },
    ]);

    expect(metrics.techStack).toEqual(["Configuration-Driven Setup", "Express", "Hono", "React"]);
  });

  it("falls back to raw line counting when the source-stats parser throws", async () => {
    vi.resetModules();
    vi.doMock("./code-counter", async (importOriginal) => {
      const actual = await importOriginal<typeof CodeCounterModule>();
      return {
        ...actual,
        countSourceStats: (content: string, extension: string) => {
          if (extension === "explode") {
            throw new Error("source parser exploded");
          }
          return actual.countSourceStats(content, extension);
        },
      };
    });

    try {
      const { calculateCodeMetrics: calculateWithBrokenParser } = await import("./code-metrics");
      const metrics = await calculateWithBrokenParser([
        { content: "// a\n// b", path: "src/explode.explode" },
        { content: '{"ok": true}', path: "data/config.json" },
      ]);

      // Broken parser: 2 raw lines and no comments/todos; the healthy file still counts.
      expect(metrics.totalLoc).toBe(3);
      expect(metrics.languages).toEqual([
        { color: "#cccccc", lines: 2, name: "EXPLODE" },
        { color: "#292929", lines: 1, name: "JSON" },
      ]);

      const config = secretlint.lintSource.mock.calls[0]?.[0]?.options.config;
      expect(config?.rules).toHaveLength(1);
      expect(config?.rules[0]?.id).toBe(presetCanary.meta.id);
      expect(config?.rules[0]?.options).toEqual({});
      expect(config?.rules[0]?.rule).toBe(presetCanary);
    } finally {
      vi.doUnmock("./code-counter");
      vi.resetModules();
    }
  });
});
