import { describe, expect, it } from "vitest";

import { normalizeAiGenerationOutput, normalizeProjectMapOutput } from "./ai-result-normalize";

describe("normalizeAiGenerationOutput", () => {
  it("normalizes a complete raw payload into a typed AI result", () => {
    const result = normalizeAiGenerationOutput({
      analysisRuntime: { architect: { source: "llm", status: "success" } },
      complexityScore: 20,
      executive_summary: {
        architecture_style: "Hexagonal",
        key_innovations: ["typed RPC"],
        purpose: "Automate repository intelligence",
        stack_details: ["TypeScript"],
      },
      findings: [
        {
          category: "security",
          confidence: 90,
          evidence: [{ line: 2.9, path: "src/app.ts" }],
          id: "f1",
          score: 88,
          severity: "CRITICAL",
          summary: "Exposed token",
          title: "Leaked secret",
          whyItMatters: "Production compromise risk",
        },
      ],
      onboarding_guide: { prerequisites: ["node"], setup_steps: ["bun install"] },
      refactoring_targets: [{ description: "Split module", file: "src/b.ts", priority: "HIGH" }],
      repository_facts: [
        { category: "architecture", confidence: "high", detail: "Hono RPC", id: "r1", title: "R1" },
      ],
      sections: {
        api_structure: "REST",
        data_flow: "Request-response",
        infrastructure_and_scaling: {
          bottlenecks: ["single db"],
          concurrency_risks: [],
          statelessness_check: "ok",
        },
        performance_audit: [
          {
            impact: "slow",
            issue: "N+1 query",
            location: "src/a.ts",
            optimization_strategy: "batch",
          },
        ],
        security_audit: { attack_surface_analysis: "public api", risks: ["xss"], score: 7 },
        tech_debt_inventory: [
          { description: "Monolith", remediation_effort: "HIGH", type: "ARCHITECTURAL_ISSUE" },
        ],
      },
      securityScore: 10,
      techDebtScore: 5,
      vulnerabilities: [
        { description: "SQLi", file: "src/a.ts", risk: "HIGH", suggestion: "use params" },
      ],
    });

    expect(result.executive_summary).toEqual({
      architecture_style: "Hexagonal",
      key_innovations: ["typed RPC"],
      purpose: "Automate repository intelligence",
      stack_details: ["TypeScript"],
    });
    expect(result.findings?.[0]).toMatchObject({
      id: "f1",
      score: 88,
      severity: "CRITICAL",
      title: "Leaked secret",
    });
    expect(result.findings?.[0]?.evidence[0]?.line).toBe(2);
    expect(result.refactoring_targets[0]).toMatchObject({ file: "src/b.ts", priority: "HIGH" });
    expect(result.repository_facts?.[0]).toMatchObject({ confidence: "high", id: "r1" });
    expect(result.sections.security_audit.score).toBe(7);
    expect(result.sections.security_audit.risks).toEqual(["xss"]);
    expect(result.sections.tech_debt_inventory?.[0]?.type).toBe("ARCHITECTURAL_ISSUE");
    expect(result.vulnerabilities?.[0]?.risk).toBe("HIGH");
    expect(result.complexityScore).toBe(20);
  });

  it("fills defaults for missing optional sections", () => {
    const result = normalizeAiGenerationOutput({});

    expect(result.executive_summary).toEqual({
      architecture_style: "Layered application architecture",
      key_innovations: [],
      purpose: "Automated repository intelligence report",
      stack_details: [],
    });
    expect(result.onboarding_guide).toEqual({ prerequisites: [], setup_steps: [] });
    expect(result.sections.api_structure).toBe("API surface documented from static scan.");
    expect(result.sections.security_audit.score).toBe(5);
    expect(result.findings).toEqual([]);
  });

  it("clamps security audit and finding scores into their valid ranges", () => {
    const result = normalizeAiGenerationOutput({
      findings: [{ confidence: -10, id: "f1", score: 150, severity: "LOW" }],
      sections: { security_audit: { risks: [], score: 300 } },
    });

    expect(result.findings?.[0]?.confidence).toBe(0);
    expect(result.findings?.[0]?.score).toBe(100);
    expect(result.sections.security_audit.score).toBe(10);
  });

  it("does not emit a semibold key on normalized findings", () => {
    const result = normalizeAiGenerationOutput({
      findings: [{ confidence: 50, id: "f1", severity: "HIGH" }],
    });

    expect(result.findings).toBeDefined();
    expect(result.findings?.[0]).not.toHaveProperty("semibold");
    expect(result.findings?.[0]).toHaveProperty("severity");
  });

  it("falls back to an empty partial result when the payload cannot be validated", () => {
    const result = normalizeAiGenerationOutput({
      executive_summary: { purpose: "kept" },
      findings: [{ effort_to_fix: "WEIRD", id: "f1", severity: "LOW" }],
    });

    expect(result.findings).toEqual([]);
    expect(result.refactoring_targets).toEqual([]);
    expect(result.repository_facts).toEqual([]);
    expect(result.executive_summary.purpose).toBe("kept");
  });

  it("normalizes domain analysis and coerces core entity fields", () => {
    const result = normalizeAiGenerationOutput({
      domain_analysis: {
        business_rules: ["rule", "", 5],
        core_entities: [
          { logic_complexity: "high", name: "Order", responsibility: "pricing" },
          { complexity: "invalid", description: "desc", name: 42 },
          { name: "", responsibility: "" },
        ],
      },
    });

    expect(result.domain_analysis).toEqual({
      business_rules: ["rule", "5"],
      core_entities: [
        { logic_complexity: "HIGH", name: "Order", responsibility: "pricing" },
        { logic_complexity: "MEDIUM", name: "42", responsibility: "desc" },
      ],
    });
  });

  it("drops a non-object domain analysis", () => {
    const result = normalizeAiGenerationOutput({ domain_analysis: "nope" });

    expect(result.domain_analysis).toBeUndefined();
  });

  // breaks when: a non-object entry is coerced into a default-shaped entity instead of being
  // dropped, which would show a phantom domain entity in the product.
  it("drops a core entity that is not an object", () => {
    const result = normalizeAiGenerationOutput({
      domain_analysis: {
        business_rules: [],
        core_entities: ["not-an-object", null, 7, { name: "Order" }],
      },
    });

    expect(result.domain_analysis).toEqual({
      business_rules: [],
      core_entities: [
        { logic_complexity: "MEDIUM", name: "Order", responsibility: "Domain responsibility" },
      ],
    });
  });

  it("treats a non-array core_entities as empty", () => {
    const result = normalizeAiGenerationOutput({
      domain_analysis: { business_rules: [], core_entities: "bad" },
    });

    expect(result.domain_analysis).toEqual({ business_rules: [], core_entities: [] });
  });

  it("normalizes refactoring target aliases, priority and impact", () => {
    const result = normalizeAiGenerationOutput({
      refactoring_targets: [
        { impact_on_health: 12, path: "src/a.ts", priority: "low", summary: "sum" },
        { issue: "iss", location: "src/b.ts", priority: "bogus" },
        { title: "no file" },
      ],
    });

    expect(result.refactoring_targets).toEqual([
      { description: "sum", file: "src/a.ts", impact_on_health: 12, priority: "LOW" },
      { description: "iss", file: "src/b.ts", impact_on_health: undefined, priority: "MEDIUM" },
    ]);
  });

  it("normalizes finding evidence, dropping malformed refs and clamping lines", () => {
    const result = normalizeAiGenerationOutput({
      findings: [
        {
          evidence: [
            null,
            "x",
            { path: "" },
            { line: 0, path: "src/a.ts" },
            { line: 2.9, path: "src/b.ts" },
            { line: "7", path: "src/c.ts" },
          ],
          id: "f1",
          severity: "LOW",
        },
      ],
    });

    const evidence = result.findings?.[0]?.evidence ?? [];
    expect(evidence.map((item) => item.path)).toEqual(["src/a.ts", "src/b.ts", "src/c.ts"]);
    expect(evidence.map((item) => item.line)).toEqual([1, 2, undefined]);
  });

  it("clamps finding scores and confidence at 0 and 100 and falls back for unknown enums", () => {
    const result = normalizeAiGenerationOutput({
      findings: [
        { category: "nonsense", confidence: 0, score: 100, severity: "critical" },
        { confidence: 101, score: -1, severity: "bogus" },
      ],
    });

    expect(result.findings).toHaveLength(2);
    expect(result.findings?.[0]).toMatchObject({
      category: "maintainability",
      confidence: 0,
      id: "finding-1",
      score: 100,
      severity: "CRITICAL",
      summary: "Finding 1",
      title: "Finding 1",
      whyItMatters: "Impacts maintainability or delivery risk.",
    });
    expect(result.findings?.[1]).toMatchObject({ confidence: 100, score: 0, severity: "MODERATE" });
  });

  it("defaults non-numeric finding scores to 50", () => {
    const result = normalizeAiGenerationOutput({
      findings: [{ confidence: "90", score: "88" }],
    });

    expect(result.findings?.[0]).toMatchObject({ confidence: 50, score: 50 });
  });

  it("drops malformed findings and repository facts", () => {
    const result = normalizeAiGenerationOutput({
      findings: [null, "bad"],
      repository_facts: [null, "bad"],
    });

    expect(result.findings).toEqual([]);
    expect(result.repository_facts).toEqual([]);
  });

  it("normalizes repository facts and falls back for unknown enums", () => {
    const result = normalizeAiGenerationOutput({
      repository_facts: [
        { category: "bogus", confidence: "very high" },
        { category: "api", confidence: "HIGH", detail: "detail", title: "Facts" },
        { confidence: 5 },
      ],
    });

    expect(result.repository_facts).toEqual([
      {
        category: "architecture",
        confidence: "medium",
        detail: "Fact 1",
        evidence: [],
        id: "fact-1",
        impact_area: "",
        title: "Fact 1",
      },
      {
        category: "api",
        confidence: "high",
        detail: "detail",
        evidence: [],
        id: "fact-2",
        impact_area: "",
        title: "Facts",
      },
      {
        category: "architecture",
        confidence: "medium",
        detail: "Fact 3",
        evidence: [],
        id: "fact-3",
        impact_area: "",
        title: "Fact 3",
      },
    ]);
  });

  it("normalizes performance audit, tech debt and vulnerabilities with defaults", () => {
    const result = normalizeAiGenerationOutput({
      sections: {
        infrastructure_and_scaling: {},
        performance_audit: [
          {},
          { impact: "slow", issue: "N+1", location: "src/a.ts", optimization_strategy: "batch" },
        ],
        security_audit: { risks: [], score: 0 },
        tech_debt_inventory: [
          {},
          { category: "documentation gap", description: "X", effort: "high" },
        ],
      },
      vulnerabilities: [
        {},
        {
          description: "SQLi",
          file: "src/a.ts",
          line: 12,
          risk: "critical",
          suggestion: "use params",
        },
      ],
    });

    expect(result.sections.infrastructure_and_scaling).toBeUndefined();
    expect(result.sections.performance_audit).toEqual([
      {
        impact: "Potential runtime or scalability impact.",
        issue: "Performance issue 1",
        location: "Repository",
        optimization_strategy: "Inspect the hotspot and apply a targeted optimization.",
      },
      { impact: "slow", issue: "N+1", location: "src/a.ts", optimization_strategy: "batch" },
    ]);
    expect(result.sections.tech_debt_inventory).toEqual([
      { description: "Technical debt item 1", remediation_effort: "MEDIUM", type: "CODE_SMELL" },
      { description: "X", remediation_effort: "HIGH", type: "DOCUMENTATION_GAP" },
    ]);
    expect(result.sections.security_audit.score).toBe(0);
    expect(result.vulnerabilities).toEqual([
      {
        description: "Security finding 1",
        file: "unknown",
        lineHint: undefined,
        risk: "MODERATE",
        suggestion: "Review and remediate the finding.",
      },
      {
        description: "SQLi",
        file: "src/a.ts",
        lineHint: "12",
        risk: "CRITICAL",
        suggestion: "use params",
      },
    ]);
  });

  it("clamps security audit scores at 0 and 10", () => {
    const scoreFor = (score: number) =>
      normalizeAiGenerationOutput({ sections: { security_audit: { risks: [], score } } }).sections
        .security_audit.score;

    expect(scoreFor(0)).toBe(0);
    expect(scoreFor(10)).toBe(10);
    expect(scoreFor(-1)).toBe(0);
    expect(scoreFor(11)).toBe(10);
  });

  it("fills executive summary and onboarding defaults for partial objects", () => {
    const result = normalizeAiGenerationOutput({
      executive_summary: { key_innovations: "typed" },
      onboarding_guide: { setup_steps: "bun" },
    });

    expect(result.executive_summary).toEqual({
      architecture_style: "Layered application architecture",
      key_innovations: [],
      purpose: "Automated repository intelligence report",
      stack_details: [],
    });
    expect(result.onboarding_guide).toEqual({ prerequisites: [], setup_steps: [] });
  });

  it("stringifies non-string scalar fields instead of dropping them", () => {
    const result = normalizeAiGenerationOutput({ findings: [{ summary: 456, title: 123 }] });

    expect(result.findings?.[0]).toMatchObject({ summary: "456", title: "123" });
  });

  it("replaces wrong-typed collections with empty or absent values", () => {
    const result = normalizeAiGenerationOutput({
      findings: "bad",
      repository_facts: "bad",
      sections: { performance_audit: "bad", tech_debt_inventory: "bad" },
      vulnerabilities: "bad",
    });

    expect(result.findings).toEqual([]);
    expect(result.repository_facts).toEqual([]);
    expect(result.sections.performance_audit).toBeUndefined();
    expect(result.sections.tech_debt_inventory).toBeUndefined();
    expect(result.vulnerabilities).toBeUndefined();
  });
});

