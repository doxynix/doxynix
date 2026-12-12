import { describe, expect, it } from "vitest";

import { DocumentFormatter } from "./section-graph-linker";

describe("DocumentFormatter.withGraphLinks", () => {
  it("splits a document into sections by headings", () => {
    const document = [
      "# Overview",
      "Intro text.",
      "",
      "## API",
      "The file src/routes.ts exposes REST endpoints.",
    ].join("\n");

    const result = DocumentFormatter.withGraphLinks(document, null, "README", "1.0.0");

    expect(result.type).toBe("README");
    expect(result.version).toBe("1.0.0");
    expect(result.sections).toEqual([
      expect.objectContaining({
        content: "Intro text.",
        endLine: 2,
        startLine: 0,
        title: "Overview",
      }),
      expect.objectContaining({
        content: "The file src/routes.ts exposes REST endpoints.",
        endLine: 4,
        startLine: 3,
        title: "API",
      }),
    ]);
  });

  it("text before the first heading lands in the Preamble section", () => {
    const result = DocumentFormatter.withGraphLinks(
      "Lead text.\n\n# Title\nBody",
      null,
      "README",
      "1",
    );

    expect(result.sections).toEqual([
      expect.objectContaining({
        content: "Lead text.",
        endLine: 1,
        startLine: 0,
        title: "Preamble",
      }),
      expect.objectContaining({ content: "Body", endLine: 3, startLine: 2, title: "Title" }),
    ]);
  });

  it("without headings, a single Document section is created", () => {
    const result = DocumentFormatter.withGraphLinks("just text", null, "README", "v1");

    expect(result.sections).toEqual([
      expect.objectContaining({
        content: "just text",
        endLine: 0,
        startLine: 0,
        title: "Document",
      }),
    ]);
  });

  it("an empty document yields an empty section list", () => {
    expect(DocumentFormatter.withGraphLinks("", null, "README", "1").sections).toEqual([]);
  });

  it("section id normalizes doc type and heading", () => {
    const result = DocumentFormatter.withGraphLinks("## My Great Section\n", null, "README", "1");

    expect(result.sections[0]?.id).toBe("section-readme-my-great-section");
  });

  it("links graphNodeIds by component and file mentions", () => {
    const graph = {
      nodes: [
        { id: "node-1", label: "UserService" },
        { id: "node-2", name: "src/app.ts" },
        { id: "node-3", label: "Unrelated" },
      ],
    };
    const document = [
      "# Features",
      "The component named UserService handles auth.",
      "The file src/app.ts is the entry.",
    ].join("\n");

    const result = DocumentFormatter.withGraphLinks(document, graph, "README", "1");

    expect(result.sections[0]?.graphNodeIds).toEqual(["node-1", "node-2"]);
  });

  it("links graphNodeIds by section heading similarity", () => {
    const graph = { nodes: [{ id: "api-node", label: "API Routes" }] };

    const result = DocumentFormatter.withGraphLinks(
      "# API Routes\nSome text",
      graph,
      "README",
      "1",
    );

    expect(result.sections[0]?.graphNodeIds).toEqual(["api-node"]);
  });

  it("graphNodeIds are empty when no graph is provided", () => {
    const result = DocumentFormatter.withGraphLinks("# Section\nBody", undefined, "README", "1");

    expect(result.sections[0]?.graphNodeIds).toEqual([]);
  });

  it("links each section only to the nodes it mentions or resembles", () => {
    const graph = {
      nodes: [
        { id: "user-node", label: "UserService" },
        { id: "db-node", label: "DatabaseLayer" },
        { id: "ghost-node", label: "UnreferencedThing" },
      ],
    };
    const document = [
      "# Authentication",
      "The component named UserService validates tokens.",
      "# Storage",
      "The module DatabaseLayer owns migrations.",
    ].join("\n");

    const sections = DocumentFormatter.withGraphLinks(document, graph, "README", "1").sections;

    expect(sections[0]?.graphNodeIds).toEqual(["user-node"]);
    expect(sections[1]?.graphNodeIds).toEqual(["db-node"]);
    expect(sections.flatMap((section) => section.graphNodeIds)).not.toContain("ghost-node");
  });

  it("orders links by graph order and emits each node once per section", () => {
    const graph = {
      nodes: [
        { id: "zeta-node", label: "Zeta" },
        { id: "alpha-node", label: "Alpha" },
      ],
    };

    const sections = DocumentFormatter.withGraphLinks(
      "# Features\nThe module Alpha and the module Zeta and the module Alpha again.",
      graph,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.graphNodeIds).toEqual(["zeta-node", "alpha-node"]);
  });

  it("leaves a section unlinked when it mentions a component absent from the graph", () => {
    const graph = { nodes: [{ id: "known", label: "KnownService" }] };

    const sections = DocumentFormatter.withGraphLinks(
      "# Features\nThe component MissingService is documented but the graph only has KnownService.",
      graph,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.graphNodeIds).toEqual([]);
  });

  it("ignores nodes whose name is too short to compare", () => {
    const graph = { nodes: [{ id: "short", label: "x" }] };

    const sections = DocumentFormatter.withGraphLinks(
      "# X\nSome text",
      graph,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.graphNodeIds).toEqual([]);
  });

  it("links a node when its name is a fragment of a title word", () => {
    const graph = { nodes: [{ id: "auth-node", label: "Auth" }] };

    const sections = DocumentFormatter.withGraphLinks(
      "# Authentication flow\nDetails",
      graph,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.graphNodeIds).toEqual(["auth-node"]);
  });

  it("ignores nodes that have neither a label nor a name", () => {
    const graph = { nodes: [{ id: "bare-node" }] };

    const sections = DocumentFormatter.withGraphLinks(
      "# Overview\nText",
      graph,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.graphNodeIds).toEqual([]);
  });

  // breaks when: the heading anchor is dropped, so a '#' inside body text starts a section.
  it("does not treat a '#' inside a body line as a heading", () => {
    const result = DocumentFormatter.withGraphLinks(
      "# Title\nA # hash inside",
      null,
      "README",
      "1",
    );

    expect(result.sections).toHaveLength(1);
    expect(result.sections[0]).toMatchObject({ content: "A # hash inside", title: "Title" });
  });

  // breaks when: a whitespace run in a heading no longer collapses into one slug separator.
  it("collapses whitespace runs in a section id", () => {
    const result = DocumentFormatter.withGraphLinks(
      "## My  Great   Section\n",
      null,
      "README",
      "1",
    );

    expect(result.sections[0]?.id).toBe("section-readme-my-great-section");
  });

  // breaks when: the mention patterns stop tolerating extra whitespace between words.
  it("links a component mention written with extra whitespace", () => {
    const graph = { nodes: [{ id: "user-node", label: "UserService" }] };

    const sections = DocumentFormatter.withGraphLinks(
      "# Features\nThe component  named  UserService handles auth.",
      graph,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.graphNodeIds).toEqual(["user-node"]);
  });

  it("links a file mention written with extra whitespace", () => {
    const graph = { nodes: [{ id: "app-node", name: "src/app.ts" }] };

    const sections = DocumentFormatter.withGraphLinks(
      "# Entry\nThe file  src/app.ts is the entry.",
      graph,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.graphNodeIds).toEqual(["app-node"]);
  });

  // breaks when: the capture swallows the sentence punctuation that follows a path, so prose
  // mentions ("See the file src/app.ts.") never link to the node they name.
  it("links a file mention followed by sentence punctuation", () => {
    const graph = { nodes: [{ id: "app-node", name: "src/app.ts" }] };

    for (const line of [
      "See the file src/app.ts.",
      "The file src/app.ts, which wraps it.",
      "The path src/app.ts) is wrong here.",
      // Two trailing marks in a row: stripping only one leaves the path unmatchable.
      "See the file src/app.ts).",
    ]) {
      const sections = DocumentFormatter.withGraphLinks(
        `# Entry
${line}`,
        graph,
        "README",
        "1",
      ).sections;

      expect(sections[0]?.graphNodeIds).toEqual(["app-node"]);
    }
  });

  // breaks when: the `### component: Name` shape loses its whitespace handling or capture width.
  it("links the '### component:' mention shape", () => {
    const graph = { nodes: [{ id: "widget-node", label: "Widget" }] };

    const sections = DocumentFormatter.withGraphLinks(
      "# Parts\nsee ###  component:  Widget in the prose",
      graph,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.graphNodeIds).toEqual(["widget-node"]);
  });

  // breaks when: section content is joined without the newline separator.
  it("joins multi-line section content with newlines", () => {
    const document = ["## One", "first a", "first b", "## Two", "second a", "second b"].join("\n");

    const sections = DocumentFormatter.withGraphLinks(document, null, "README", "1").sections;

    expect(sections[0]?.content).toBe("first a\nfirst b");
    expect(sections[1]?.content).toBe("second a\nsecond b");
  });

  // breaks when: whitespace-only text before the first heading counts as a preamble.
  it("does not create a Preamble for whitespace-only text before the first heading", () => {
    const result = DocumentFormatter.withGraphLinks("   \n  \n# Title\nBody", null, "README", "1");

    expect(result.sections.map((section) => section.title)).toEqual(["Title"]);
  });

  // breaks when: the Preamble content joins without newlines or loses its identifier.
  it("keeps a multi-line Preamble joined and identified", () => {
    const result = DocumentFormatter.withGraphLinks(
      "Lead one.\nLead two.\n# Title\nBody",
      null,
      "README",
      "1",
    );

    const preamble = result.sections[0];
    expect(preamble?.content).toBe("Lead one.\nLead two.");
    expect(preamble?.id).toBe("section-readme-preamble");
  });

  // breaks when: a heading title keeps its trailing whitespace.
  it("trims trailing whitespace from a heading title", () => {
    const result = DocumentFormatter.withGraphLinks("## Spaced   \nBody", null, "README", "1");

    expect(result.sections[0]?.title).toBe("Spaced");
    expect(result.sections[0]?.id).toBe("section-readme-spaced");
  });

  // breaks when: the final section content keeps its trailing blank lines.
  it("trims trailing blank lines from the final section content", () => {
    const result = DocumentFormatter.withGraphLinks("# Title\nBody\n\n", null, "README", "1");

    expect(result.sections[0]?.content).toBe("Body");
  });

  // breaks when: a whitespace-only document becomes a Document section.
  it("treats a whitespace-only document as empty", () => {
    expect(DocumentFormatter.withGraphLinks("   \n  ", null, "README", "1").sections).toEqual([]);
  });

  // breaks when: a heading-less document is not trimmed or loses its Document identifier.
  it("trims a heading-less document and names its Document section", () => {
    const sections = DocumentFormatter.withGraphLinks(
      "  just text  ",
      null,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.content).toBe("just text");
    expect(sections[0]?.id).toBe("section-readme-document");
  });

  // breaks when: a nameless node falls back to a placeholder that matches generic title words.
  it("ignores a nameless node even when the heading shares generic words", () => {
    const graph = { nodes: [{ id: "bare-node" }] };

    const sections = DocumentFormatter.withGraphLinks(
      "# What was here\nText",
      graph,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.graphNodeIds).toEqual([]);
  });

  // breaks when: one-letter node names survive the word filter and match as substrings.
  it("does not link a single-letter node name to a longer title word", () => {
    const graph = { nodes: [{ id: "a-node", label: "A" }] };

    const sections = DocumentFormatter.withGraphLinks(
      "# Database\nText",
      graph,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.graphNodeIds).toEqual([]);
  });

  // breaks when: one-letter title words survive the word filter and match as substrings.
  it("does not link a node to a single-letter title word", () => {
    const graph = { nodes: [{ id: "db-node", label: "Database" }] };

    const sections = DocumentFormatter.withGraphLinks("# A\nText", graph, "README", "1").sections;

    expect(sections[0]?.graphNodeIds).toEqual([]);
  });

  // breaks when: the empty string survives the title word filter and matches every name.
  it("does not link every node to a heading with an empty title", () => {
    const graph = { nodes: [{ id: "any-node", label: "Anything" }] };

    const sections = DocumentFormatter.withGraphLinks("# \nBody", graph, "README", "1").sections;

    expect(sections[0]?.graphNodeIds).toEqual([]);
  });

  // breaks when: content is folded to upper case before matching, because 'Straße' becomes 'STRASSE'.
  it("matches a body mention whose name folds differently in upper case", () => {
    const graph = { nodes: [{ id: "strasse-node", name: "Straße" }] };

    const sections = DocumentFormatter.withGraphLinks(
      "# Files\nThe file Straße is the entry.",
      graph,
      "README",
      "1",
    ).sections;

    expect(sections[0]?.graphNodeIds).toEqual(["strasse-node"]);
  });
});
