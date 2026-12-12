import { describe, expect, it } from "vitest";

import {
  adjustIndentation,
  applySurgicalEditBlock,
  getIndent,
  getTokens,
  lineSimilarity,
} from "./surgical-edit";

describe("getIndent", () => {
  it("returns leading whitespace of a line", () => {
    expect(getIndent("")).toBe("");
    expect(getIndent("foo")).toBe("");
    expect(getIndent("  foo")).toBe("  ");
    expect(getIndent("\t\tfoo")).toBe("\t\t");
    expect(getIndent("   ")).toBe("   ");
  });
});

describe("adjustIndentation", () => {
  it("returns lines untouched when indentation already matches", () => {
    const lines = ["const x = 1;", "  return x;", ""];
    expect(adjustIndentation(lines, "  ", "  ")).toEqual(lines);
  });

  it("deepens indentation from search indent to target indent", () => {
    expect(adjustIndentation(["const x = 1;", "if (x) {", "  return x;", "}"], "", "  ")).toEqual([
      "  const x = 1;",
      "  if (x) {",
      "    return x;",
      "  }",
    ]);
  });

  it("shallowens indentation when target is less deep", () => {
    expect(adjustIndentation(["  const x = 1;", "    const y = 2;"], "  ", "")).toEqual([
      "const x = 1;",
      "  const y = 2;",
    ]);
  });

  it("keeps blank lines empty", () => {
    expect(adjustIndentation(["", "const x = 1;"], "  ", "\t")).toEqual(["", "\tconst x = 1;"]);
  });

  it("applies target indent to lines that do not start with the search indent", () => {
    expect(adjustIndentation(["z", "  y"], "  ", "\t")).toEqual(["\tz", "\ty"]);
  });

  // breaks when: `line.trim()` becomes `line`, so whitespace-only lines are re-indented instead of emptied.
  it("empties whitespace-only lines instead of re-indenting them", () => {
    expect(adjustIndentation(["   ", "x"], " ", "\t")).toEqual(["", "\tx"]);
  });

  // breaks when: `trimStart` becomes `trimEnd`, discarding meaningful trailing whitespace.
  it("preserves trailing whitespace when only leading indentation is rewritten", () => {
    expect(adjustIndentation(["x  "], "\t", "")).toEqual(["x  "]);
  });
});

describe("getTokens", () => {
  it("lowercases and splits on punctuation and whitespace", () => {
    expect(getTokens("const FooBar = 42;")).toEqual(["const", "foobar", "42"]);
    expect(getTokens("a.b()")).toEqual(["a", "b"]);
    expect(getTokens("return a + b;")).toEqual(["return", "a", "b"]);
  });

  it("drops empty tokens", () => {
    expect(getTokens("")).toEqual([]);
    expect(getTokens("   ")).toEqual([]);
    expect(getTokens("!")).toEqual([]);
  });
});

describe("lineSimilarity", () => {
  it("is 1 for identical lines", () => {
    expect(lineSimilarity("const x = 1;", "const x = 1;")).toBe(1);
  });

  it("is 1 when token sets match despite reordering", () => {
    expect(lineSimilarity("return a + b;", "return b + a;")).toBe(1);
  });

  it("is 0 for disjoint token sets", () => {
    expect(lineSimilarity("const x = 1;", "return y;")).toBe(0);
  });

  it("is 1 when both lines are empty", () => {
    expect(lineSimilarity("", "")).toBe(1);
  });

  it("is 0 when exactly one line is empty", () => {
    expect(lineSimilarity("const x = 1;", "")).toBe(0);
  });

  it("returns the Jaccard index of the token sets", () => {
    // {const,total,price,fees} vs {const,total,price,tax}: 3 shared of 5
    expect(lineSimilarity("const total = price + fees;", "const total = price + tax;")).toBeCloseTo(
      0.6,
    );
  });
});

