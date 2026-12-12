import { describe, expect, it } from "vitest";

import { hasText, isEmpty } from "./string-utils";

describe("hasText", () => {
  it("accepts strings with visible characters, including whitespace-padded ones", () => {
    expect(hasText("a")).toBe(true);
    expect(hasText("  repo/main.ts  ")).toBe(true);
    expect(hasText("0")).toBe(true);
  });

  it("rejects empty and whitespace-only strings", () => {
    expect(hasText("")).toBe(false);
    expect(hasText("   \n\t ")).toBe(false);
  });

  it("rejects every non-string value, including ones that would trim to text", () => {
    expect(hasText(null)).toBe(false);
    expect(hasText(undefined)).toBe(false);
    expect(hasText(0)).toBe(false);
    expect(hasText(false)).toBe(false);
    expect(hasText(["a"])).toBe(false);
    expect(hasText({ text: "a" })).toBe(false);
    // has .trim() but is not a primitive string
    expect(hasText({ trim: () => "a" })).toBe(false);
  });
});

describe("isEmpty", () => {
  it("accepts empty and whitespace-only strings", () => {
    expect(isEmpty("")).toBe(true);
    expect(isEmpty(" \t\n ")).toBe(true);
  });

  it("rejects strings with visible characters, including whitespace-padded ones", () => {
    expect(isEmpty("a")).toBe(false);
    expect(isEmpty("  a  ")).toBe(false);
    expect(isEmpty("0")).toBe(false);
  });

  it("treats every non-string value as empty", () => {
    expect(isEmpty(null)).toBe(true);
    expect(isEmpty(undefined)).toBe(true);
    expect(isEmpty(0)).toBe(true);
    expect(isEmpty(false)).toBe(true);
    expect(isEmpty([])).toBe(true);
    expect(isEmpty({ text: "a" })).toBe(true);
  });
});
