import { describe, expect, it } from "vitest";

import { countSourceStats } from "./code-counter";

describe("countSourceStats", () => {
  it("counts empty string as zeros", () => {
    expect(countSourceStats("", "ts")).toEqual({
      comments: 0,
      empty: 0,
      source: 0,
      todos: 0,
      total: 0,
    });
  });

  it("handles TypeScript single, block, and mixed comments", () => {
    const code = `// Header comment
import { app } from "./app";

/*
 * Multi-line
 * block
 */
const port = 3000; // Inline comment
const host = "localhost";

export default port;
`;

    const stats = countSourceStats(code, "ts");
    expect(stats.total).toBe(12);
    expect(stats.comments).toBe(6);
    expect(stats.source).toBe(4);
  });

  it("handles Python hash and docstring comments", () => {
    const pyCode = `# Config file
import os

"""
Module docstring
"""
DEBUG = True # Set debug flag
`;

    const stats = countSourceStats(pyCode, "py");
    expect(stats.comments).toBe(5);
    expect(stats.source).toBe(2);
  });

  it("counts no markers in code that carries no comments", () => {
    const code = `const todoList = [];
function fixme() { return 1; }
// no marker on this line
const url = "https://example.com/todo-list";
export { todoList, fixme, url };
`;
    expect(countSourceStats(code, "ts").todos).toBe(0);
  });
});

describe("countSourceStats todo markers", () => {
  it("counts a marker on a full-line comment", () => {
    expect(countSourceStats("// TODO: refactor\n", "ts").todos).toBe(1);
  });

  it("counts a marker on a trailing comment, the case leasot always missed", () => {
    // Leasot's parsers all anchor the comment marker at the start of the line (`^\s*//`).
    const code = `const a = 1; // TODO: trailing
let b = 2; // FIXME(alice): trailing fixme
const c = 3; /* TODO: trailing block */
const d = 4; /* inline */ // TODO: after a closed block
`;
    expect(countSourceStats(code, "ts").todos).toBe(4);
  });

  it("counts markers on inner lines of a multi-line block comment", () => {
    const code = `/*
 * TODO: first
 * FIXME: second
 * nothing here
 */
const x = 1;
`;
    expect(countSourceStats(code, "ts").todos).toBe(2);
  });

  it("ignores code that appears after a block comment closes on the same line", () => {
    const code = `/* TODO: real */ const TODO_LIST = [];
`;
    expect(countSourceStats(code, "ts").todos).toBe(1);
  });

  it("accepts the @ prefix and is case-insensitive", () => {
    const code = `// @todo lower
// Todo: title case
// FIXMe: mixed
// @FIXME(jo): with reference
`;
    expect(countSourceStats(code, "ts").todos).toBe(4);
  });

  it("rejects identifiers and URLs that merely contain a marker", () => {
    const code = `// todo_list is an identifier
// fixme-it is not a marker
// see https://example.com/todo-list for the list
// TODOS and FIXMES are plurals
const TODO_LIST = [];
const fixmeThing = 1;
`;
    expect(countSourceStats(code, "ts").todos).toBe(0);
  });

  it("counts several markers on one comment line", () => {
    expect(countSourceStats("// TODO: a FIXME: b @todo c\n", "ts").todos).toBe(3);
  });

  it("counts hash comments for Python", () => {
    const code = `# TODO: config
DEBUG = True # FIXME: slow path
value = "not # a comment marker"
`;
    expect(countSourceStats(code, "py").todos).toBe(2);
  });

  it("counts HTML comments", () => {
    const code = `<!-- TODO: markup -->
<div></div><!-- FIXME: trailing -->
`;
    expect(countSourceStats(code, "html").todos).toBe(2);
  });

  it("counts SQL line comments", () => {
    expect(countSourceStats("SELECT 1; -- TODO: slow\n", "sql").todos).toBe(1);
  });

  it("counts YAML hash comments regardless of indentation", () => {
    // Leasot routed .yml through coffeeParser, whose regex is `^\s*#`.
    const code = `# TODO: top level
jobs:
  build: make  # FIXME: flaky
`;
    expect(countSourceStats(code, "yml").todos).toBe(2);
  });

  it("counts R comments for both .r and .R, which leasot's case-sensitive table split", () => {
    // Leasot's table had ".R" but no ".r"; this lookup is case-insensitive, so both spellings hit HASH_COMMENT.
    const code = `# TODO: fix\nx <- 1\n`;
    expect(countSourceStats(code, "r").todos).toBe(1);
    expect(countSourceStats(code, "R").todos).toBe(1);
    expect(countSourceStats(code, ".r").todos).toBe(1);
  });

  it("counts markers in a language leasot did not support at all", () => {
    expect(countSourceStats("// TODO: unsupported before\n", "json").todos).toBe(1);
    expect(countSourceStats("// TODO: unsupported before\n", "zig").todos).toBe(1);
  });

  it("keeps the comment and source line counts unchanged while counting markers", () => {
    const code = `// TODO: header
import { app } from "./app";

/*
 * FIXME: multi-line
 */
const port = 3000; // TODO: inline
`;
    const stats = countSourceStats(code, "ts");
    expect(stats.total).toBe(8);
    expect(stats.source).toBe(2);
    expect(stats.todos).toBe(3);
  });
});

