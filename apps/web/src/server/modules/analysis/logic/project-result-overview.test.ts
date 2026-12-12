import { describe, expect, it } from "vitest";

import { projectResultOverview } from "./project-result-overview";

const fullResult = {
  complexityScore: 61,
  executive_summary: {
    architecture_style: "Layered modular monolith",
    purpose: "Analyze pull requests without reading the whole repository.",
    stack_details: ["TypeScript", "Next.js", "Postgres"],
  },
  findings: [
    {
      evidence: [{ path: "src/a.ts" }],
      severity: "HIGH",
      summary: "Unbounded list payload",
      title: "Unbounded list",
    },
    {
      evidence: [{ path: "src/b.ts" }],
      severity: "LOW",
      summary: "Missing index",
      title: "Missing index",
    },
  ],
  mainBottlenecks: ["dashboard aggregate", "cold start"],
  mostComplexFiles: ["src/server/core/db.ts", "src/app/page.tsx"],
  onboardingScore: 44,
  repository_facts: [{ title: "f1" }, { title: "f2" }, { title: "f3" }],
  securityScore: 72,
  techDebtScore: 33,
  vulnerabilities: [{ file: "src/s.sql", risk: "HIGH" }],
};

describe("projectResultOverview", () => {
  it("returns an empty JSON object for any unknown shape instead of throwing", () => {
    const unknownInputs: unknown[] = [
      undefined,
      null,
      42,
      "not json",
      [1, 2, 3],
      {},
      { foo: 1, nested: { bar: [1, 2] } },
      () => undefined,
    ];

    for (const input of unknownInputs) {
      expect(projectResultOverview(input)).toBe("{}");
    }
  });

  it("projects a bounded summary of a full result", () => {
    const parsed = JSON.parse(projectResultOverview(fullResult)) as Record<string, unknown>;

    expect(parsed).toStrictEqual({
      architecture_style: "Layered modular monolith",
      counts: {
        findings: 2,
        mostComplexFiles: 2,
        repositoryFacts: 3,
        vulnerabilities: 1,
      },
      mainBottlenecks: ["dashboard aggregate", "cold start"],
      mostComplexFiles: ["src/server/core/db.ts", "src/app/page.tsx"],
      purpose: "Analyze pull requests without reading the whole repository.",
      scores: {
        complexityScore: 61,
        onboardingScore: 44,
        securityScore: 72,
        techDebtScore: 33,
      },
      stack: ["TypeScript", "Next.js", "Postgres"],
      topFindings: [
        {
          description: "Unbounded list payload",
          file: "src/a.ts",
          risk: "HIGH",
          title: "Unbounded list",
        },
        { description: "Missing index", file: "src/b.ts", risk: "LOW", title: "Missing index" },
      ],
      topVulnerabilities: [{ file: "src/s.sql", risk: "HIGH" }],
    });
  });

  it("keeps missing scalars null and absent arrays empty", () => {
    const parsed = JSON.parse(projectResultOverview({ findings: "nope" })) as Record<
      string,
      unknown
    >;

    expect(parsed).toStrictEqual({
      architecture_style: null,
      counts: { findings: 0, mostComplexFiles: 0, repositoryFacts: 0, vulnerabilities: 0 },
      mainBottlenecks: [],
      mostComplexFiles: [],
      purpose: "",
      scores: {
        complexityScore: null,
        onboardingScore: null,
        securityScore: null,
        techDebtScore: null,
      },
      stack: [],
      topFindings: [],
      topVulnerabilities: [],
    });
  });

  it("caps a ~1 MB result at 4096 characters without breaking the JSON", () => {
    const bigResult = {
      complexityScore: 90,
      executive_summary: {
        architecture_style: "x".repeat(20_000),
        purpose: "p".repeat(400_000),
        stack_details: Array.from(
          { length: 200 },
          (_, index) => `stack-${index}-${"s".repeat(500)}`,
        ),
      },
      findings: Array.from({ length: 5000 }, (_, index) => ({
        evidence: [{ path: `src/file-${index}-${"e".repeat(100)}.ts` }],
        severity: "HIGH",
        summary: "d".repeat(2000),
        title: "t".repeat(2000),
      })),
      mainBottlenecks: Array.from(
        { length: 500 },
        (_, index) => `bottleneck-${index}-${"b".repeat(200)}`,
      ),
      mostComplexFiles: Array.from(
        { length: 500 },
        (_, index) => `file-${index}-${"f".repeat(200)}`,
      ),
      vulnerabilities: Array.from({ length: 3000 }, (_, index) => ({
        file: `src/v-${index}-${"v".repeat(200)}.sql`,
        risk: "CRITICAL",
      })),
    };

    expect(JSON.stringify(bigResult).length).toBeGreaterThan(1_000_000);

    const overview = projectResultOverview(bigResult);

    expect(overview.length).toBeLessThanOrEqual(4096);
    expect(() => JSON.parse(overview)).not.toThrow();
  });

  it("stays under the cap and parses when every string field is escape-heavy", () => {
    const control = "\u0000\u0001\u0002\u0003\u0004\u0005\u0006\u0007\b\t\n\u000b\f\r\u000e\u000f";
    const noise = control.repeat(400);

    const escapeHeavy = {
      complexityScore: 12,
      executive_summary: {
        architecture_style: noise,
        purpose: noise,
        stack_details: Array.from({ length: 40 }, () => noise),
      },
      findings: Array.from({ length: 40 }, () => ({
        evidence: [{ path: noise }],
        severity: noise,
        summary: noise,
        title: noise,
      })),
      mainBottlenecks: Array.from({ length: 40 }, () => noise),
      mostComplexFiles: Array.from({ length: 40 }, () => noise),
      vulnerabilities: Array.from({ length: 40 }, () => ({ file: noise, risk: noise })),
    };

    const overview = projectResultOverview(escapeHeavy);

    expect(overview.length).toBeLessThanOrEqual(4096);
    expect(JSON.parse(overview)).toStrictEqual(expect.any(Object));
  });

  it("falls back to the nested scores when a top-level score is not a number", () => {
    const parsed = JSON.parse(
      projectResultOverview({
        complexityScore: "61",
        findings: [],
        scores: { complexityScore: 55 },
      }),
    ) as { scores: { complexityScore: null | number } };

    expect(parsed.scores.complexityScore).toBe(55);
  });

  it("caps the source array before mapping, so junk entries consume a slot", () => {
    const stackDetails = [{}, ...Array.from({ length: 12 }, (_, index) => `stack-${index}`)];
    const parsed = JSON.parse(
      projectResultOverview({ executive_summary: { stack_details: stackDetails } }),
    ) as { stack: string[] };

    expect(parsed.stack).toHaveLength(11);
    expect(parsed.stack.at(-1)).toBe("stack-10");
  });

  it("coerces numeric and boolean text fields into bounded strings", () => {
    const parsed = JSON.parse(
      projectResultOverview({
        findings: [{ description: true, evidence: [{ path: 404 }], risk: 7, title: 42 }],
      }),
    ) as {
      topFindings: Array<{
        description: string;
        file: null | string;
        risk: null | string;
        title: string;
      }>;
    };

    expect(parsed.topFindings).toStrictEqual([
      { description: "true", file: "404", risk: "7", title: "42" },
    ]);
  });

  it("resolves each finding field through its documented fallback", () => {
    const parsed = JSON.parse(
      projectResultOverview({
        findings: [
          {
            evidence: [{ path: "src/a.ts" }],
            severity: "LOW",
            summary: "from summary",
            title: "t1",
          },
          { file: "src/b.ts", severity: "HIGH", title: "t2", whyItMatters: "matters" },
          { description: "explicit", file: "src/c.ts", risk: "CRITICAL" },
          { file: "src/d.ts", severity: "LOW", title: "only title" },
        ],
      }),
    ) as {
      topFindings: Array<{
        description: string;
        file: null | string;
        risk: null | string;
        title: string;
      }>;
    };

    expect(parsed.topFindings).toStrictEqual([
      { description: "from summary", file: "src/a.ts", risk: "LOW", title: "t1" },
      { description: "matters", file: "src/b.ts", risk: "HIGH", title: "t2" },
      { description: "explicit", file: "src/c.ts", risk: "CRITICAL", title: "" },
      { description: "", file: "src/d.ts", risk: "LOW", title: "only title" },
    ]);
  });

  it("zeroes every collection when the payload omitted them", () => {
    const parsed = JSON.parse(projectResultOverview({ complexityScore: 12 })) as {
      counts: Record<string, number>;
      mainBottlenecks: string[];
      mostComplexFiles: string[];
      scores: Record<string, null | number>;
      stack: string[];
      topFindings: unknown[];
      topVulnerabilities: unknown[];
    };

    expect(parsed.counts).toStrictEqual({
      findings: 0,
      mostComplexFiles: 0,
      repositoryFacts: 0,
      vulnerabilities: 0,
    });
    expect(parsed.scores).toStrictEqual({
      complexityScore: 12,
      onboardingScore: null,
      securityScore: null,
      techDebtScore: null,
    });
    expect(parsed.mainBottlenecks).toEqual([]);
    expect(parsed.mostComplexFiles).toEqual([]);
    expect(parsed.stack).toEqual([]);
    expect(parsed.topFindings).toEqual([]);
    expect(parsed.topVulnerabilities).toEqual([]);
  });

  it("returns a zeroed overview for an analysis with no findings, facts or vulnerabilities", () => {
    const parsed = JSON.parse(
      projectResultOverview({ findings: [], repository_facts: [], vulnerabilities: [] }),
    ) as { counts: Record<string, number>; topFindings: unknown[]; topVulnerabilities: unknown[] };

    expect(parsed.counts).toStrictEqual({
      findings: 0,
      mostComplexFiles: 0,
      repositoryFacts: 0,
      vulnerabilities: 0,
    });
    expect(parsed.topFindings).toEqual([]);
    expect(parsed.topVulnerabilities).toEqual([]);
  });

  it("reads every score from the nested scores object and drops non-finite values", () => {
    const nested = JSON.parse(
      projectResultOverview({
        findings: [],
        scores: { complexityScore: 11, onboardingScore: 22, securityScore: 33, techDebtScore: 44 },
      }),
    ) as { scores: Record<string, null | number> };

    expect(nested.scores).toStrictEqual({
      complexityScore: 11,
      onboardingScore: 22,
      securityScore: 33,
      techDebtScore: 44,
    });

    const nonFinite = JSON.parse(
      projectResultOverview({
        complexityScore: Number.POSITIVE_INFINITY,
        findings: [],
        onboardingScore: Number.NaN,
      }),
    ) as { scores: Record<string, null | number> };

    expect(nonFinite.scores.complexityScore).toBeNull();
    expect(nonFinite.scores.onboardingScore).toBeNull();
  });
});

