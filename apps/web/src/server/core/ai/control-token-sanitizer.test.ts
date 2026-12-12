import { describe, expect, it } from "vitest";

import { sanitizeUiMessageTextParts, stripModelControlTokens } from "./control-token-sanitizer";

describe("stripModelControlTokens", () => {
  it("removes known channel and think tokens", () => {
    // breaks when: the token alternation drops a known family or keeps the channel suffix
    expect(stripModelControlTokens("a <|channel>thought b <|think|> c")).toBe("a  b  c");
    expect(stripModelControlTokens("<|channel|>call<|call|>")).toBe("call");
  });

  it("removes control tokens regardless of case", () => {
    // breaks when: the token regex loses its `i` flag
    expect(stripModelControlTokens("<|THINK|>hi<|Response|>")).toBe("hi");
  });

  it("removes token-like payloads without removing normal comparisons", () => {
    expect(stripModelControlTokens("if (a < b && c > d) return;")).toBe(
      "if (a < b && c > d) return;",
    );
  });

  it("does not strip arbitrary XML", () => {
    expect(stripModelControlTokens("<system>keep</system>")).toBe("<system>keep</system>");
  });
});

describe("sanitizeUiMessageTextParts", () => {
  it("strips tokens from text parts and leaves other parts alone", () => {
    // breaks when: non-text parts get rewritten or text parts keep their tokens
    const messages = [
      {
        id: "m1",
        parts: [{ text: "<|think|>hello<|THINK|>", type: "text" }, { type: "step-start" }],
        role: "user",
      },
    ];

    const [sanitized] = sanitizeUiMessageTextParts(messages);

    expect(sanitized?.parts).toEqual([{ text: "hello", type: "text" }, { type: "step-start" }]);
  });

  it("returns a message without parts unchanged", () => {
    // breaks when: a missing parts array throws or gains an empty one
    const message: { id: string; parts?: Array<{ text?: string; type: string }>; role: string } = {
      id: "m1",
      role: "user",
    };

    const [sanitized] = sanitizeUiMessageTextParts([message]);

    expect(sanitized).toBe(message);
  });
});
