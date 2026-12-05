import { beforeAll, describe, expect, it } from "vitest";

import { markdownToHtml } from "./markdown-to-html";

beforeAll(async () => {
  await markdownToHtml({ content: "```ts\nconst warm = 1;\n```" });
}, 120_000);

describe("markdown-to-html", () => {
  it("returns empty output for blank content", async () => {
    await expect(markdownToHtml({ content: "" })).resolves.toBe("");
  });

  it("sanitizes XSS payloads while rendering markdown structure", async () => {
    const html = await markdownToHtml({
      content: [
        "# Title",
        "",
        "- first item",
        "- second item",
        "",
        '<script>alert("boom")</script>',
        '<img src="x" onerror="alert(1)" />',
      ].join("\n"),
      name: "demo-repo",
      owner: "demo-owner",
    });

    expect(html).toContain("Title");
    expect(html).toContain("<li>");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
  });

  it("renders GitHub alerts from > [!NOTE] blockquotes", async () => {
    const html = await markdownToHtml({
      content: "> [!NOTE]\n> Useful info for the user.",
    });

    expect(html).toContain("markdown-alert-note");
    expect(html).toContain("markdown-alert-title");
    expect(html).not.toContain("[!NOTE]");
  });

  it("highlights exotic and niche languages without crashing", async () => {
    const html = await markdownToHtml({
      content: "```fortran\nprogram hello\n  print *, 'hi'\nend program hello\n```",
    });

    expect(html).toContain("<pre");
  });

  it("falls back to plain text for unknown languages", async () => {
    const html = await markdownToHtml({
      content: "```klingon\ntlhIngan Hol\n```",
    });

    expect(html).toContain("<pre");
    expect(html).not.toMatch(/Cannot highlight|Unknown language/i);
  });

  it("strips style attributes from raw HTML but keeps className", async () => {
    const html = await markdownToHtml({
      content: '<div class="note" style="display:none">hello</div>',
    });

    expect(html).toContain('class="note"');
    expect(html).not.toContain("style=");
  });

  it("marks mermaid fences as raw so the client can render them", async () => {
    const html = await markdownToHtml({
      content: "```mermaid\ngraph TD; A-->B\n```",
    });

    expect(html).toContain("language-mermaid-raw");
  });

  it("drops raw HTML the sanitizer does not allow", async () => {
    const html = await markdownToHtml({
      content: [
        '<iframe src="https://evil.test"></iframe>',
        '<a href="javascript:alert(1)">click</a>',
        "<pre>plain text</pre>",
        "<pre><code></code></pre>",
      ].join("\n"),
    });

    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("plain text");
  });

  it("builds a repo-relative wiki link when owner and name are known", async () => {
    const html = await markdownToHtml({
      content: "[[Getting Started]]",
      name: "demo-repo",
      owner: "demo-owner",
    });

    expect(html).toContain("/dashboard/repo/demo-owner/demo-repo/code");
    expect(html).toContain("group:Getting%20Started");
    expect(html).toContain("path=Getting%20Started");
  });

  it("builds a bare wiki link when owner or name is missing", async () => {
    const html = await markdownToHtml({ content: "[[Getting Started]]" });

    expect(html).toContain("code?node=group:Getting%20Started");
    expect(html).not.toContain("/dashboard/repo/");
  });
});
