import { describe, expect, it, vi } from "vitest";

import { hasActiveFilters, hasAnySearchParam, urlStateFromSearchParams } from "./url-state";

describe("urlStateFromSearchParams", () => {
  const identity = { parse: (value: string) => value };

  it("parses each key with its own parser", () => {
    const upper = { parse: (value: string) => value.toUpperCase() };
    const toNumber = { parse: Number };

    expect(urlStateFromSearchParams({ page: toNumber, q: upper }, { page: "2", q: "abc" })).toEqual(
      { page: 2, q: "ABC" },
    );
  });

  it("uses the first value when a param repeats", () => {
    expect(urlStateFromSearchParams({ q: identity }, { q: ["first", "second"] })).toEqual({
      q: "first",
    });
  });

  it("maps a missing param to null without calling the parser", () => {
    const parse = vi.fn((value: string) => value);

    expect(urlStateFromSearchParams({ q: { parse } }, {})).toEqual({ q: null });
    expect(parse).not.toHaveBeenCalled();
  });
});

describe("hasAnySearchParam", () => {
  it("is true when any of the requested keys is present", () => {
    expect(hasAnySearchParam({ model: "gpt", page: undefined }, ["model", "page"])).toBe(true);
  });

  it("treats an empty string as a present param", () => {
    expect(hasAnySearchParam({ model: "" }, ["model"])).toBe(true);
  });

  it("is false when none of the requested keys is present", () => {
    expect(hasAnySearchParam({ other: "x" }, ["model", "page"])).toBe(false);
    expect(hasAnySearchParam({}, ["model"])).toBe(false);
  });

  it("ignores keys outside the requested list", () => {
    expect(hasAnySearchParam({ other: "x" }, ["model"])).toBe(false);
  });
});

describe("hasActiveFilters", () => {
  it("reports no filters when every value is null", () => {
    expect(hasActiveFilters({ from: null, model: null, search: null, to: null })).toBe(false);
  });

  it("reports no filters for an empty object", () => {
    expect(hasActiveFilters({})).toBe(false);
  });

  it("treats empty and whitespace-only strings as inactive", () => {
    expect(hasActiveFilters({ search: "" })).toBe(false);
    expect(hasActiveFilters({ search: "   " })).toBe(false);
  });

  it("counts a non-empty string as active", () => {
    expect(hasActiveFilters({ search: "bug" })).toBe(true);
  });

  it("ignores paging keys so a page change never lights up the reset button", () => {
    expect(hasActiveFilters({ limit: 50, page: 3 })).toBe(false);
    expect(hasActiveFilters({ page: 3, search: "" })).toBe(false);
  });

  it("counts a value that differs from its default", () => {
    expect(hasActiveFilters({ sortBy: "createdAt" }, { sortBy: "updatedAt" })).toBe(true);
  });

  it("keeps a value at its default inactive", () => {
    expect(hasActiveFilters({ sortBy: "updatedAt" }, { sortBy: "updatedAt" })).toBe(false);
  });

  it("counts false as an explicit filter, which is how the banned flag works", () => {
    expect(hasActiveFilters({ banned: false })).toBe(true);
  });

  it("counts zero and other non-string values as active", () => {
    expect(hasActiveFilters({ minRiskScore: 0 })).toBe(true);
    expect(hasActiveFilters({ from: new Date("2026-01-01") })).toBe(true);
  });
});
