import { describe, expect, it } from "vitest";

import { runtime } from "./route";

describe("stripe webhook route", () => {
  // breaks when: the runtime is dropped, and the signature check loses the node crypto APIs.
  it("runs on the node runtime", () => {
    expect(runtime).toBe("nodejs");
  });
});
