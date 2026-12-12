import { describe, expect, it } from "vitest";

import {
  matchesSearchTerm,
  normalizeSearchInput,
  tokenizeSearchInput,
} from "@/server/utils/search";

describe("search utils", () => {
  it("should normalize raw search input", () => {
    expect(normalizeSearchInput("  React-Query  ")).toBe("react-query");
  });

  it("returns undefined for an absent or blank query", () => {
    expect(normalizeSearchInput()).toBeUndefined();
    expect(normalizeSearchInput("")).toBeUndefined();
    expect(normalizeSearchInput("   ")).toBeUndefined();
  });

  it("canonicalizes decomposed input to NFC before lowercasing", () => {
    expect(normalizeSearchInput("Cafe\u0301")).toBe("caf\u00E9");
  });

  it("should tokenize GitHub-style developer queries", () => {
    expect(tokenizeSearchInput("  @TanStack/react-query  ")).toEqual([
      "tanstack",
      "react",
      "query",
    ]);
  });

  it("returns no terms for an absent or symbol-only query", () => {
    expect(tokenizeSearchInput()).toEqual([]);
    expect(tokenizeSearchInput("   ")).toEqual([]);
    expect(tokenizeSearchInput("+++")).toEqual([]);
  });

  it("de-duplicates terms and drops single-character tokens", () => {
    expect(tokenizeSearchInput("react React a I react")).toEqual(["react"]);
  });

  it("caps the query at eight distinct terms in input order", () => {
    expect(tokenizeSearchInput("t1 t2 t3 t4 t5 t6 t7 t8 t9 t10")).toEqual([
      "t1",
      "t2",
      "t3",
      "t4",
      "t5",
      "t6",
      "t7",
      "t8",
    ]);
  });

  it("keeps non-Latin letters as terms", () => {
    expect(tokenizeSearchInput("\u00DCber caf\u00E9 \u6771\u4EAC")).toEqual([
      "\u00FCber",
      "caf\u00E9",
      "\u6771\u4EAC",
    ]);
  });

  it("should stay neutral and just split by separators", () => {
    expect(tokenizeSearchInput("C++ C# .NET node.js next.js")).toEqual([
      "net",
      "node",
      "js",
      "next",
    ]);
  });

  it("should preserve raw punctuation search even when tokens are filtered out", () => {
    expect(normalizeSearchInput(" C++ ")).toBe("c++");
    expect(tokenizeSearchInput(" C++ ")).toEqual([]);
  });

  it("matches normalized terms against NFC and NFD values", () => {
    const nfc = "Caf\u00E9@Example.com";
    const nfd = "cafe\u0301@example.com";
    const term = normalizeSearchInput("cafe\u0301");

    expect(term).toBeDefined();
    expect(matchesSearchTerm(nfc, term as string)).toBe(true);
    expect(matchesSearchTerm(nfd, term as string)).toBe(true);
  });

  it("rejects a term that the normalized value does not contain", () => {
    expect(matchesSearchTerm("Caf\u00E9@Example.com", "gmail")).toBe(false);
  });
});
