import { describe, expect, it } from "vitest";

import { wrapUntrusted } from "./untrusted-content";

describe("wrapUntrusted", () => {
  it("wraps content in CDATA with trust=none", () => {
    const out = wrapUntrusted("untrusted_file", "const x = 1;", { path: "src/x.ts" });

    expect(out).toContain('<untrusted_file path="src/x.ts" trust="none">');
    expect(out).toContain("<![CDATA[");
    expect(out).toContain("const x = 1;");
  });

  it("cannot be closed early by a literal ]]>", () => {
    const out = wrapUntrusted("untrusted_file", "a ]]> b");

    expect(out).toContain("a ]]&gt; b");
    expect(out).not.toContain("a ]]> b");
  });

  it("escapes attribute quotes", () => {
    const out = wrapUntrusted("untrusted_file", "x", { path: 'a"b&c' });

    expect(out).toContain('path="a&quot;b&amp;c"');
  });
});
