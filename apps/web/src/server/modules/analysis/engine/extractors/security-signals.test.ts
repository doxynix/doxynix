import { describe, expect, it, vi } from "vitest";

import type * as QueryCache from "@/server/core/tree-sitter/query-cache";

const { compileQueryMock } = vi.hoisted(() => ({ compileQueryMock: vi.fn() }));

vi.mock("@/server/core/tree-sitter/query-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof QueryCache>();

  compileQueryMock.mockImplementation(actual.compileQuery);

  return { ...actual, compileQuery: compileQueryMock };
});

import { MAX_PARSE_BYTES } from "@/server/core/tree-sitter";

import { collectAstSecurityFindings } from "./security-signals";

type DetectionCase = {
  content: string;
  line: number;
  name: string;
  path: string;
  sink: string;
};

const DETECTION_CASES: DetectionCase[] = [
  {
    content: "eval(userInput);",
    line: 1,
    name: "an identifier sink (eval)",
    path: "src/a.ts",
    sink: "eval",
  },
  {
    content: 'const fn = Function("return 1");',
    line: 1,
    name: "a Function call",
    path: "src/a.ts",
    sink: "Function",
  },
  {
    content: 'child_process.exec("rm -rf /");',
    line: 1,
    name: "a child_process member call",
    path: "src/a.ts",
    sink: "exec",
  },
  {
    content: 'child_process.execSync("ls");',
    line: 1,
    name: "a child_process execSync call in CommonJS",
    path: "src/a.cjs",
    sink: "execSync",
  },
  {
    content: "vm.runInNewContext(source);",
    line: 1,
    name: "a vm member call",
    path: "src/a.js",
    sink: "runInNewContext",
  },
  {
    content: "node.innerHTML = html;",
    line: 1,
    name: "an innerHTML assignment",
    path: "src/a.ts",
    sink: "innerHTML",
  },
  {
    content: "node.outerHTML = html;",
    line: 1,
    name: "an outerHTML assignment",
    path: "src/a.js",
    sink: "outerHTML",
  },
  {
    content: "<div dangerouslySetInnerHTML={{ __html: html }} />",
    line: 1,
    name: "a dangerous JSX attribute",
    path: "src/a.jsx",
    sink: "dangerouslySetInnerHTML",
  },
  {
    content: "<div dangerouslySetInnerHTML={{ __html: html }} />",
    line: 1,
    name: "a dangerous TSX attribute",
    path: "src/a.tsx",
    sink: "dangerouslySetInnerHTML",
  },
  {
    content: ["const x = 1;", "", "eval(userInput);"].join("\n"),
    line: 3,
    name: "a sink on a later line",
    path: "src/a.ts",
    sink: "eval",
  },
  {
    content: "const f = new Function(userInput);",
    line: 1,
    name: "a Function constructor invoked with new",
    path: "src/a.ts",
    sink: "Function",
  },
  {
    content: "node.innerHTML = html;",
    line: 1,
    name: "an innerHTML assignment in a TSX component",
    path: "src/a.tsx",
    sink: "innerHTML",
  },
  {
    content: "node.innerHTML = html;",
    line: 1,
    name: "an innerHTML assignment in a JSX component",
    path: "src/a.jsx",
    sink: "innerHTML",
  },
  {
    content: "node.innerHTML = html;",
    line: 1,
    name: "an innerHTML assignment in CommonJS",
    path: "src/a.cjs",
    sink: "innerHTML",
  },
];

describe("collectAstSecurityFindings / detections", () => {
  // breaks when: any query pattern stops capturing its sink, the capture precedence changes, or the
  // line stops being 1-based.
  it.each(DETECTION_CASES)("flags $name at its 1-based line", async (testCase) => {
    const findings = await collectAstSecurityFindings({
      content: testCase.content,
      path: testCase.path,
    });

    expect(findings).toEqual([
      {
        line: testCase.line,
        message: `AST sink detected: ${testCase.sink}`,
        path: testCase.path,
        severity: "warning",
      },
    ]);
  });

  it("orders findings by source position", async () => {
    const findings = await collectAstSecurityFindings({
      content: ["eval(a);", "exec(b);", "vm.compileFunction(c);"].join("\n"),
      path: "src/a.ts",
    });

    expect(findings.map((finding) => finding.line)).toEqual([1, 2, 3]);
    expect(findings.map((finding) => finding.message)).toEqual([
      "AST sink detected: eval",
      "AST sink detected: exec",
      "AST sink detected: compileFunction",
    ]);
  });
});

