import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/core/app-logger", () => ({
  appLogger: {
    debug: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

import { appLogger } from "@/server/core/app-logger";

import { collectTypeScriptStaticHints } from "./ts-static-hints";

const explicitAny = (line: number, path: string) => ({
  detail: "Explicit `any` weakens type safety.",
  kind: "explicit-any" as const,
  line,
  path,
});

describe("collectTypeScriptStaticHints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("detects explicit any in code while ignoring comments", () => {
    const code = `
const a: any = 1;
// const b: any = 2;
/* const c: any = 3; */
`;
    const hints = collectTypeScriptStaticHints([{ content: code, path: "src/sample.ts" }]);
    const anyHints = hints.filter((h) => h.kind === "explicit-any");

    expect(anyHints).toHaveLength(1);
    expect(anyHints[0]?.line).toBe(2);
  });

  it("detects functions with excessive parameters", () => {
    const code = `function handler(a: string, b: number, c: boolean, d: object, e: string[], f: symbol, g: null) {}`;
    const hints = collectTypeScriptStaticHints([{ content: code, path: "src/handler.ts" }]);

    expect(hints.some((h) => h.kind === "many-params")).toBe(true);
  });

  it("detects excessive parameters in an arrow function and a method header", () => {
    const code = ["const handler = (a, b, c, d, e, f, g) => a;", "run(a, b, c, d, e, f, g) {"].join(
      "\n",
    );

    const hints = collectTypeScriptStaticHints([{ content: code, path: "src/params.ts" }]);

    expect(hints).toEqual([
      {
        detail: "Function has 7 parameters (threshold 7).",
        kind: "many-params",
        line: 1,
        path: "src/params.ts",
      },
      {
        detail: "Function has 7 parameters (threshold 7).",
        kind: "many-params",
        line: 2,
        path: "src/params.ts",
      },
    ]);
  });

  it("resumes hinting on the line after a multi-line block comment closes", () => {
    const code = [
      "/*",
      "const hidden: any = 1;",
      "*/",
      "const shown: any = 2;",
      "const alsoShown: any = 3;",
    ].join("\n");

    const hints = collectTypeScriptStaticHints([{ content: code, path: "src/block-comment.ts" }]);

    expect(hints).toEqual([
      explicitAny(4, "src/block-comment.ts"),
      explicitAny(5, "src/block-comment.ts"),
    ]);
  });

  it("flags a function that spans the line threshold and ignores a shorter one", () => {
    const longFunction = [
      "function longOne() {",
      ...Array.from({ length: 78 }, () => "  const value = 1;"),
      "}",
    ].join("\n");
    const shortFunction = ["function shortOne() {", "  return 1;", "}"].join("\n");

    expect(collectTypeScriptStaticHints([{ content: longFunction, path: "src/long.ts" }])).toEqual([
      {
        detail: "Function spans ~80 lines (threshold 80).",
        kind: "long-function",
        line: 1,
        path: "src/long.ts",
      },
    ]);
    expect(
      collectTypeScriptStaticHints([{ content: shortFunction, path: "src/short.ts" }]).filter(
        (hint) => hint.kind === "long-function",
      ),
    ).toEqual([]);
  });

  it("skips files whose extension is not TypeScript-like", () => {
    const hints = collectTypeScriptStaticHints([
      { content: "const a: any = 1;", path: "README.md" },
      { content: "const a: any = 1;", path: "src/app.py" },
      { content: "const a: any = 1;", path: "src/app.ts" },
    ]);

    expect(hints).toEqual([explicitAny(1, "src/app.ts")]);
  });

  it("matches TypeScript-like extensions case-insensitively", () => {
    const hints = collectTypeScriptStaticHints([
      { content: "const a: any = 1;", path: "src/app.TSX" },
    ]);

    expect(hints).toEqual([explicitAny(1, "src/app.TSX")]);
  });

  it("logs a file whose content cannot be analyzed and keeps the remaining hints", () => {
    const hints = collectTypeScriptStaticHints([
      { content: null as unknown as string, path: "src/broken.ts" },
      { content: "const ok: any = 1;", path: "src/ok.ts" },
    ]);

    expect(hints).toEqual([explicitAny(1, "src/ok.ts")]);
    expect(appLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: "TypeScript static hints extraction failed",
        path: "src/broken.ts",
      }),
    );
  });
});
