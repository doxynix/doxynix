import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as TreeSitter from "@/server/core/tree-sitter";

import { CodeOptimizer, skeletonizeCode, unwrapAiText } from "./optimizers";

const treeSitterMock = vi.hoisted(() => ({
  getRuntime: vi.fn(),
}));

vi.mock("@/server/core/tree-sitter", async (importOriginal) => {
  const actual = await importOriginal<typeof TreeSitter>();
  treeSitterMock.getRuntime.mockImplementation(actual.getRuntime);

  return { ...actual, getRuntime: treeSitterMock.getRuntime };
});

describe("CodeOptimizer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should remove extra blank lines and trailing spaces in basicClean", () => {
    const input = "\n\n const a = 1;   \n\n const b = 2; \n";

    const result = CodeOptimizer.basicClean(input);

    expect(result).toBe("const a = 1;\n const b = 2;");
  });

  it("should redact emails, ip addresses and jwt tokens", () => {
    const input = `Email: test@mail.com IP: 192.168.0.1 Token: "eyJabc.def.ghi"`;

    const result = CodeOptimizer.redactSecrets(input);

    expect(result).toBe('Email: <REDACTED_EMAIL> IP: <REDACTED_IP> Token: "<REDACTED_JWT>"');
  });

  it("should remove leading license header", () => {
    const input = "/* Copyright 2026, license */\nconst value = 1;";

    const result = CodeOptimizer.removeLicenseHeaders(input);

    expect(result).toBe("\nconst value = 1;");
  });

  it("should truncate large numeric arrays", () => {
    const largeArray = `[${"1,".repeat(300)}]`;

    const result = CodeOptimizer.truncateLargeDataStructures(largeArray);

    expect(result).toContain("/* large data array truncated */");
  });

  it("should truncate long d literals and large base64 data urls", () => {
    const longLiteral = `const path = d="${"a".repeat(160)}";`;
    const base64Literal = `"data:image/png;base64,${"x".repeat(60)}"`;
    const input = `${longLiteral}\n${base64Literal}`;

    const result = CodeOptimizer.truncateLargeLiterals(input);

    expect(result).toContain("/* ...content truncated... */");
  });

  it("should skip truncating large arrays for config and json files", async () => {
    const largeArray = `[${"1,".repeat(300)}]`;

    const fromConfig = await CodeOptimizer.optimize(largeArray, "app.config.ts");
    const fromJson = await CodeOptimizer.optimize(largeArray, "package.json");

    expect(fromConfig).not.toContain("large data array truncated");
    expect(fromJson).not.toContain("large data array truncated");
  });

  it("should run full optimize pipeline in cleanCodeForAi", async () => {
    const input = "Email test@mail.com\n\n const a = 1;  ";

    const result = await CodeOptimizer.optimize(input, "file.ts");

    expect(result).toContain("<REDACTED_EMAIL>");
    expect(result.startsWith("Email")).toBe(true);
  });

  it("replaces a long function body while keeping the signature", async () => {
    const body = Array.from({ length: 12 }, (_, index) => `  const value${index} = ${index};`).join(
      "\n",
    );
    const source = `export function compute(input: number) {\n${body}\n  return input + value11;\n}`;

    const result = await CodeOptimizer.optimize(source, "file.ts");

    expect(result).toContain("export function compute(input: number)");
    expect(result).toContain("{ /* ... implementation hidden ... */ }");
    expect(result).not.toContain("value11");
  });

  it("leaves a short non-source document untouched", async () => {
    const body = `{ ${"x".repeat(150)} }`;
    const result = await CodeOptimizer.optimize(`# Notes\n\n${body}`, "notes.md");

    expect(result).toContain(body);
    expect(result).not.toContain("/* ... implementation hidden ... */");
  });
});

describe("CodeOptimizer.cleanForTool", () => {
  it("strips a license header, redacts secrets and collapses blank lines in one pass", async () => {
    const input = "/* Copyright 2026 */\n\nEmail: a@b.co   \n\nconst value = 1;";

    const result = await CodeOptimizer.cleanForTool(input);

    expect(result).toBe("Email: <REDACTED_EMAIL>\nconst value = 1;");
  });
});

describe("CodeOptimizer.optimize for non-source files", () => {
  it("slices a long plain-text document to 5000 characters", async () => {
    const input = "a".repeat(6000);

    await expect(CodeOptimizer.optimize(input, "notes.md")).resolves.toBe("a".repeat(5000));
  });

  it("skeletonizes long braces before slicing a long non-source document", async () => {
    const input = `${"a".repeat(100)}{${"x".repeat(3000)}}${"b".repeat(3000)}`;

    await expect(CodeOptimizer.optimize(input, "notes.md")).resolves.toBe(
      `${"a".repeat(100)}{ /* ... implementation hidden ... */ }${"b".repeat(3000)}`,
    );
  });

  it("leaves a non-source document of exactly 5000 characters untouched", async () => {
    const input = `${"a".repeat(100)}{${"x".repeat(4898)}}`;

    await expect(CodeOptimizer.optimize(input, "notes.md")).resolves.toBe(input);
  });
});

