import { describe, expect, it, vi } from "vitest";

const mocks = {
  defineDocs: vi.fn(),
  loader: vi.fn(),
  toFumadocsSource: vi.fn(),
};

const fumadocsSource = { tag: "fumadocs-source" };
const loaderOutput = { tag: "loader-output" };

mocks.defineDocs.mockReturnValue({ toFumadocsSource: mocks.toFumadocsSource });
mocks.toFumadocsSource.mockReturnValue(fumadocsSource);
mocks.loader.mockReturnValue(loaderOutput);

vi.doMock("fumadocs-mdx/macro", () => ({ defineDocs: mocks.defineDocs }));
vi.doMock("fumadocs-core/source", () => ({ loader: mocks.loader }));

const { docsSource } = await import("./docs-source");

// Captured as plain values: call history recorded before a test runs is cleared for the test.
const observed = {
  defineDocsArgs: mocks.defineDocs.mock.calls[0]?.[0],
  loaderArgs: mocks.loader.mock.calls[0]?.[0],
  toFumadocsSourceCalls: mocks.toFumadocsSource.mock.calls.length,
};

describe("docsSource", () => {
  it("discovers the app's content/docs collection with processed markdown enabled", () => {
    expect(observed.defineDocsArgs).toEqual({
      dir: "content/docs",
      docs: { postprocess: { includeProcessedMarkdown: true } },
    });
  });

  it("hands the compiled collection to the loader under the /docs base URL", () => {
    expect(observed.toFumadocsSourceCalls).toBe(1);
    expect(observed.loaderArgs).toEqual({
      baseUrl: "/docs",
      source: fumadocsSource,
    });
    expect(docsSource).toBe(loaderOutput);
  });

  it("rejects when the collection cannot be built, such as a missing docs file", async () => {
    mocks.defineDocs.mockImplementationOnce(() => {
      throw new Error("ENOENT: content/docs/missing.mdx");
    });
    vi.resetModules();

    await expect(import("./docs-source")).rejects.toThrow(/ENOENT: content\/docs\/missing\.mdx/);
  });
});
