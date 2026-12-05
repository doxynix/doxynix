import { beforeEach, describe, expect, it, vi } from "vitest";

import { PROJECT_POLICY_RULES } from "../core/project-policy-rules";
import { calculateRepositoryDuplication } from "./duplication-metrics";

type CloneFixture = {
  duplicationA: {
    end: { line: number };
    fragment?: string;
    sourceId: string;
    start: { line: number };
  };
  duplicationB: {
    end: { line: number };
    sourceId: string;
    start: { line: number };
  };
};

const jscpd = vi.hoisted(() => ({
  clonesByPath: {} as Record<string, CloneFixture[]>,
  close: vi.fn(),
  detectError: null as Error | null,
  detectedFormats: [] as string[],
  formats: {} as Record<string, string | undefined>,
  options: undefined as Record<string, unknown> | undefined,
}));

vi.mock("@jscpd/core", () => ({
  Detector: vi.fn(function DetectorMock(
    _tokenizer: unknown,
    _store: unknown,
    _config: unknown,
    options: Record<string, unknown>,
  ) {
    jscpd.options = options;
    return {
      detect: async (path: string, _content: string, format: string) => {
        if (jscpd.detectError != null) {
          throw jscpd.detectError;
        }
        jscpd.detectedFormats.push(format);
        return jscpd.clonesByPath[path] ?? [];
      },
    };
  }),
  MemoryStore: vi.fn(function MemoryStoreMock() {
    return { close: jscpd.close };
  }),
}));

vi.mock("@jscpd/tokenizer", () => ({
  getFormatByFile: (path: string) => jscpd.formats[path],
  Tokenizer: vi.fn(),
}));

function fileContent(lineCount: number): string {
  return Array.from({ length: lineCount }, (_unused, index) => `line${index + 1}`).join("\n");
}

function cloneFixture(params: {
  endA: number;
  endB: number;
  fragment: string;
  pathA: string;
  pathB: string;
  startA: number;
  startB: number;
}): CloneFixture {
  return {
    duplicationA: {
      end: { line: params.endA },
      fragment: params.fragment,
      sourceId: params.pathA,
      start: { line: params.startA },
    },
    duplicationB: {
      end: { line: params.endB },
      sourceId: params.pathB,
      start: { line: params.startB },
    },
  };
}

beforeEach(() => {
  jscpd.clonesByPath = {};
  jscpd.close.mockClear();
  jscpd.detectedFormats = [];
  jscpd.detectError = null;
  jscpd.formats = {};
  jscpd.options = undefined;
});