describe("CodeOptimizer.skeletonizePolyglot", () => {
  it("truncates to 5000 characters when the extension has no grammar", async () => {
    const input = "a".repeat(6000);

    await expect(CodeOptimizer.skeletonizePolyglot(input, "blob.unknown")).resolves.toBe(
      "a".repeat(5000),
    );
  });

  it("falls back to the first 5000 characters when the parser produces no tree", async () => {
    const input = "const value = 1;\n".repeat(300_000);
    const result = await CodeOptimizer.skeletonizePolyglot(input, "huge.ts");

    expect(result).toBe(`${"const value = 1;\n".repeat(294)}co`);
  });

  it("hides a long Python block", async () => {
    const input =
      "def compute():\n    alpha = 1\n    beta = 2\n    gamma = 3\n    return alpha + beta + gamma\n";

    await expect(CodeOptimizer.optimize(input, "compute.py")).resolves.toBe(
      "def compute():\n    { /* ... implementation hidden ... */ }",
    );
  });

  it("hides a long C compound statement", async () => {
    const input =
      "int compute(void) {\n  int alpha = 1;\n  int beta = 2;\n  int gamma = 3;\n  return alpha + beta + gamma;\n}\n";

    await expect(CodeOptimizer.skeletonizePolyglot(input, "compute.c")).resolves.toBe(
      "int compute(void) { /* ... implementation hidden ... */ }\n",
    );
  });

  it("hides a long Ruby do block", async () => {
    const input = "items.each do |item|\n  puts item\n  puts item\n  puts item\n  puts item\nend\n";

    await expect(CodeOptimizer.skeletonizePolyglot(input, "items.rb")).resolves.toBe(
      "items.each { /* ... implementation hidden ... */ }\n",
    );
  });

  it("hides a long Swift function body", async () => {
    const input =
      "func compute() {\n  let alpha = 1\n  let beta = 2\n  let gamma = 3\n  print(alpha + beta + gamma)\n}\n";

    await expect(CodeOptimizer.skeletonizePolyglot(input, "compute.swift")).resolves.toBe(
      "func compute() { /* ... implementation hidden ... */ }\n",
    );
  });

  it("keeps a short TypeScript function body", async () => {
    const input = "const a = 1;\nfunction f() { return 1; }\n";

    await expect(CodeOptimizer.skeletonizePolyglot(input, "file.ts")).resolves.toBe(input);
  });

  it("keeps a TypeScript body of exactly 60 characters", async () => {
    const input = `function f() {${" ".repeat(49)}return 1;}`;

    await expect(CodeOptimizer.skeletonizePolyglot(input, "file.ts")).resolves.toBe(input);
  });

  it("hides every long TypeScript function body, not just the last one", async () => {
    const input = [
      "export function first(input: number) {",
      "  const alpha = input + 1;",
      "  const beta = alpha + 2;",
      "  return beta;",
      "}",
      "",
      "export function second(input: number) {",
      "  const gamma = input + 3;",
      "  const delta = gamma + 4;",
      "  return delta;",
      "}",
    ].join("\n");
    const expected = [
      "export function first(input: number) { /* ... implementation hidden ... */ }",
      "",
      "export function second(input: number) { /* ... implementation hidden ... */ }",
    ].join("\n");

    await expect(CodeOptimizer.skeletonizePolyglot(input, "file.ts")).resolves.toBe(expected);
  });
});

describe("CodeOptimizer.skeletonizePolyglot cleanup", () => {
  it("resolves to the truncated source when the parser runtime is unavailable", async () => {
    treeSitterMock.getRuntime.mockRejectedValueOnce(new Error("runtime unavailable"));
    const input = "const value = 1;";

    await expect(CodeOptimizer.skeletonizePolyglot(input, "file.ts")).resolves.toBe(input);
  });
});

describe("CodeOptimizer.redactSecrets IP boundaries", () => {
  it("redacts every valid octet boundary and leaves invalid addresses alone", () => {
    const input =
      "255.1.1.1 241.1.1.1 1.1.1.255 1.1.1.241 1.1.1.123 192.168.0.1 999.1.1.1 1.1.1.999";

    expect(CodeOptimizer.redactSecrets(input)).toBe(
      "<REDACTED_IP> <REDACTED_IP> <REDACTED_IP> <REDACTED_IP> <REDACTED_IP> <REDACTED_IP> 999.1.1.1 1.1.1.999",
    );
  });
});