describe("projectResultOverview: recognized blobs", () => {
  it.each([
    "complexityScore",
    "executive_summary",
    "findings",
    "mainBottlenecks",
    "mostComplexFiles",
    "onboardingScore",
    "repository_facts",
    "scores",
    "securityScore",
    "techDebtScore",
    "vulnerabilities",
  ])("recognizes a blob whose only known key is %s", (key) => {
    expect(projectResultOverview({ [key]: [] })).not.toBe("{}");
  });
});

describe("projectResultOverview: text bounds", () => {
  it("truncates each long text field to its documented cap", () => {
    const parsed = JSON.parse(
      projectResultOverview({
        findings: [
          {
            description: "d".repeat(500),
            evidence: [{ path: "f".repeat(500) }],
            risk: "r".repeat(500),
            title: "t".repeat(500),
          },
        ],
        vulnerabilities: [{ file: "v".repeat(500), risk: "q".repeat(500) }],
      }),
    ) as {
      topFindings: Array<{ description: string; file: string; risk: string; title: string }>;
      topVulnerabilities: Array<{ file: string; risk: string }>;
    };

    const finding = parsed.topFindings[0];
    expect(finding?.description).toHaveLength(200);
    expect(finding?.file).toHaveLength(200);
    expect(finding?.risk).toHaveLength(200);
    expect(finding?.title).toHaveLength(200);
    expect(parsed.topVulnerabilities[0]?.file).toHaveLength(200);
    expect(parsed.topVulnerabilities[0]?.risk).toHaveLength(200);
  });

  it("caps topVulnerabilities at three entries", () => {
    const vulnerabilities = Array.from({ length: 5 }, (_, index) => ({
      file: `src/v${index}.sql`,
      risk: "HIGH",
    }));

    const parsed = JSON.parse(projectResultOverview({ vulnerabilities })) as {
      topVulnerabilities: Array<{ file: string }>;
    };

    expect(parsed.topVulnerabilities).toHaveLength(3);
    expect(parsed.topVulnerabilities.map((item) => item.file)).toEqual([
      "src/v0.sql",
      "src/v1.sql",
      "src/v2.sql",
    ]);
  });
});

