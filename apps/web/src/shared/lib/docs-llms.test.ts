import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

type PageNode = { type: "page"; name: string; url: string };
type FolderNode = { type: "folder"; name: string; children: TreeNode[] };
type TreeNode = PageNode | FolderNode;
type MetaNode = { data: { title?: string; description?: string } };
type DocPage = {
  url: string;
  data: {
    title: string;
    description?: string;
    getText: Mock<(type: string) => Promise<string>>;
  };
};

const mocks = vi.hoisted(() => ({
  docsSource: {
    getNodeMeta: vi.fn(),
    getNodePage: vi.fn(),
    getPages: vi.fn(),
    getPageTree: vi.fn(),
  },
}));

vi.mock("./docs-source", () => ({ docsSource: mocks.docsSource }));

import { docsLlms, LLMS_CONTENT_TYPE } from "./docs-llms";

function makePage(url: string, title: string, body: string, description?: string): DocPage {
  return {
    data: {
      description,
      getText: vi.fn<(type: string) => Promise<string>>(async () => body),
      title,
    },
    url,
  };
}

function pageNode(url: string): PageNode {
  return { name: url, type: "page", url };
}

function folderNode(name: string, children: TreeNode[]): FolderNode {
  return { children, name, type: "folder" };
}

const quickstart = makePage(
  "/docs/getting-started",
  "Quickstart",
  "Run your first analysis.",
  "Install the CLI and run your first analysis.",
);
const architecture = makePage(
  "/docs/concepts/architecture",
  "Architecture",
  "How the pipeline is assembled.",
);
const faq = makePage("/docs/faq", "FAQ", "Common questions.");

const conceptsFolder = folderNode("concepts", [pageNode(architecture.url)]);
const docsTree = {
  children: [pageNode(quickstart.url), conceptsFolder, pageNode(faq.url)],
  name: "docs",
  root: true,
  type: "folder" as const,
};

const docsMeta = new Map<string, MetaNode>([
  ["docs", { data: { description: "Learn Doxynix.", title: "Documentation" } }],
  ["concepts", { data: { title: "Concepts" } }],
]);

function useSource(tree: unknown, pages: DocPage[], meta: Map<string, MetaNode>) {
  const pagesByUrl = new Map(pages.map((page) => [page.url, page]));

  mocks.docsSource.getPageTree.mockReturnValue(tree);
  mocks.docsSource.getPages.mockReturnValue(pages);
  mocks.docsSource.getNodePage.mockImplementation((node: { url?: string }) =>
    node.url == null ? undefined : pagesByUrl.get(node.url),
  );
  mocks.docsSource.getNodeMeta.mockImplementation((node: { name?: string }) =>
    node.name == null ? undefined : meta.get(node.name),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useSource(docsTree, [quickstart, architecture, faq], docsMeta);
});

describe("docsLlms", () => {
  it("is served as plain text so agents parse it as markdown", () => {
    expect(LLMS_CONTENT_TYPE).toBe("text/plain; charset=utf-8");
  });

  it("lists every docs page with its URL, in source-tree order and with folder nesting", () => {
    expect(docsLlms.index()).toBe(
      [
        "# Documentation",
        "",
        "> Learn Doxynix.",
        "",
        "- [Quickstart](/docs/getting-started): Install the CLI and run your first analysis.",
        "- Concepts",
        "  - [Architecture](/docs/concepts/architecture)",
        "- [FAQ](/docs/faq)",
      ].join("\n"),
    );
  });

  it("renders each page as a title, its URL and the processed markdown body", async () => {
    await expect(docsLlms.full()).resolves.toBe(
      [
        "# Quickstart (/docs/getting-started)",
        "",
        "Run your first analysis.",
        "",
        "# Architecture (/docs/concepts/architecture)",
        "",
        "How the pipeline is assembled.",
        "",
        "# FAQ (/docs/faq)",
        "",
        "Common questions.",
      ].join("\n"),
    );
  });

  it("reads the processed markdown variant of every page", async () => {
    await docsLlms.full();

    expect(quickstart.data.getText).toHaveBeenCalledWith("processed");
    expect(architecture.data.getText).toHaveBeenCalledWith("processed");
    expect(faq.data.getText).toHaveBeenCalledWith("processed");
  });

  it("emits only the root heading when there are no docs pages", async () => {
    useSource(
      { children: [], name: "docs", root: true, type: "folder" },
      [],
      new Map([["docs", { data: { title: "Documentation" } }]]),
    );

    expect(docsLlms.index()).toBe("# Documentation\n");
    await expect(docsLlms.full()).resolves.toBe("");
  });

  it("still builds the index from metadata when a page file cannot be read", async () => {
    quickstart.data.getText.mockRejectedValue(
      new Error("ENOENT: content/docs/getting-started.mdx"),
    );

    expect(docsLlms.index()).toContain("- [Quickstart](/docs/getting-started):");
    await expect(docsLlms.full()).rejects.toThrow(/ENOENT: content\/docs\/getting-started\.mdx/);
  });
});
