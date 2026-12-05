import type * as NodeFs from "node:fs";

import { resolve } from "pathe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fsState = vi.hoisted(() => ({
  exists: new Set<string>(),
  existsImpl: null as null | ((path: string) => boolean),
  readFileCalls: [] as string[],
  readFileImpl: null as null | ((path: string) => Uint8Array),
}));

const runtimeState = vi.hoisted(() => ({
  deleteCalls: 0,
  initCalls: 0,
  languageFailures: 0,
  languageLoads: 0,
  locateFile: null as null | ((name: string) => string),
  parserConstructions: 0,
  parserFailures: 0,
}));

const logger = vi.hoisted(() => ({
  error: vi.fn(),
  info: vi.fn(),
}));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFs>();
  const actualDefault = (actual as { default?: typeof NodeFs }).default ?? actual;

  return {
    ...actual,
    default: {
      ...actualDefault,
      existsSync: (path: string) =>
        fsState.existsImpl == null ? fsState.exists.has(path) : fsState.existsImpl(path),
      readFileSync: (path: string) => {
        fsState.readFileCalls.push(path);
        return fsState.readFileImpl == null
          ? new Uint8Array([1, 2, 3])
          : fsState.readFileImpl(path);
      },
    },
  };
});

vi.mock("web-tree-sitter", () => {
  class Language {
    static async load(_bytes: Uint8Array) {
      runtimeState.languageLoads += 1;
      if (runtimeState.languageFailures > 0) {
        runtimeState.languageFailures -= 1;
        throw new Error("invalid wasm grammar");
      }
      return new Language();
    }

    delete() {}
  }

  class Parser {
    static async init(options: { locateFile?: (name: string) => string }) {
      runtimeState.initCalls += 1;
      runtimeState.locateFile = options.locateFile ?? null;
    }

    constructor() {
      runtimeState.parserConstructions += 1;
      if (runtimeState.parserFailures > 0) {
        runtimeState.parserFailures -= 1;
        throw new Error("parser construction failed");
      }
    }

    delete() {
      runtimeState.deleteCalls += 1;
    }

    parse() {
      return { delete() {} };
    }
  }

  return { Language, Parser, Query: class Query {} };
});

vi.mock("@/server/core/app-logger", () => ({
  appLogger: { error: logger.error, info: logger.info },
}));

const RUNTIME_WASM = "web-tree-sitter.wasm";
const TYPESCRIPT_WASM = "tree-sitter-typescript.wasm";

function resetState() {
  fsState.exists.clear();
  fsState.existsImpl = null;
  fsState.readFileCalls = [];
  fsState.readFileImpl = null;

  runtimeState.deleteCalls = 0;
  runtimeState.initCalls = 0;
  runtimeState.languageFailures = 0;
  runtimeState.languageLoads = 0;
  runtimeState.locateFile = null;
  runtimeState.parserConstructions = 0;
  runtimeState.parserFailures = 0;

  vi.clearAllMocks();
}

async function loadModule() {
  return import("./index");
}

function existsOnly(...names: string[]) {
  fsState.existsImpl = (path: string) => names.some((name) => path.endsWith(name));
}

beforeEach(() => {
  vi.resetModules();
  resetState();
});

afterEach(() => {
  vi.resetModules();
});

describe("initRuntime", () => {
  it("runs Parser.init at most once per process", async () => {
    existsOnly(RUNTIME_WASM);
    const { getRuntime } = await loadModule();

    await getRuntime();
    await getRuntime();

    expect(runtimeState.initCalls).toBe(1);
  });

  it("locates the runtime wasm and forwards any other file name untouched", async () => {
    existsOnly(RUNTIME_WASM);
    const { getRuntime } = await loadModule();

    await getRuntime();

    const locateFile = runtimeState.locateFile;
    expect(locateFile).toBeTypeOf("function");
    expect(locateFile?.(RUNTIME_WASM)).toBe(resolve(process.cwd(), RUNTIME_WASM));
    expect(locateFile?.("tree-sitter-other.wasm")).toBe("tree-sitter-other.wasm");
  });

  // breaks when: the missing-runtime branch stops throwing before Parser.init runs.
  it("rejects with the checked paths when no runtime wasm exists", async () => {
    fsState.existsImpl = () => false;
    const { getRuntime } = await loadModule();

    await expect(getRuntime()).rejects.toThrow("[TreeSitter] Runtime WASM not found");
    expect(runtimeState.initCalls).toBe(0);
  });
});

