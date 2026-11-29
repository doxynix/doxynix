import { describe, expect, it } from "vitest";

import { isReadOnly } from "./editor-mode";

describe("isReadOnly", () => {
  it("is read-only only in view mode", () => {
    expect(isReadOnly("view")).toBe(true);
    expect(isReadOnly("edit")).toBe(false);
  });
});