describe("countSourceStats counter boundaries", () => {
  const cases = [
    {
      content: "  // note\n",
      expected: { comments: 1, empty: 1, source: 0, todos: 0, total: 2 },
      ext: "ts",
      name: "trims leading indentation before classifying a comment line",
    },
    {
      content: "const a = 1;\n\nconst b = 2;",
      expected: { comments: 0, empty: 1, source: 2, todos: 0, total: 3 },
      ext: "ts",
      name: "counts a blank line between two code lines",
    },
    {
      content: "/*\n\n*/\nconst x = 1;",
      expected: { comments: 3, empty: 1, source: 1, todos: 0, total: 4 },
      ext: "ts",
      name: "counts a blank line inside a block comment as both empty and comment",
    },
    {
      content: "/*\n*/ const x = 1;",
      expected: { comments: 2, empty: 0, source: 1, todos: 0, total: 2 },
      ext: "ts",
      name: "counts code after a multi-line block comment closes on the same line",
    },
    {
      content: "const x = 1; /* note */",
      expected: { comments: 1, empty: 0, source: 1, todos: 0, total: 1 },
      ext: "ts",
      name: "counts code before a block comment opens on the same line",
    },
    {
      content: "/* note */",
      expected: { comments: 1, empty: 0, source: 0, todos: 0, total: 1 },
      ext: "ts",
      name: "does not add a source line for a block comment with nothing after it",
    },
    {
      content: "/* note */ code",
      expected: { comments: 1, empty: 0, source: 1, todos: 0, total: 1 },
      ext: "ts",
      name: "counts code after a one-line block comment",
    },
    {
      content: "/*\nTODO: close */ code",
      expected: { comments: 2, empty: 0, source: 1, todos: 1, total: 2 },
      ext: "ts",
      name: "counts a marker before a block comment closes on the same line",
    },
    {
      content: "/*\n*/ // TODO: after",
      expected: { comments: 2, empty: 0, source: 1, todos: 0, total: 2 },
      ext: "ts",
      name: "ignores a marker after a block comment closes on the same line",
    },
    {
      content: "/* note */",
      expected: { comments: 0, empty: 0, source: 1, todos: 0, total: 1 },
      ext: "c.ss",
      name: "strips only a leading dot from the extension",
    },
    {
      content: "//TODO: first",
      expected: { comments: 1, empty: 0, source: 0, todos: 1, total: 1 },
      ext: "ts",
      name: "counts a marker that starts the comment body",
    },
    {
      content: 'const s = "TODO: x"; // note',
      expected: { comments: 1, empty: 0, source: 1, todos: 0, total: 1 },
      ext: "ts",
      name: "does not count a marker that sits before a trailing comment",
    },
    {
      content: "x//TODO",
      expected: { comments: 1, empty: 0, source: 1, todos: 1, total: 1 },
      ext: "ts",
      name: "keeps the marker when the comment delimiter starts one column in",
    },
    {
      content: "/* note */\nSELECT 1;",
      expected: { comments: 1, empty: 0, source: 1, todos: 0, total: 2 },
      ext: "sql",
      name: "closes a SQL block comment and counts the code after it",
    },
    {
      content: "/* note */\nbody {}",
      expected: { comments: 1, empty: 0, source: 1, todos: 0, total: 2 },
      ext: "css",
      name: "closes a CSS block comment and counts the code after it",
    },
    {
      content: "x--TODO",
      expected: { comments: 1, empty: 0, source: 1, todos: 1, total: 1 },
      ext: "lua",
      name: "counts a Lua trailing comment and its marker",
    },
    {
      content: "--[[\nTODO: x\n--]]\ncode",
      expected: { comments: 3, empty: 0, source: 1, todos: 1, total: 4 },
      ext: "lua",
      name: "counts a multi-line Lua block comment and the code after it",
    },
  ];

  it.each(cases)("$name", ({ content, ext, expected }) => {
    expect(countSourceStats(content, ext)).toEqual(expected);
  });

  it("returns zeroed stats for a non-string runtime value", () => {
    expect(countSourceStats(undefined as unknown as string, "ts")).toEqual({
      comments: 0,
      empty: 0,
      source: 0,
      todos: 0,
      total: 0,
    });
  });
});
