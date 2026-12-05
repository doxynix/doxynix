import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
}));

vi.mock("@/shared/lib/docs-search", () => ({
  docsSearch: { search: mocks.search },
}));

import { docsChatTools } from "./docs-chat.tool";

const options = { context: {}, messages: [], toolCallId: "call-1" };

type SearchResult = {
  breadcrumbs?: string[];
  content: string;
  url: string;
};

function result(url: string, content = "snippet", breadcrumbs?: string[]): SearchResult {
  return { breadcrumbs, content, url };
}

type DocResult = { doc: { title: string; url: string }; snippet: string };

async function run(query = "billing plans"): Promise<DocResult[]> {
  return (await docsChatTools.search.execute({ query }, options)) as DocResult[];
}

describe("docsChatTools.search", () => {
  it("deduplicates anchors, caps at five results and maps the title", async () => {
    mocks.search.mockResolvedValue([
      result("/docs/billing#plans", "first", ["Docs", "Billing"]),
      result("/docs/billing#invoices", "duplicate page"),
      result("/docs/a", "a"),
      result("/docs/b", "b"),
      result("/docs/c", "c"),
      result("/docs/d", "d"),
      result("/docs/e", "e"),
      result("/docs/f", "f"),
    ]);

    const output = await run();

    expect(output).toHaveLength(5);
    expect(output[0]).toEqual({
      doc: { title: "Billing", url: "/docs/billing#plans" },
      snippet: "first",
    });
    expect(output[1]?.doc.title).toBe("Doxynix documentation");
    expect(output.map((entry) => entry.doc.url)).toEqual([
      "/docs/billing#plans",
      "/docs/a",
      "/docs/b",
      "/docs/c",
      "/docs/d",
    ]);
  });

  it("caps a snippet at 800 characters", async () => {
    mocks.search.mockResolvedValue([result("/docs/long", "x".repeat(900))]);

    const output = await run();

    expect(output[0]?.snippet).toHaveLength(800);
  });

  it("returns an empty list when nothing matches", async () => {
    mocks.search.mockResolvedValue([]);

    await expect(run()).resolves.toEqual([]);
  });

  it("trims the query and rejects short or oversized input", () => {
    const schema = docsChatTools.search.inputSchema as unknown as {
      parse: (value: unknown) => unknown;
    };

    expect(schema.parse({ query: "  billing  " })).toEqual({ query: "billing" });
    expect(() => schema.parse({ query: "a" })).toThrow(/2 characters/);
    expect(() => schema.parse({ query: "x".repeat(201) })).toThrow(/200 characters/);
  });
});
