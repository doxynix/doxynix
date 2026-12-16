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

  it("builds a bare wiki link when only one of owner and name is provided", async () => {
    const ownerOnly = await markdownToHtml({
      content: "[[Getting Started]]",
      owner: "demo-owner",
    });
    const nameOnly = await markdownToHtml({ content: "[[Getting Started]]", name: "demo-repo" });

    expect(ownerOnly).toContain("code?node=group:Getting%20Started");
    expect(ownerOnly).not.toContain("/dashboard/repo/");
    expect(nameOnly).toContain("code?node=group:Getting%20Started");
    expect(nameOnly).not.toContain("/dashboard/repo/");
  });

  it("expands a piped wiki alias and trims the target path", async () => {
    const html = await markdownToHtml({ content: "[[  Getting Started  |Docs]]" });

    expect(html).toContain("group:Getting%20Started");
    expect(html).toContain(">Docs</a>");
    expect(html).not.toContain("%20%20");
  });

  // breaks when: the raw-code decorator stops preserving a mermaid fence body.
  it("keeps the raw source of a mermaid fence for the client renderer", async () => {
    const html = await markdownToHtml({ content: "```mermaid\ngraph TD;\n  A-->B\n```" });

    expect(html).toContain('data-raw="graph TD;\n  A-->B\n"');
    expect(html).toContain("language-mermaid-raw");
  });

  it("decorates an empty mermaid fence with an empty raw payload", async () => {
    const html = await markdownToHtml({ content: "```mermaid\n```" });

    expect(html).toContain('data-raw=""');
    expect(html).toContain("language-mermaid-raw");
  });

  // breaks when: pre/code detection widens to every element or to every code block.
  it("only decorates code areas that live inside a pre element", async () => {
    const html = await markdownToHtml({
      content: '<div><code class="language-mermaid">x</code></div>\n\n<pre>hello</pre>',
    });

    expect(html).not.toContain("data-raw");
    expect(html).toContain('class="language-mermaid"');
    expect(html).not.toContain("language-mermaid-raw");
  });

  // breaks when: the mermaid class test drops to exact equality, fails on prefixes,
  // requires every class to match, or matches every class via startsWith("").
  it("recognizes exact, prefixed and multi-class mermaid fences", async () => {
    const prefixed = await markdownToHtml({ content: "```mermaid-extra\nx\n```" });
    const multiClass = await markdownToHtml({
      content: '<pre><code class="language-mermaid foo">x</code></pre>',
    });

    expect(prefixed).toContain("language-mermaid-raw");
    expect(multiClass).toContain("language-mermaid-raw");
  });

  it("leaves ordinary code fences highlighted", async () => {
    const markdown = await markdownToHtml({ content: "```js\nconst a = 1;\n```" });
    const raw = await markdownToHtml({
      content: '<pre><code class="language-js">node</code></pre>',
    });

    expect(markdown).toContain('class="shiki');
    expect(markdown).not.toContain("language-mermaid-raw");
    expect(raw).not.toContain("language-mermaid-raw");
  });

  it("renders an empty pre element without crashing", async () => {
    const html = await markdownToHtml({ content: "<pre></pre>" });

    expect(html).toContain("<pre></pre>");
  });

  // breaks when: an allowed tag or attribute is removed from the sanitizer schema.
  it("keeps benign raw tags and the attributes the sanitizer allows", async () => {
    const html = await markdownToHtml({
      content: [
        '<div id="note" class="callout" aria-hidden="true"><span class="label">ok</span></div>',
        "<pre>p</pre>",
        "<code>c</code>",
        "<math><mi>x</mi><mn>1</mn><mo>+</mo><ms>s</ms><mspace></mspace><mtext>t</mtext></math>",
      ].join("\n\n"),
    });

    expect(html).toContain('id="user-content-note"');
    expect(html).toContain('class="callout"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("<span");
    expect(html).toContain("<pre>p</pre>");
    expect(html).toContain("<code>c</code>");
    for (const tag of ["math", "mi", "mn", "mo", "ms", "mspace", "mtext"]) {
      expect(html).toContain(`<${tag}>`);
    }
  });

  // breaks when: the sanitizer drops its img src host/path allowlist.
  it("removes external tracking images", async () => {
    const html = await markdownToHtml({
      content: "![badge](https://badge-service.example.com/check?repo=1)",
    });

    expect(html).not.toContain("badge-service.example.com");
  });

  it("keeps allowlisted badge images", async () => {
    const html = await markdownToHtml({
      content: "![build](https://img.shields.io/badge/build-passing-green)",
    });

    expect(html).toContain("img.shields.io");
  });

  // breaks when: the allowlist stops rejecting protocol-relative or backslash paths.
  it("rejects protocol-relative and backslash image sources", async () => {
    const html = await markdownToHtml({
      content: [
        "![protocol-relative](//evil.example/track.png)",
        "![backslash](/\\evil.example/track.png)",
        '<img src="//evil.example/track.png">',
        '<img src="/\\evil.example/track.png">',
      ].join("\n\n"),
    });

    expect(html).not.toContain("evil.example");
  });

  // breaks when: leading ASCII whitespace/control characters pass img src validation.
  it("rejects whitespace-prefixed protocol-relative image sources", async () => {
    const html = await markdownToHtml({
      content: [
        '<img src=" //evil.example/track.png">',
        '<img src="\t//evil.example/track.png">',
        '<img src="&#x09;//evil.example/track.png">',
      ].join("\n\n"),
    });

    expect(html).not.toContain("evil.example");
  });

  // breaks when: embedded control characters pass img src validation.
  it("rejects embedded control characters in image sources", async () => {
    const html = await markdownToHtml({
      content: [
        '<img src="/\t/evil.example/x.png">',
        '<img src="/&#9;/evil.example/x.png">',
        '<img src="/\n/evil.example/x.png">',
        '<img src="/\r/evil.example/x.png">',
        '<img src="/&#10;/evil.example/x.png">',
      ].join("\n\n"),
    });

    expect(html).not.toContain("evil.example");
  });

  // breaks when: the allowlist stops rejecting non-allowlisted URL schemes.
  it("rejects unsafe image URL schemes", async () => {
    const html = await markdownToHtml({
      content: [
        "![http](http://evil.example/track.png)",
        "![https](https://evil.example/track.png)",
        "![javascript](javascript:alert(1))",
        "![data](data:image/png;base64,AAAA)",
        '<img src="http://evil.example/track.png">',
        '<img src="javascript:alert(1)">',
        '<img src="data:image/png;base64,AAAA">',
      ].join("\n\n"),
    });

    expect(html).not.toContain("evil.example");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:image");
  });

  it("keeps allowlisted relative image paths", async () => {
    const html = await markdownToHtml({
      content: [
        "![current](./logo.png)",
        "![parent](../logo.png)",
        "![nested](images/logo.png)",
      ].join("\n\n"),
    });

    expect(html).toContain('src="./logo.png"');
    expect(html).toContain('src="../logo.png"');
    expect(html).toContain('src="images/logo.png"');
  });

  // breaks when: the sanitizer stops stripping a dangerous tag, protocol, or event attribute.
  it("strips event handlers, unsafe protocols and nested script vectors", async () => {
    const html = await markdownToHtml({
      content: [
        "<script>alert(1)</script>",
        '<iframe src="https://evil.test"></iframe>',
        "<style>body{display:none}</style>",
        '<img src="/x" onerror="alert(1)" onclick="alert(2)" onload="alert(3)">',
        '<a href="javascript:alert(1)">a</a>',
        '<a href="JaVaScRiPt:alert(1)">b</a>',
        '<a href="javascript&#x3A;alert(1)">c</a>',
        '<a href="data:text/html,<script>alert(1)</script>">d</a>',
        '<a href="vbscript:alert(1)">e</a>',
        "<svg><script>alert(1)</script></svg>",
        '<a href="https://example.com/safe">ok</a>',
      ].join("\n\n"),
    });

    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<iframe/i);
    expect(html).not.toMatch(/<style/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/javascript:/i);
    expect(html).not.toMatch(/vbscript:/i);
    expect(html).not.toMatch(/data:text\/html/i);
    expect(html).toContain('src="/x"');
    expect(html).toContain('href="https://example.com/safe"');
  });

  it("appends the heading anchor after the text with the hover-link controls", async () => {
    const html = await markdownToHtml({ content: "## Hello World" });

    expect(html).toContain('<h2 id="hello-world">Hello World<a ');
    expect(html).toContain('<span class="hover-link ml-2 opacity-30 text-sm select-none">#</span>');
  });

  it("marks external links nofollow noopener noreferrer and leaves relative links alone", async () => {
    const html = await markdownToHtml({
      content: "[docs](https://example.com/page)\n\n[local](/dashboard)",
    });

    expect(html).toContain(
      '<a href="https://example.com/page" rel="nofollow noopener noreferrer" target="_blank">docs</a>',
    );
    expect(html).toContain('<a href="/dashboard">local</a>');
  });

  // breaks when: the table-of-contents heading list or its tight list rendering changes.
  it("builds a tight table of contents under a recognized heading", async () => {
    const html = await markdownToHtml({
      content: "## содержание\n\n## Alpha\n\ntext\n",
    });

    expect(html).toContain('<li><a href="#alpha">Alpha</a></li>');
  });

  it("highlights a fence without a language as plaintext", async () => {
    const html = await markdownToHtml({ content: "```\nplain text\n```" });

    expect(html).toContain('class="shiki');
    expect(html).toContain("<span>plain text</span>");
  });

  it("applies highlight, diff and focus notation transformers", async () => {
    const html = await markdownToHtml({
      content:
        "```ts\n// [!code highlight]\nconst a = 1;\n// [!code ++]\nconst b = 2;\n// [!code focus]\n```",
    });

    expect(html).toContain("has-highlighted");
    expect(html).toContain("has-diff");
    expect(html).toContain("has-focused");
    expect(html).toContain('class="line highlighted"');
    expect(html).toContain('class="line diff add"');
  });
});
