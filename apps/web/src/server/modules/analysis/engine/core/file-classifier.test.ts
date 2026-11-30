import { describe, expect, it } from "vitest";

import { linguistStyleLabel } from "./file-classifier";

describe("linguistStyleLabel", () => {
  it("names a file after the language its extension belongs to", () => {
    expect(linguistStyleLabel("docs/README.md", "Plain text")).toBe("Markdown");
    expect(linguistStyleLabel("src/server/main.ts", "Plain text")).toBe("TypeScript");
  });

  it("keeps the caller's name when the path has no extension", () => {
    expect(linguistStyleLabel("Makefile", "Makefile")).toBe("Makefile");
    expect(linguistStyleLabel("src/modules/entry", "Entry")).toBe("Entry");
  });

  // `notes.xyz` used to come back as `.XYZ`, so the same file was labelled differently by the two
  // collectors that feed the language metrics.
  it("labels an unknown extension without the leading dot", () => {
    expect(linguistStyleLabel("data/notes.xyz", "Plain text")).toBe("XYZ");
  });

  it("uses the last extension of a dotted file name", () => {
    expect(linguistStyleLabel("src/button.test.tsx", "Plain text")).toBe("TSX");
  });
});