describe("projectResultOverview: shrink order", () => {
  it("drops findings from the end before surrendering the purpose", () => {
    const findings = Array.from({ length: 5 }, () => ({
      evidence: [{ path: "f".repeat(200) }],
      severity: "r".repeat(200),
      summary: "d".repeat(200),
      title: "t".repeat(200),
    }));

    const parsed = JSON.parse(projectResultOverview({ findings })) as {
      counts: { findings: number };
      topFindings: Array<{ description: string }>;
    };

    expect(parsed.counts.findings).toBe(5);
    expect(parsed.topFindings.length).toBeLessThan(parsed.counts.findings);
    expect(parsed.topFindings[0]?.description).toBe("d".repeat(200));
  });

  it("consumes the purpose before trimming the string lists", () => {
    const big = "x".repeat(200);
    const parsed = JSON.parse(
      projectResultOverview({
        executive_summary: {
          purpose: "p".repeat(400),
          stack_details: Array.from({ length: 12 }, () => big),
        },
        mainBottlenecks: Array.from({ length: 5 }, () => big),
        mostComplexFiles: Array.from({ length: 5 }, () => big),
      }),
    ) as { mainBottlenecks: string[]; purpose: string; stack: string[] };

    expect(parsed.purpose).toBe("");
    expect(parsed.stack.length).toBeGreaterThan(0);
    expect(parsed.stack.length).toBeLessThan(12);
  });

  it("keeps the counts, scores and architecture style when escape-heavy values hit the cap", () => {
    // Every JSON character here expands to six, so this is the worst serialized size a caller can inject.
    const noise =
      "\u0000\u0001\u0002\u0003\u0004\u0005\u0006\u0007\b\t\n\u000b\f\r\u000e\u000f".repeat(40);
    const vulnerability = { file: noise, risk: noise };

    const overview = projectResultOverview({
      complexityScore: 87,
      executive_summary: { architecture_style: noise, purpose: noise },
      findings: [],
      mainBottlenecks: [],
      mostComplexFiles: [],
      vulnerabilities: [vulnerability, vulnerability, vulnerability],
    });

    const parsed = JSON.parse(overview) as {
      architecture_style: string;
      counts: { vulnerabilities: number };
      scores: { complexityScore: number };
      topVulnerabilities: unknown[];
    };

    expect(overview.length).toBeLessThanOrEqual(4096);
    expect(parsed.architecture_style).toBe(noise.slice(0, 200));
    expect(parsed.scores.complexityScore).toBe(87);
    expect(parsed.counts.vulnerabilities).toBe(3);
    expect(parsed.topVulnerabilities.length).toBeLessThan(parsed.counts.vulnerabilities);
  });
});
