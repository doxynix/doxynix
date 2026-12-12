import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  compileQuery: vi.fn(),
  parseSource: vi.fn(),
  tree: { delete: vi.fn(), rootNode: {} },
}));

vi.mock("@/server/core/tree-sitter", () => ({
  getParserForExt: async () => ({ setLanguage: vi.fn() }),
  getSpecByExt: () => ({ extensions: [".ts"] }),
  loadLanguage: async () => ({}),
  parseSource: () => mocks.parseSource(),
}));

vi.mock("@/server/core/tree-sitter/query-cache", () => ({
  compileQuery: (...args: unknown[]) => mocks.compileQuery(...args),
}));

import { collectAstSecurityFindings } from "./security-signals";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.parseSource.mockReturnValue(mocks.tree);
});

// breaks when: the finally block stops freeing the wasm tree, leaking one tree per scanned file.
describe("tree lifetime", () => {
  it("frees the parsed tree after a successful scan", async () => {
    mocks.compileQuery.mockResolvedValue({ matches: () => [] });

    await expect(
      collectAstSecurityFindings({ content: "eval(input)", path: "src/a.ts" }),
    ).resolves.toEqual([]);
    expect(mocks.tree.delete).toHaveBeenCalledTimes(1);
  });

  it("frees the parsed tree when the query fails", async () => {
    mocks.compileQuery.mockRejectedValue(new Error("query compile failed"));

    await expect(
      collectAstSecurityFindings({ content: "eval(input)", path: "src/a.ts" }),
    ).rejects.toThrow("query compile failed");
    expect(mocks.tree.delete).toHaveBeenCalledTimes(1);
  });
});
