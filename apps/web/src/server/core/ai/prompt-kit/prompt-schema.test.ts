import { describe, expect, it } from "vitest";

import { PROMPT_ID_PATTERN } from "./prompt-schema";

describe("PROMPT_ID_PATTERN", () => {
  it.each([
    "docs-chat.system",
    "agent.github-system",
    "analysis.review.single-file.system",
    "analysis.shared.anti-fluff",
    "simple",
  ])("accepts %s", (id) => {
    expect(PROMPT_ID_PATTERN.test(id)).toBe(true);
  });

  it.each(["foo--bar", "foo..bar", "foo-", ".foo", "-foo", "foo.", "foo.-bar", "FOO.bar"])(
    "rejects %s",
    (id) => {
      expect(PROMPT_ID_PATTERN.test(id)).toBe(false);
    },
  );
});