describe("loadLanguage", () => {
  it("loads and caches one language per extension", async () => {
    existsOnly(RUNTIME_WASM, TYPESCRIPT_WASM);
    const { getSpecByExt, loadLanguage } = await loadModule();
    const spec = getSpecByExt(".ts");
    if (spec == null) {
      throw new Error("missing grammar spec for .ts");
    }

    const first = await loadLanguage(".ts", spec);
    const second = await loadLanguage(".ts", spec);

    expect(second).toBe(first);
    expect(runtimeState.languageLoads).toBe(1);
    expect(fsState.readFileCalls).toHaveLength(1);
  });

  // breaks when: a failed load stays in languageCache, so the retry reuses the rejection.
  it("evicts a failed grammar load so the next call retries", async () => {
    existsOnly(RUNTIME_WASM, TYPESCRIPT_WASM);
    let reads = 0;
    fsState.readFileImpl = () => {
      reads += 1;
      if (reads === 1) {
        throw new Error("EACCES: permission denied");
      }
      return new Uint8Array([1, 2, 3]);
    };

    const { getSpecByExt, loadLanguage } = await loadModule();
    const spec = getSpecByExt(".ts");
    if (spec == null) {
      throw new Error("missing grammar spec for .ts");
    }

    await expect(loadLanguage(".ts", spec)).rejects.toThrow("EACCES: permission denied");
    await expect(loadLanguage(".ts", spec)).resolves.toBeDefined();

    expect(fsState.readFileCalls).toHaveLength(2);
    expect(runtimeState.languageLoads).toBe(1);
    expect(logger.error).toHaveBeenCalledWith({
      error: expect.any(Error),
      ext: ".ts",
      msg: "Failed to load language grammar",
    });
  });

  // breaks when: a grammar compile failure is cached instead of surfacing on the retry.
  it("evicts a language that the wasm loader rejects", async () => {
    existsOnly(RUNTIME_WASM, TYPESCRIPT_WASM);
    runtimeState.languageFailures = 1;

    const { getSpecByExt, loadLanguage } = await loadModule();
    const spec = getSpecByExt(".ts");
    if (spec == null) {
      throw new Error("missing grammar spec for .ts");
    }

    await expect(loadLanguage(".ts", spec)).rejects.toThrow("invalid wasm grammar");
    await expect(loadLanguage(".ts", spec)).resolves.toBeDefined();

    expect(runtimeState.languageLoads).toBe(2);
  });

  // breaks when: the not-found branch returns a path or throws without the spec name.
  it("reports every checked path when the grammar wasm is missing", async () => {
    existsOnly(RUNTIME_WASM);
    const { getSpecByExt, loadLanguage } = await loadModule();
    const spec = getSpecByExt(".ts");
    if (spec == null) {
      throw new Error("missing grammar spec for .ts");
    }

    await expect(loadLanguage(".ts", spec)).rejects.toThrow(
      "[TreeSitter] Grammar WASM not found: tree-sitter-typescript.wasm",
    );

    expect(logger.error).toHaveBeenCalledWith({
      errorContext: {
        checkedPaths: expect.any(Array),
        cwd: process.cwd(),
        env: process.env.NODE_ENV,
        specWasm: TYPESCRIPT_WASM,
      },
      msg: "Tree-sitter grammar not found",
    });
  });
});

describe("getSpecByExt", () => {
  it("returns no spec for an unsupported extension", async () => {
    const { getSpecByExt, TREE_SITTER_SUPPORTED_EXTENSIONS } = await loadModule();

    expect(getSpecByExt(".not-a-language")).toBeUndefined();
    expect(TREE_SITTER_SUPPORTED_EXTENSIONS).toContain(".ts");
    expect(TREE_SITTER_SUPPORTED_EXTENSIONS).not.toContain(".not-a-language");
  });
});

describe("getParserForExt", () => {
  it("creates one parser per extension and reuses it", async () => {
    existsOnly(RUNTIME_WASM);
    const { getParserForExt } = await loadModule();

    const first = await getParserForExt(".ts");
    const second = await getParserForExt(".ts");

    expect(second).toBe(first);
    expect(runtimeState.parserConstructions).toBe(1);
  });

  // breaks when: the eviction catch is dropped and a failed creation poisons the cache.
  it("evicts a failed parser creation so the next call retries", async () => {
    existsOnly(RUNTIME_WASM);
    runtimeState.parserFailures = 1;
    const { getParserForExt } = await loadModule();

    await expect(getParserForExt(".ts")).rejects.toThrow("parser construction failed");
    await expect(getParserForExt(".ts")).resolves.toBeDefined();

    expect(runtimeState.parserConstructions).toBe(2);
  });

  it("deletes and forgets every cached parser on dispose", async () => {
    existsOnly(RUNTIME_WASM);
    const { disposeTreeSitter, getParserForExt } = await loadModule();

    await getParserForExt(".ts");
    await disposeTreeSitter();
    await getParserForExt(".ts");

    expect(runtimeState.deleteCalls).toBe(1);
    expect(runtimeState.parserConstructions).toBe(2);
  });
});

describe("parseSource", () => {
  it("parses at the exact byte limit and skips parsing one byte over it", async () => {
    const { parseSource } = await loadModule();
    const parse = vi.fn(() => ({ delete() {} }));
    const parser = { parse } as unknown as Parameters<typeof parseSource>[0];

    expect(parseSource(parser, "abc", 3)).not.toBeNull();
    expect(parse).toHaveBeenCalledTimes(1);

    expect(parseSource(parser, "abcd", 3)).toBeNull();
    expect(parse).toHaveBeenCalledTimes(1);
  });
});
