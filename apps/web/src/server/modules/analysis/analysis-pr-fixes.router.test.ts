import { describe, expect, it } from "vitest";

import { analysisPrFixesRouter } from "./analysis-pr-fixes.router";

// Sub-router split must not change the client-visible procedure surface.
const EXPECTED = [
  "applyFix",
  "clearStaging",
  "configureRepository",
  "createFix",
  "fixAllComments",
  "getById",
  "getByRepository",
  "getRepoConfig",
  "getStagedFiles",
  "listFixes",
  "openPullRequest",
  "stageFile",
  "stageGeneratedFix",
  "unstageFile",
];

describe("analysisPrFixesRouter", () => {
  it("exposes exactly the fix and staging procedures", () => {
    expect(Object.keys(analysisPrFixesRouter).sort()).toEqual(EXPECTED);
  });
});
