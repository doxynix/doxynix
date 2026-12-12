import { describe, expect, it } from "vitest";

import { sanitizeUiMessageTextParts, stripModelControlTokens } from "./control-token-sanitizer";

describe("stripModelControlTokens", () => {
  it("removes known channel and think tokens", () => {
    // breaks when: the token alternation drops a known family or keeps the channel suffix
    expect(stripModelControlTokens("a <|channel>thought b <|think|> c")).toBe("a  b  c");
    expect(stripModelControlTokens("<|channel|>call<|call|>")).toBe("call");
  });

  it("consumes a literal `thought` that follows a control token", () => {
    // breaks when: the deliberate `<|channel>thought` token handling is removed; this is the one
    // place ordinary prose is swallowed, because the suffix is part of the emitted token.
    expect(stripModelControlTokens("<|channel>thought process")).toBe(" process");
  });

  it("removes control tokens regardless of case", () => {
    // breaks when: the token regex loses its `i` flag
    expect(stripModelControlTokens("<|THINK|>hi<|Response|>")).toBe("hi");
  });

  it("unwraps nested token payloads to a fixed point", () => {
    // breaks when: a single replaceAll pass leaves a live token spliced together by the removal
    expect(stripModelControlTokens("<<|think|>|think|>")).toBe("");
    expect(stripModelControlTokens("<<|channel|>|channel|>thought")).toBe("");
    expect(stripModelControlTokens("<|think<|think|>>")).toBe("");
  });

  it("is idempotent on already-clean text", () => {
    // breaks when: the loop stops before the text stops changing
    const once = stripModelControlTokens("<<|think|>|think|>");

    expect(stripModelControlTokens(once)).toBe(once);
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

  it("returns a message whose parts field is not an array unchanged", () => {
    // breaks when: a client-controlled non-array parts reaches `parts.map` and throws a 500
    const message = { id: "m1", parts: "not-an-array", role: "user" };

    const [sanitized] = sanitizeUiMessageTextParts([message]);

    expect(sanitized).toBe(message);
  });

  it("strips tokens from string fields of non-text parts", () => {
    // breaks when: only `type === "text"` parts are inspected
    const messages = [
      {
        id: "m1",
        parts: [
          { text: "<|think|>visible", type: "reasoning" },
          {
            input: { query: "search <|THINK|>this" },
            state: "output-available",
            type: "tool-search",
          },
        ],
        role: "assistant",
      },
    ];

    const [sanitized] = sanitizeUiMessageTextParts(messages);

    expect(sanitized?.parts).toEqual([
      { text: "visible", type: "reasoning" },
      { input: { query: "search this" }, state: "output-available", type: "tool-search" },
    ]);
  });

  it("leaves the raw messages untouched", () => {
    // breaks when: sanitization mutates the caller's array in place
    const messages = [
      { id: "m1", parts: [{ text: "<|think|>hello", type: "text" }], role: "user" },
    ];

    sanitizeUiMessageTextParts(messages);

    expect(messages[0]?.parts).toEqual([{ text: "<|think|>hello", type: "text" }]);
  });

  it("stops descending past the depth guard instead of recursing without bound", () => {
    // breaks when: the depth guard is removed and a deep (or cyclic) payload is walked forever
    const deep = { a: { b: { c: { d: { e: "<|think|>deep" } } } } };
    const messages = [{ id: "m1", parts: [{ data: deep, type: "data-deep" }], role: "assistant" }];

    const [sanitized] = sanitizeUiMessageTextParts(messages);

    expect(sanitized?.parts).toEqual([{ data: deep, type: "data-deep" }]);
  });
});
