import { describe, expect, it } from "vitest";

import { analysisDocsRouter } from "./analysis-docs.router";

// Sub-router split must not change the client-visible procedure surface.
const EXPECTED = [
  "documentFile",
  "getAvailableDocs",
  "getDocumentContent",
  "getFileActionResult",
  "getWithGraphLinks",
  "highlightFile",
  "pinAuditToDocs",
  "quickFileAudit",
];

describe("analysisDocsRouter", () => {
  it("exposes exactly the docs procedures", () => {
    expect(Object.keys(analysisDocsRouter).sort()).toEqual(EXPECTED);
  });
});
