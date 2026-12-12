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
  data: { title: string; description?: string; getText: () => Promise<string> };
};

function docsPage(url: string, title: string, description?: string): DocPage {
  return { data: { description, getText: vi.fn(async () => ""), title }, url };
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

const quickstart = docsPage(
  "/docs/getting-started",
  "Quickstart",
  "Install the CLI and run your first analysis.",
);
const faq = docsPage("/docs/faq", "FAQ");

beforeEach(() => {
  vi.clearAllMocks();
  useDocs([quickstart, faq]);
});

describe("GET /llms.txt", () => {
  it("serves the docs index as plain text", async () => {
    const response = GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    await expect(response.text()).resolves.toBe(
      [
        "# Documentation",
        "",
        "- [Quickstart](/docs/getting-started): Install the CLI and run your first analysis.",
        "- [FAQ](/docs/faq)",
      ].join("\n"),
    );
  });

  it("caches the index publicly for an hour and at the edge for a day", () => {
    expect(GET().headers.get("cache-control")).toBe("public, max-age=3600, s-maxage=86400");
  });

  it("serves only the root heading when no pages are published", async () => {
    useDocs([]);

    const response = GET();

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("# Documentation\n");
  });
});