describe("CodeOptimizer.removeLicenseHeaders anchoring", () => {
  it("removes a multiline copyright header preceded by whitespace", () => {
    const input =
      "\n\n  /*\n   * Copyright (c) 2026 Acme\n   * All rights reserved.\n   */\nconst value = 1;";

    expect(CodeOptimizer.removeLicenseHeaders(input)).toBe("\nconst value = 1;");
  });

  it("keeps a license block that appears after code", () => {
    const input = "const a = 1;\n/* license */\nconst b = 2;";

    expect(CodeOptimizer.removeLicenseHeaders(input)).toBe(input);
  });
});

describe("CodeOptimizer.truncateLargeDataStructures boundaries", () => {
  it("does not truncate an array whose content starts with a non-numeric character", () => {
    const input = `[a${"1,".repeat(300)}]`;

    expect(CodeOptimizer.truncateLargeDataStructures(input)).toBe(input);
  });

  it("does not truncate an array of non-numeric characters", () => {
    const input = `[${"x".repeat(500)}]`;

    expect(CodeOptimizer.truncateLargeDataStructures(input)).toBe(input);
  });

  it("does not truncate a numeric array followed by a stray character", () => {
    const input = `[${"1,".repeat(300)}z]`;

    expect(CodeOptimizer.truncateLargeDataStructures(input)).toBe(input);
  });
});

describe("CodeOptimizer.truncateLargeLiterals exact output", () => {
  it("truncates a long d literal without surrounding spaces", () => {
    const input = `const p = d="${"a".repeat(160)}";`;

    expect(CodeOptimizer.truncateLargeLiterals(input)).toBe(
      `const p = d="/* ...content truncated... */";`,
    );
  });

  it("truncates a long d literal surrounded by spaces", () => {
    const input = `const p = d = "${"a".repeat(160)}";`;

    expect(CodeOptimizer.truncateLargeLiterals(input)).toBe(
      `const p = d = "/* ...content truncated... */";`,
    );
  });

  it("truncates a base64 data url and keeps its prefix", () => {
    const input = `const img = "data:image/png;base64,${"x".repeat(60)}";`;

    expect(CodeOptimizer.truncateLargeLiterals(input)).toBe(
      `const img = "data:image/png;base64,/* ...content truncated... */";`,
    );
  });
});

describe("skeletonizeCode", () => {
  const HIDDEN = "{ /* ... implementation hidden ... */ }";

  it("replaces a block longer than 100 characters", () => {
    const input = `function f() { ${"x".repeat(120)} }`;

    expect(skeletonizeCode(input)).toBe(`function f() ${HIDDEN}`);
  });

  it("keeps a block of exactly 100 characters", () => {
    const input = `{${"y".repeat(98)}}`;

    expect(skeletonizeCode(input)).toBe(input);
  });

  it("keeps a short block", () => {
    const input = "const f = () => { return 1; }";

    expect(skeletonizeCode(input)).toBe(input);
  });
});

describe("unwrapAiText", () => {
  it("should return empty string for nullish values", () => {
    expect(unwrapAiText(null)).toBe("");
    expect(unwrapAiText(undefined)).toBe("");
  });

  it("should return string as is", () => {
    expect(unwrapAiText("plain text")).toBe("plain text");
  });

  it("should return ai-like text/content/output when they are strings", () => {
    expect(unwrapAiText({ text: "text value" })).toBe("text value");
    expect(unwrapAiText({ content: "content value" })).toBe("content value");
    expect(unwrapAiText({ output: "output value" })).toBe("output value");
  });

  it("should stringify ai-like object when candidate is not string", () => {
    const value = { content: { nested: true } };

    expect(unwrapAiText(value)).toBe(JSON.stringify(value));
  });

  it("should stringify plain objects and join arrays with new lines", () => {
    expect(unwrapAiText({ a: 1 })).toBe('{"a":1}');
    expect(unwrapAiText(["a", "b", "c"])).toBe("a\nb\nc");
  });

  it("should handle Date and RegExp objects as non ai-like values", () => {
    const date = new Date("2026-01-01T00:00:00.000Z");
    const regex = /abc/gi;

    expect(unwrapAiText(date)).toBe(JSON.stringify(date));
    expect(unwrapAiText(regex)).toBe("{}");
  });

  it("should not treat a date carrying a text field as ai-like", () => {
    const date = Object.assign(new Date("2026-01-01T00:00:00.000Z"), { text: "not ai text" });

    expect(unwrapAiText(date)).toBe('"2026-01-01T00:00:00.000Z"');
  });

  it("should treat a null-prototype object with a text field as a plain object", () => {
    const value = Object.assign(Object.create(null), { text: "not ai text" });

    expect(unwrapAiText(value)).toBe('{"text":"not ai text"}');
  });

  it("should convert primitive non-string values to strings", () => {
    expect(unwrapAiText(42)).toBe("42");
    expect(unwrapAiText(false)).toBe("false");
  });

  it("should stringify a symbol primitive instead of treating it as an object", () => {
    expect(unwrapAiText(Symbol("s"))).toBe("Symbol(s)");
  });
});