describe("normalizeProjectMapOutput", () => {
  it("normalizes modules, decisions, language breakdown, and overview", () => {
    const result = normalizeProjectMapOutput({
      key_decisions: ["Adopt Hono"],
      language_breakdown: { frameworks: ["Hono"], primary: "TypeScript" },
      mermaid_graph: "graph TD",
      modules: [
        {
          churn_score: 3,
          complexity_index: 42,
          dependencies: ["src/util.ts"],
          path: "src/app.ts",
          publicExports: ["run"],
          responsibility: "App entry",
          type: "module",
        },
        { path: "", responsibility: "invalid", type: "module" },
      ],
      overview: "Topology",
    });

    expect(result.modules).toHaveLength(1);
    expect(result.modules[0]).toEqual({
      churn_score: 3,
      complexity_index: 42,
      dependencies: ["src/util.ts"],
      external_integrations: [],
      path: "src/app.ts",
      publicExports: ["run"],
      responsibility: "App entry",
      type: "module",
    });
    expect(result.key_decisions?.[0]).toEqual({
      consequences: "Impacts module boundaries and maintenance strategy.",
      decision: "Adopt Hono",
      rationale: "Inferred from repository topology.",
    });
    expect(result.language_breakdown).toMatchObject({
      frameworks: ["Hono"],
      primary: "TypeScript",
    });
    expect(result.mermaid_graph).toBe("graph TD");
    expect(result.overview).toBe("Topology");
  });

  it("uses defaults when the raw input is empty", () => {
    const result = normalizeProjectMapOutput({});

    expect(result.overview).toBe("Repository topology map");
    expect(result.modules).toEqual([]);
    expect(result.mermaid_graph).toBeUndefined();
    expect(result.key_decisions).toBeUndefined();
    expect(result.language_breakdown).toBeUndefined();
  });

  it("extracts an embedded project map from the overview text", () => {
    const result = normalizeProjectMapOutput({
      overview:
        'Architecture overview, "modules":[{"path":"src/app.ts","responsibility":"Entry","type":"module"}]',
    });

    expect(result.overview).toBe("Architecture overview");
    expect(result.modules.map((module) => module.path)).toEqual(["src/app.ts"]);
  });

  it("drops malformed modules and ignores wrong-typed numeric fields", () => {
    const result = normalizeProjectMapOutput({
      modules: [
        "oops",
        { path: "" },
        { churn_score: "3", complexity_index: null, path: "src/a.ts" },
        { path: 7, responsibility: 5, type: 9 },
      ],
    });

    expect(result.modules.map((module) => module.path)).toEqual(["src/a.ts", "7"]);
    expect(result.modules[0]).toMatchObject({
      churn_score: undefined,
      complexity_index: undefined,
      dependencies: [],
      external_integrations: [],
      publicExports: [],
      responsibility: "Module responsibilities pending",
      type: "module",
    });
    expect(result.modules[1]).toMatchObject({ path: "7", responsibility: "5", type: "9" });
  });

  it("falls back to a minimal project map when a numeric field cannot be validated", () => {
    const result = normalizeProjectMapOutput({
      modules: [{ churn_score: Number.NaN, path: "src/a.ts" }],
      overview: "Topology",
    });

    expect(result.modules).toHaveLength(1);
    expect(result.modules[0]?.churn_score).toBeNaN();
    expect(result.overview).toBe("Topology");
    expect(result.key_decisions).toBeUndefined();
    expect(result.mermaid_graph).toBeUndefined();
    expect(result.language_breakdown).toBeUndefined();
  });
});