describe("calculateRepositoryDuplication", () => {
  it("returns the fallback report for empty input without constructing a detector", async () => {
    const report = await calculateRepositoryDuplication([]);

    expect(report).toEqual({
      clones: [],
      duplicationPercentage: 0,
      totalDuplicatedLines: 0,
    });
    expect(jscpd.options).toBeUndefined();
  });

  it("returns the fallback report when every file is a test or config file", async () => {
    jscpd.formats = { "src/a.test.ts": "typescript", "vite.config.ts": "typescript" };

    const report = await calculateRepositoryDuplication([
      { content: fileContent(40), path: "src/a.test.ts" },
      { content: fileContent(40), path: "vite.config.ts" },
    ]);

    expect(report).toEqual({
      clones: [],
      duplicationPercentage: 0,
      totalDuplicatedLines: 0,
    });
    expect(jscpd.options).toBeUndefined();
  });

  it("returns the fallback report when no valid file has a known format", async () => {
    const report = await calculateRepositoryDuplication([
      { content: fileContent(40), path: "src/a.ts" },
    ]);

    expect(report.duplicationPercentage).toBe(0);
    expect(jscpd.options).toBeUndefined();
    expect(jscpd.detectedFormats).toEqual([]);
  });

  it("counts a clone of exactly the minimum length and forwards the threshold", async () => {
    jscpd.formats = { "src/a.ts": "typescript", "src/b.ts": "typescript" };
    jscpd.clonesByPath = {
      "src/a.ts": [
        cloneFixture({
          endA: 8,
          endB: 10,
          fragment: "one\ntwo\nthree\nfour\nfive\nsix\nseven",
          pathA: "src/a.ts",
          pathB: "src/b.ts",
          startA: 2,
          startB: 4,
        }),
      ],
    };

    const report = await calculateRepositoryDuplication([
      { content: fileContent(10), path: "src/a.ts" },
      { content: fileContent(20), path: "src/b.ts" },
    ]);

    expect(jscpd.options).toEqual({
      absolute: false,
      exitCode: 0,
      ignorePattern: [...PROJECT_POLICY_RULES.duplicatesIgnorePattern],
      minLines: 7,
      minTokens: 55,
      reporters: [],
    });
    expect(report.totalDuplicatedLines).toBe(7);
    expect(report.duplicationPercentage).toBe(23.3);
    expect(report.clones).toEqual([
      {
        fragmentPreview: "one\ntwo\nthree\nfour\nfive\n...",
        lines: 7,
        primary: { endLine: 8, path: "src/a.ts", startLine: 2 },
        secondary: { endLine: 10, path: "src/b.ts", startLine: 4 },
      },
    ]);
  });

  it("keeps a short fragment intact and skips files with no format", async () => {
    jscpd.formats = { "src/b.ts": "typescript" };
    jscpd.clonesByPath = {
      "src/b.ts": [
        cloneFixture({
          endA: 11,
          endB: 21,
          fragment: "alpha\nbeta",
          pathA: "src/b.ts",
          pathB: "src/b.ts",
          startA: 10,
          startB: 20,
        }),
      ],
    };

    const report = await calculateRepositoryDuplication([
      { content: fileContent(10), path: "src/a.ts" },
      { content: fileContent(20), path: "src/b.ts" },
    ]);

    expect(jscpd.detectedFormats).toEqual(["typescript"]);
    expect(report.totalDuplicatedLines).toBe(2);
    expect(report.duplicationPercentage).toBe(10);
    expect(report.clones[0]?.fragmentPreview).toBe("alpha\nbeta");
  });

  it("does not truncate a fragment of exactly five lines", async () => {
    jscpd.formats = { "src/a.ts": "typescript" };
    jscpd.clonesByPath = {
      "src/a.ts": [
        cloneFixture({
          endA: 5,
          endB: 5,
          fragment: "a\nb\nc\nd\ne",
          pathA: "src/a.ts",
          pathB: "src/a.ts",
          startA: 1,
          startB: 1,
        }),
      ],
    };

    const report = await calculateRepositoryDuplication([
      { content: fileContent(10), path: "src/a.ts" },
    ]);

    expect(report.clones[0]?.fragmentPreview).toBe("a\nb\nc\nd\ne");
    expect(report.totalDuplicatedLines).toBe(5);
    expect(report.duplicationPercentage).toBe(50);
  });

  it("uses an empty preview when the detector omits the fragment", async () => {
    jscpd.formats = { "src/a.ts": "typescript" };
    jscpd.clonesByPath = {
      "src/a.ts": [
        {
          duplicationA: {
            end: { line: 1 },
            sourceId: "src/a.ts",
            start: { line: 1 },
          },
          duplicationB: {
            end: { line: 1 },
            sourceId: "src/a.ts",
            start: { line: 1 },
          },
        },
      ],
    };

    const report = await calculateRepositoryDuplication([
      { content: fileContent(10), path: "src/a.ts" },
    ]);

    expect(report.clones[0]?.fragmentPreview).toBe("");
    expect(report.totalDuplicatedLines).toBe(1);
    expect(report.duplicationPercentage).toBe(10);
  });

  it("reports zero percent when there is nothing to duplicate", async () => {
    jscpd.formats = { "src/a.ts": "typescript", "src/b.ts": "typescript" };

    const report = await calculateRepositoryDuplication([
      { content: fileContent(10), path: "src/a.ts" },
      { content: fileContent(20), path: "src/b.ts" },
    ]);

    expect(report.clones).toEqual([]);
    expect(report.totalDuplicatedLines).toBe(0);
    expect(report.duplicationPercentage).toBe(0);
  });

  it("returns the fallback report and closes the store when detection throws", async () => {
    jscpd.formats = { "src/a.ts": "typescript" };
    jscpd.detectError = new Error("detector exploded");

    const report = await calculateRepositoryDuplication([
      { content: fileContent(10), path: "src/a.ts" },
    ]);

    expect(report).toEqual({
      clones: [],
      duplicationPercentage: 0,
      totalDuplicatedLines: 0,
    });
    expect(jscpd.close).toHaveBeenCalledTimes(1);
  });
});
