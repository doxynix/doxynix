import { describe, expect, it } from "vitest";

import { listPromptVariables, renderPromptTemplate } from "./prompt-render";

describe("renderPromptTemplate", () => {
  it("replaces every occurrence", () => {
    expect(renderPromptTemplate("Hi {{name}}, bye {{name}}", { name: "Ada" })).toBe(
      "Hi Ada, bye Ada",
    );
  });

  it("throws on a missing variable", () => {
    expect(() => renderPromptTemplate("Hi {{name}}", {})).toThrow('Missing prompt variable "name"');
  });

  it("does not resolve inherited object properties", () => {
    expect(() => renderPromptTemplate("Use {{constructor}}", {})).toThrow(
      'Missing prompt variable "constructor"',
    );
    expect(() => renderPromptTemplate("Use {{toString}}", {})).toThrow(
      'Missing prompt variable "toString"',
    );
  });
});

describe("listPromptVariables", () => {
  it("deduplicates names in first-seen order", () => {
    expect(listPromptVariables("{{b}} {{a}} {{b}}")).toEqual(["b", "a"]);
  });
});
