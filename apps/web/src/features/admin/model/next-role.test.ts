import { describe, expect, it } from "vitest";

import { nextRole } from "./next-role";

describe("nextRole", () => {
  it("promotes a user and demotes an admin", () => {
    expect(nextRole("USER")).toBe("ADMIN");
    expect(nextRole("ADMIN")).toBe("USER");
  });
});