describe("applySurgicalEditBlock", () => {
  it("replaces an exact match with kind exact and similarity 1", () => {
    const result = applySurgicalEditBlock({
      fileContent: "function add(a, b) {\n  return a + b;\n}",
      replaceBlock: "  return a - b;",
      searchBlock: "  return a + b;",
    });

    expect(result.kind).toBe("exact");
    expect(result.similarity).toBe(1);
    expect(result.content).toBe("function add(a, b) {\n  return a - b;\n}");
  });

  // breaks when: the first of two identical anchors is edited silently instead of refusing.
  it("refuses an ambiguous anchor instead of editing the first occurrence", () => {
    const file = "const a = 1;\nconst b = 0;\nconst a = 1;";
    const result = applySurgicalEditBlock({
      fileContent: file,
      replaceBlock: "const a = 2;",
      searchBlock: "const a = 1;",
    });

    expect(result.kind).toBe("none");
    expect(result.content).toBe(file);
  });

  // breaks when: the anchor matches the prefix of a longer identifier and corrupts the rest of it.
  it("refuses an anchor that ends inside a longer token", () => {
    const file = "let value = a + bc;";
    const result = applySurgicalEditBlock({
      fileContent: file,
      replaceBlock: "X",
      searchBlock: "a + b",
    });

    expect(result.kind).toBe("none");
    expect(result.content).toBe(file);
  });

  // breaks when: the replacement is spliced with `String.replace`, which expands `$&`.
  it("keeps replace-pattern characters in the replacement literal", () => {
    const result = applySurgicalEditBlock({
      fileContent: "const price = 1;",
      replaceBlock: "const price = $&;",
      searchBlock: "const price = 1;",
    });

    expect(result.content).toBe("const price = $&;");
  });

  it("adapts replacement indentation to the target file (kind indent)", () => {
    const result = applySurgicalEditBlock({
      fileContent: "    const x = 1;\n    const y = 2;",
      replaceBlock: "const x = 10;\nconst y = 20;",
      searchBlock: "const x = 1;\nconst y = 2;",
    });

    expect(result.kind).toBe("indent");
    expect(result.similarity).toBe(1);
    expect(result.content).toBe("    const x = 10;\n    const y = 20;");
  });

  it("matches blocks whose blank lines line up as whitespace-only lines", () => {
    const result = applySurgicalEditBlock({
      fileContent: "function a() {\n  \n  return 1;\n}",
      replaceBlock: "function a() {\n\n  return 2;\n}",
      searchBlock: "function a() {\n\n  return 1;\n}",
    });

    expect(result.kind).toBe("indent");
    expect(result.similarity).toBe(1);
    expect(result.content).toBe("function a() {\n\n  return 2;\n}");
  });

  it("applies a fuzzy match when lines are similar enough (kind fuzzy)", () => {
    const result = applySurgicalEditBlock({
      fileContent: "const base = 100;\nconst total = price + tax;",
      replaceBlock: "const base = 200;\nconst total = price + fees;",
      searchBlock: "const base = 100;\nconst total = price + fees;",
    });

    expect(result.kind).toBe("fuzzy");
    // (1.0 + 0.6) / 2 = 0.8, above the 0.75 threshold
    expect(result.similarity).toBe(0.8);
    expect(result.content).toBe("const base = 200;\nconst total = price + fees;");
  });

  it("matches fuzzy when text differs but token sets are identical", () => {
    const result = applySurgicalEditBlock({
      fileContent: "const x = a + b;",
      replaceBlock: "const x = a + b;",
      searchBlock: "const x = b + a;",
    });

    expect(result.kind).toBe("fuzzy");
    expect(result.similarity).toBe(1);
    expect(result.content).toBe("const x = a + b;");
  });

  it("returns kind none when similarity stays below the threshold", () => {
    const result = applySurgicalEditBlock({
      fileContent: "const a = 1;\nconst b = 2;",
      replaceBlock: "const x = 10;\nconst y = 20;",
      searchBlock: "const x = 1;\nconst y = 2;",
    });

    expect(result.kind).toBe("none");
    expect(result.similarity).toBe(0);
    expect(result.content).toBe("const a = 1;\nconst b = 2;");
  });

  it("returns kind none when the search block is longer than the file", () => {
    const result = applySurgicalEditBlock({
      fileContent: "const a = 1;",
      replaceBlock: "const a = 10;\nconst b = 20;\nconst c = 30;",
      searchBlock: "const a = 1;\nconst b = 2;\nconst c = 3;",
    });

    expect(result.kind).toBe("none");
    expect(result.similarity).toBe(0);
    expect(result.content).toBe("const a = 1;");
  });

  it("applies an edit anchored at the first line", () => {
    const result = applySurgicalEditBlock({
      fileContent: "first();\nsecond();\nthird();",
      replaceBlock: "FIRST();",
      searchBlock: "first();",
    });

    expect(result.kind).toBe("exact");
    expect(result.content).toBe("FIRST();\nsecond();\nthird();");
  });

  it("applies an edit anchored at the last line", () => {
    const result = applySurgicalEditBlock({
      fileContent: "first();\nsecond();\nthird();",
      replaceBlock: "THIRD();",
      searchBlock: "third();",
    });

    expect(result.kind).toBe("exact");
    expect(result.content).toBe("first();\nsecond();\nTHIRD();");
  });

  it("does not splice a block whose blank line does not line up with the file", () => {
    const result = applySurgicalEditBlock({
      fileContent: "alpha beta\ngamma delta\nepsilon zeta",
      replaceBlock: "ALPHA\n\nEPSILON",
      searchBlock: "alpha beta\n\nepsilon zeta",
    });

    expect(result.kind).toBe("none");
    expect(result.content).toBe("alpha beta\ngamma delta\nepsilon zeta");
  });

  it("counts aligned blank lines when scoring a fuzzy window", () => {
    const result = applySurgicalEditBlock({
      fileContent: "const alpha = one two;\n\nconst beta = two;",
      replaceBlock: "const alpha = THREE;\n\nconst beta = TWO;",
      searchBlock: "const alpha = one;\n\nconst beta = two;",
    });

    expect(result.kind).toBe("fuzzy");
    // 0.75 (alpha) + 1.0 (aligned blank) + 1.0 (beta) over three lines
    expect(result.similarity).toBeCloseTo(0.9167, 4);
    expect(result.content).toBe("const alpha = THREE;\n\nconst beta = TWO;");
  });

  // breaks when: the left token boundary is dropped (`before` always "").
  it("refuses an anchor that starts inside a longer token", () => {
    const file = "const across = 1;";
    const result = applySurgicalEditBlock({
      fileContent: file,
      replaceBlock: "X",
      searchBlock: "cross",
    });

    expect(result.kind).toBe("none");
    expect(result.content).toBe(file);
  });

  // breaks when: the `-1` sentinel becomes `+1`, so an exact match at index 1 is treated as absent.
  it("applies an exact match that starts at index 1", () => {
    const result = applySurgicalEditBlock({
      fileContent: "\nconst x = 1;",
      replaceBlock: "const x = 2;",
      searchBlock: "const x = 1;",
    });

    expect(result.kind).toBe("exact");
    expect(result.content).toBe("\nconst x = 2;");
  });

  // breaks when: the search block's own indentation is ignored when re-indenting the replacement.
  it("re-indents a replacement relative to the search block's indentation", () => {
    const result = applySurgicalEditBlock({
      fileContent: "    const x = 1;",
      replaceBlock: "\tconst x = 10;\n\t  log(x);",
      searchBlock: "\tconst x = 1;",
    });

    expect(result.kind).toBe("indent");
    expect(result.content).toBe("    const x = 10;\n      log(x);");
  });

  // breaks when: the first non-empty search line is chosen blindly, so a leading whitespace line
  // supplies the wrong source indent.
  it("skips a leading whitespace-only search line when deciding indentation", () => {
    const result = applySurgicalEditBlock({
      fileContent: "\n    const x = 1;",
      replaceBlock: "   \n  const x = 10;\n    log(x);",
      searchBlock: "   \n  const x = 1;",
    });

    expect(result.kind).toBe("indent");
    expect(result.content).toBe("\n    const x = 10;\n      log(x);");
  });

  // breaks when: a blank file line is treated as matching a non-empty search line.
  it("does not align a non-empty search line with a blank file line", () => {
    const file = "alpha beta\n\nepsilon zeta";
    const result = applySurgicalEditBlock({
      fileContent: file,
      replaceBlock: "ALPHA\nGAMMA\nEPSILON",
      searchBlock: "alpha beta\ngamma delta\nepsilon zeta",
    });

    expect(result.kind).toBe("none");
    expect(result.content).toBe(file);
  });

  // breaks when: the indent detector keeps overwriting, so the last matched line wins.
  it("indents a replacement from the first matched line, not the last", () => {
    const result = applySurgicalEditBlock({
      fileContent: "    const x = 1;\n        log(x);",
      replaceBlock: "const x = 2;\nlog(x);",
      searchBlock: "const x = 1;\nlog(x);",
    });

    expect(result.kind).toBe("indent");
    expect(result.content).toBe("    const x = 2;\n    log(x);");
  });

  // breaks when: a blank file line contributes a perfect score to a non-empty search line.
  it("does not reward a fuzzy window whose non-empty line meets a blank line", () => {
    const file = "const x = 1;\n";
    const result = applySurgicalEditBlock({
      fileContent: file,
      replaceBlock: "const x = 1;\nworld",
      searchBlock: "const x = 1;\nhello",
    });

    expect(result.kind).toBe("none");
    expect(result.content).toBe(file);
  });

  // breaks when: the fuzzy indent detector never sets or keeps overwriting the window indent.
  it("indents a fuzzy replacement from the first matched line, not the last", () => {
    const result = applySurgicalEditBlock({
      fileContent: "    const base = 100;\n        const total = price + tax;",
      replaceBlock: "const base = 200;\nconst total = price + fees;",
      searchBlock: "const base = 100;\nconst total = price + fees;",
    });

    expect(result.kind).toBe("fuzzy");
    expect(result.content).toBe("    const base = 200;\n    const total = price + fees;");
  });

  // breaks when: a later equally similar window replaces the first best window.
  it("keeps the first of two equally similar fuzzy windows", () => {
    const result = applySurgicalEditBlock({
      fileContent: "a b c d e f g x;\na b c d e f g y;",
      replaceBlock: "REPLACED",
      searchBlock: "a b c d e f g h;",
    });

    expect(result.kind).toBe("fuzzy");
    expect(result.content).toBe("REPLACED\na b c d e f g y;");
  });

  // breaks when: the 0.75 threshold becomes inclusive and a non-match is spliced anyway.
  it("refuses a fuzzy window that scores exactly the 0.75 threshold", () => {
    const file = "const keep = 1;\nconst x = b;";
    const result = applySurgicalEditBlock({
      fileContent: file,
      replaceBlock: "const keep = 2;\nconst x = a;",
      searchBlock: "const keep = 1;\nconst x = a;",
    });

    expect(result.kind).toBe("none");
    expect(result.content).toBe(file);
  });

  // breaks when: phantom windows past the end or a null indent are turned into an edit.
  it("edits a whitespace-only anchor that matches a run of blank lines", () => {
    const result = applySurgicalEditBlock({
      fileContent: " \n \n ",
      replaceBlock: "const x = 1;",
      searchBlock: "\n\n",
    });

    expect(result.kind).toBe("indent");
    expect(result.content).toBe("const x = 1;");
  });

  // breaks when: the fuzzy loop scores windows past the end of the file.
  it("does not score fuzzy windows past the end of the file", () => {
    const file = "alpha beta";
    const result = applySurgicalEditBlock({
      fileContent: file,
      replaceBlock: "const x = 1;",
      searchBlock: "\n\n\n",
    });

    expect(result.kind).toBe("none");
    expect(result.content).toBe(file);
  });

  // breaks when: a null detected indent in the fuzzy path is turned into literal text.
  it("keeps replacement indentation when the best fuzzy window is all blank", () => {
    const result = applySurgicalEditBlock({
      fileContent: "\n\n\n\n",
      replaceBlock: "WRITE",
      searchBlock: "x\n\n\n\n",
    });

    expect(result.kind).toBe("fuzzy");
    expect(result.content).toBe("WRITE");
  });
});
