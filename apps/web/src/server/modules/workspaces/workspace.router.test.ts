import { describe, expect, it } from "vitest";

import { workspaceRouter } from "./workspace.router";

describe("workspace router surface", () => {
  it("exposes no local upgrade procedure", () => {
    // breaks when: an `upgradeToPro`-style procedure is added to the router.
    const names = Object.keys(workspaceRouter._def.procedures);

    // Positive control: an empty or broken `_def` would satisfy the ban below.
    expect(names).toContain("members");
    expect(names.filter((name) => /upgrade/i.test(name))).toStrictEqual([]);
  });
});
