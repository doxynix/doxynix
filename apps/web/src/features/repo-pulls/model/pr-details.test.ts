import { describe, expect, it } from "vitest";

import type { PRNumber } from "@/entities/pr/model/pr.types";

import { buildImpactStats, buildPrDetailItems } from "./pr-details";

const labels = {
  affectedZones: "zones",
  baseSha: "sha",
  changedFiles: "files",
  created: "created",
  status: "status",
};

const statLabels = {
  findings: "findings",
  fixes: "fixes",
  generatedFixes: "generated",
  nodes: "nodes",
  primaryView: "view",
  primaryViewFallback: "none",
  totalIssues: "issues",
};

const impact = {
  navigationHints: { recommendedView: "map" },
  summary: { affectedFiles: 12, affectedNodes: 8, affectedZones: 3, findings: 4, linkedFixes: 2 },
} as unknown as PRNumber;

const analysis = {
  analysis: {
    baseSha: "abcdef1234567",
    createdAt: new Date("2026-01-02T03:04:05Z"),
    status: "COMPLETED",
  },
} as unknown as PRNumber;

describe("buildPrDetailItems", () => {
  it("keeps the discriminant for every row", () => {
    expect(buildPrDetailItems({ analysis, impact, labels }).map((item) => item.kind)).toEqual([
      "copy",
      "status",
      "number",
      "number",
      "time",
    ]);
  });

  it("carries the full sha so the copy button does not need the analysis object", () => {
    expect(buildPrDetailItems({ analysis, impact, labels })[0]).toEqual({
      kind: "copy",
      label: "sha",
      value: "abcdef1234567",
    });
  });

  it("reads the impact summary counts", () => {
    const items = buildPrDetailItems({ analysis, impact, labels });

    expect(items[2]).toEqual({ kind: "number", label: "files", value: 12 });
    expect(items[3]).toEqual({ kind: "number", label: "zones", value: 3 });
  });

  it("falls back to an empty sha, zeroes and null without data", () => {
    const items = buildPrDetailItems({ analysis: undefined, impact: undefined, labels });

    expect(items).toEqual([
      { kind: "copy", label: "sha", value: "" },
      { kind: "status", label: "status", value: undefined },
      { kind: "number", label: "files", value: 0 },
      { kind: "number", label: "zones", value: 0 },
      { kind: "time", label: "created", value: null },
    ]);
  });
});

describe("buildImpactStats", () => {
  it("keeps the declared order", () => {
    const stats = buildImpactStats({
      commentsCount: 5,
      fixesCount: 2,
      impact,
      labels: statLabels,
    });

    expect(stats.map((stat) => stat.label)).toEqual([
      "nodes",
      "findings",
      "fixes",
      "view",
      "issues",
      "generated",
    ]);
    expect(stats.map((stat) => stat.value)).toEqual([8, 4, 2, "map", 5, 2]);
  });

  it("uses the fallback view when navigation hints have none", () => {
    const stats = buildImpactStats({
      commentsCount: 0,
      fixesCount: 0,
      impact: undefined,
      labels: statLabels,
    });

    expect(stats[3]).toEqual({ label: "view", value: "none" });
  });
});
