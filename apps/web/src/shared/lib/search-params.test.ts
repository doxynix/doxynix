import { describe, expect, it } from "vitest";

import { searchTextParam } from "./search-params";

describe("searchTextParam", () => {
  it("defaults to an empty string", () => {
    expect(searchTextParam.defaultValue).toBe("");
  });

  it("parses and serializes free text", () => {
    expect(searchTextParam.parse("bug")).toBe("bug");
    expect(searchTextParam.parse("")).toBe("");
    expect(searchTextParam.serialize("bug")).toBe("bug");
  });

  it("throttles URL updates to 100ms", () => {
    expect(searchTextParam.limitUrlUpdates).toEqual({ method: "throttle", timeMs: 100 });
  });
});
