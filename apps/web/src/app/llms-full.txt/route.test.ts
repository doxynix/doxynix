import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  docsSource: {
    getNodeMeta: vi.fn(),
    getNodePage: vi.fn(),
    getPages: vi.fn(),
    getPageTree: vi.fn(),
  },
}));

vi.mock("@/shared/lib/docs-source", () => ({ docsSource: mocks.docsSource }));

import { GET } from "./route";

type DocPage = {
  url: string;
  data: { title: string; getText: (type: string) => Promise<string> };
};

function docsPage(url: string, title: string, body: string): DocPage {
  return { data: { getText: vi.fn(async () => body), title }, url };
}

function pageNode(url: string) {
  return { name: url, type: "page" as const, url };
}

function useDocs(pages: DocPage[]) {
  const pagesByUrl = new Map(pages.map((page) => [page.url, page]));

  mocks.docsSource.getPageTree.mockReturnValue({
    children: pages.map((page) => pageNode(page.url)),
    name: "docs",
    root: true,
    type: "folder",
  });
  mocks.docsSource.getPages.mockReturnValue(pages);
  mocks.docsSource.getNodePage.mockImplementation((node: { url?: string }) =>
    node.url == null ? undefined : pagesByUrl.get(node.url),
  );
  mocks.docsSource.getNodeMeta.mockReturnValue({ data: { title: "Documentation" } });
}

const quickstart = docsPage("/docs/getting-started", "Quickstart", "Run your first analysis.");
const faq = docsPage("/docs/faq", "FAQ", "Common questions.");

beforeEach(() => {
  vi.clearAllMocks();
  useDocs([quickstart, faq]);
});

describe("GET /llms-full.txt", () => {
  it("serves every page as a title, its URL and its processed body, in source order", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    await expect(response.text()).resolves.toBe(
      [
        "# Quickstart (/docs/getting-started)",
        "",
        "Run your first analysis.",
        "",
        "# FAQ (/docs/faq)",
        "",
        "Common questions.",
      ].join("\n"),
    );
  });

  it("caches the full corpus publicly for an hour and at the edge for a day", async () => {
    const response = await GET();

    expect(response.headers.get("cache-control")).toBe("public, max-age=3600, s-maxage=86400");
  });

  it("serves an empty body when no pages are published", async () => {
    useDocs([]);

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    await expect(response.text()).resolves.toBe("");
  });
});