type NearMissCase = {
  content: string;
  name: string;
  path: string;
};

const NEAR_MISS_CASES: NearMissCase[] = [
  {
    content: 'const text = "eval(userInput)";',
    name: "a sink name inside a string literal",
    path: "src/a.ts",
  },
  {
    content: "// eval(userInput)",
    name: "a sink name inside a comment",
    path: "src/a.ts",
  },
  {
    content: "thing.exec(memberInput);",
    name: "a member call on an object that is neither child_process nor vm",
    path: "src/a.ts",
  },
  {
    content: "execute(userInput);",
    name: "an identifier that only prefixes a sink name",
    path: "src/a.ts",
  },
  {
    content: "evaluate(userInput);",
    name: "another identifier sharing a sink prefix",
    path: "src/a.ts",
  },
  {
    content: "node.innerText = html;",
    name: "an innerText assignment",
    path: "src/a.ts",
  },
  {
    content: "const props = { dangerouslySetInnerHTML: html };",
    name: "a plain object property that is not a JSX attribute",
    path: "src/a.tsx",
  },
  {
    content: "",
    name: "an empty file",
    path: "src/a.ts",
  },
  {
    content: "   \n\t\n",
    name: "a whitespace-only file",
    path: "src/a.ts",
  },
];

describe("collectAstSecurityFindings / near misses", () => {
  it.each(NEAR_MISS_CASES)("ignores $name", async (testCase) => {
    const findings = await collectAstSecurityFindings({
      content: testCase.content,
      path: testCase.path,
    });

    expect(findings).toEqual([]);
  });
});

describe("collectAstSecurityFindings / language support", () => {
  it.each([
    { name: "an extension with no parser spec", path: "notes/a.md" },
    { name: "an extension with a parser spec but no security query", path: "src/a.py" },
    { name: "a file with no extension", path: "Dockerfile" },
  ])("returns no findings for $name", async ({ path }) => {
    // breaks when: the guard couples `spec` and `querySource` so a supported parser without a
    // security query reaches the wasm runtime.
    const findings = await collectAstSecurityFindings({ content: "eval(userInput)", path });

    expect(findings).toEqual([]);
  });

  it("returns no findings for a source larger than the parser limit", async () => {
    // breaks when: the oversized-file guard is removed, letting a pathological file reach the parser.
    const findings = await collectAstSecurityFindings({
      content: "a".repeat(MAX_PARSE_BYTES + 1),
      path: "src/huge.ts",
    });

    expect(findings).toEqual([]);
  });
});

describe("collectAstSecurityFindings / query matches", () => {
  it("skips a match whose captures carry no sink node", async () => {
    compileQueryMock.mockResolvedValueOnce({
      matches: () => [
        { captures: [{ name: "sink.call", node: { startPosition: { row: 0 } } }] },
        {
          captures: [
            {
              name: "sink.name",
              node: { startPosition: { row: 4 }, text: "eval" },
            },
          ],
        },
      ],
    });

    // breaks when: the `sink == null` guard disappears and a sink-less match crashes the extractor.
    const findings = await collectAstSecurityFindings({
      content: "const x = 1;",
      path: "src/a.ts",
    });

    expect(findings).toEqual([
      {
        line: 5,
        message: "AST sink detected: eval",
        path: "src/a.ts",
        severity: "warning",
      },
    ]);
  });
});

describe("collectAstSecurityFindings / duplicate lines", () => {
  it("keeps only the first sink on a line", async () => {
    // breaks when: the `seen` guard is removed and both same-line sinks become findings.
    const findings = await collectAstSecurityFindings({
      content: "eval(a); exec(b);",
      path: "src/a.ts",
    });

    expect(findings).toEqual([
      {
        line: 1,
        message: "AST sink detected: eval",
        path: "src/a.ts",
        severity: "warning",
      },
    ]);
  });

  it("reports the first sink when same-line sinks arrive in the other order", async () => {
    const findings = await collectAstSecurityFindings({
      content: "exec(b); eval(a);",
      path: "src/a.ts",
    });

    expect(findings.map((finding) => finding.message)).toEqual(["AST sink detected: exec"]);
  });

  it("keeps both sinks when they are on separate lines", async () => {
    const findings = await collectAstSecurityFindings({
      content: ["eval(a);", "eval(b);"].join("\n"),
      path: "src/a.ts",
    });

    expect(findings.map((finding) => finding.line)).toEqual([1, 2]);
  });
});
