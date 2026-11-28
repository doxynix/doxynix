import { describe, expect, it } from "vitest";

import { analysisCoreRouter } from "./analysis-core.router";

// Sub-router split must not change the client-visible procedure surface.
const EXPECTED = [
  "analyze",
  "cancel",
  "getDetailedMetrics",
  "getHistory",
  "getLatest",
  "getVersionRef",
  "getWorkspace",
];

describe("analysisCoreRouter", () => {
  it("exposes exactly the core procedures", () => {
    expect(Object.keys(analysisCoreRouter).sort()).toEqual(EXPECTED);
  });
});
