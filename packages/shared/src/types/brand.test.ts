import { describe, expect, it } from "vitest";

import type { UserId, WorkspaceId } from "./brand";

describe("branded ids", () => {
  // breaks when: the brand is dropped, making every id a plain `string` again.
  it("stays a string at every boundary", () => {
    const userId = "user-1" as UserId;
    const asString: string = userId;

    expect(asString).toBe("user-1");
  });

  // The directive is the assertion: if `Brand` stops distinguishing the two kinds, the assignment
  // below compiles and `tsc` fails on the now-unused `@ts-expect-error`.
  it("keeps two id kinds apart at compile time", () => {
    const userId = "user-1" as UserId;

    // @ts-expect-error a UserId is not a WorkspaceId
    const workspaceId: WorkspaceId = userId;

    expect(workspaceId).toBe("user-1");
  });
});
