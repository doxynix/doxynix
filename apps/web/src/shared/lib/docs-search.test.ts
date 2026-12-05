import { describe, expect, it, vi } from "vitest";

import { docsSearch } from "./docs-search";

const { createFromSourceArgs, createFromSourceMock, docsSourceMock, searchApiMock } = vi.hoisted(
  () => {
    const args: unknown[][] = [];
    const searchApiMock = { search: vi.fn() };

    return {
      createFromSourceArgs: args,
      createFromSourceMock: vi.fn((...callArgs: unknown[]) => {
        args.push(callArgs);
        return searchApiMock;
      }),
      docsSourceMock: { files: [] },
      searchApiMock,
    };
  },
);

vi.mock("fumadocs-core/search/server", () => ({ createFromSource: createFromSourceMock }));

vi.mock("./docs-source", () => ({ docsSource: docsSourceMock }));

describe("docsSearch", () => {
  it("builds the search API over the docs source with english stemming", () => {
    expect(createFromSourceArgs).toStrictEqual([[docsSourceMock, { language: "english" }]]);
    expect(docsSearch).toBe(searchApiMock);
  });
});
