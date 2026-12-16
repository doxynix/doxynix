import { describe, expect, it } from "vitest";

import {
  isUiMessageHistoryOverBudget,
  isUiMessageHistoryWellFormed,
  isUiMessageOverAttachmentBudget,
  isUiMessageOverBudget,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_DATA_URL_CHARS,
  sanitizeUiMessageTextParts,
  stripModelControlTokens,
} from "./control-token-sanitizer";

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

  it("unwraps payloads spliced across more layers than the old fixed cap", () => {
    // breaks when: the loop is capped below the input length instead of running to a stable point
    const sixLayers = `${"<".repeat(6)}${"|think|>".repeat(6)}`;
    const sevenLayers = `${"<".repeat(7)}${"|think|>".repeat(7)}`;

    expect(stripModelControlTokens(sixLayers)).toBe("");
    expect(stripModelControlTokens(sevenLayers)).toBe("");
    expect(stripModelControlTokens(sixLayers)).not.toContain("<|");
    expect(stripModelControlTokens(sevenLayers)).not.toContain("<|");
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

  it("returns null and non-object messages unchanged", () => {
    // breaks when: a client-controlled null element reaches `message.parts` and throws a 500
    const messages = [null, "nope", 42] as unknown as Array<{ parts?: unknown }>;

    expect(sanitizeUiMessageTextParts(messages)).toEqual([null, "nope", 42]);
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

  it("leaves file attachment payloads untouched", () => {
    // breaks when: the strip loop walks an attachment data URL instead of forwarding it
    const dataUrl = `data:image/png;base64,${"<|think|>".repeat(2000)}`;
    const filePart = { filename: "shot.png", mediaType: "image/png", type: "file", url: dataUrl };
    const messages = [
      { id: "m1", parts: [{ text: "<|think|>hello", type: "text" }, filePart], role: "user" },
    ];

    const [sanitized] = sanitizeUiMessageTextParts(messages);

    expect(sanitized?.parts).toEqual([{ text: "hello", type: "text" }, filePart]);
  });

  it("walks a nested file-shaped object and strips its text", () => {
    // breaks when: the `type === "file"` exemption applies at any depth and hides text in a part
    const messages = [
      {
        id: "m1",
        parts: [
          {
            data: { data: { text: "<|think|>" }, type: "file" },
            type: "data-nested",
          },
        ],
        role: "assistant",
      },
    ];

    const [sanitized] = sanitizeUiMessageTextParts(messages);

    expect(sanitized?.parts).toEqual([
      { data: { data: { text: "" }, type: "file" }, type: "data-nested" },
    ]);
    expect(JSON.stringify(sanitized)).not.toContain("<|think|>");
  });

  it("strips tokens nested six object levels deep", () => {
    // breaks when: the depth bound drops below real tool-payload nesting
    const messages = [
      {
        id: "m1",
        parts: [
          {
            data: { l1: { l2: { l3: { l4: { l5: { l6: "<|think|>deep" } } } } } },
            type: "data-deep",
          },
        ],
        role: "assistant",
      },
    ];

    const [sanitized] = sanitizeUiMessageTextParts(messages);
    const serialized = JSON.stringify(sanitized);

    expect(serialized).toContain('"l6":"deep"');
    expect(serialized).not.toContain("<|think|>");
  });

  it("neutralizes payloads beyond the depth bound instead of passing tokens through", () => {
    // breaks when: the depth guard returns the untouched subtree instead of dropping it
    let payload: Record<string, unknown> = { value: "<|think|>deep" };

    for (let level = 0; level < 20; level++) {
      payload = { child: payload };
    }

    const messages = [
      { id: "m1", parts: [{ data: payload, type: "data-deep" }], role: "assistant" },
    ];

    const [sanitized] = sanitizeUiMessageTextParts(messages);

    expect(JSON.stringify(sanitized)).not.toContain("<|think|>");
  });
});

describe("isUiMessageOverBudget", () => {
  it("flags a message whose prompt text is above the budget and accepts a normal one", () => {
    // breaks when: the route budget is dropped or raised past the quadratic risk it covers
    expect(isUiMessageOverBudget({ parts: [{ text: "x".repeat(16_001) }] })).toBe(true);
    expect(isUiMessageOverBudget({ parts: [{ text: "x".repeat(16_000) }] })).toBe(false);
    expect(isUiMessageOverBudget({ parts: [{ text: "hello" }] })).toBe(false);
    expect(isUiMessageOverBudget(null)).toBe(false);
  });

  it("ignores file attachment payloads", () => {
    // breaks when: the budget serializes the whole message, so a >10 KB attachment gets a 400
    const message = {
      parts: [
        { text: "What is this screenshot?", type: "text" },
        {
          data: "ignored",
          filename: "shot.png",
          mediaType: "image/png",
          type: "file",
          url: `data:image/png;base64,${"A".repeat(20_000)}`,
        },
      ],
      role: "user",
    };

    expect(isUiMessageOverBudget(message)).toBe(false);
  });

  it("still walks parts of a message whose own type is `file`", () => {
    // breaks when: the budget skips the whole object, letting a crafted message type hide its parts
    expect(isUiMessageOverBudget({ parts: [{ text: "x".repeat(16_001) }], type: "file" })).toBe(
      true,
    );
  });
});

describe("isUiMessageHistoryOverBudget", () => {
  it("flags a history whose total prompt text exceeds the request budget", () => {
    // breaks when: only per-message text is capped, so 200 messages can still stack up sanitizer work
    const atLimit = Array.from({ length: 100 }, () => ({
      parts: [{ text: "x".repeat(2000) }],
    }));
    const overLimit = Array.from({ length: 100 }, () => ({
      parts: [{ text: "x".repeat(2001) }],
    }));

    expect(isUiMessageHistoryOverBudget(atLimit)).toBe(false);
    expect(isUiMessageHistoryOverBudget(overLimit)).toBe(true);
    expect(isUiMessageHistoryOverBudget(null)).toBe(false);
  });

  it("ignores top-level attachments in the aggregate prompt budget", () => {
    // breaks when: a file data URL is summed as prompt text and a valid attachment gets a 400
    const message = {
      parts: [
        {
          type: "file",
          url: `data:image/png;base64,${"A".repeat(14 * 1024 * 1024)}`,
        },
      ],
    };

    expect(isUiMessageHistoryOverBudget([message])).toBe(false);
  });
});

describe("isUiMessageHistoryWellFormed", () => {
  it("accepts a well-formed history", () => {
    expect(
      isUiMessageHistoryWellFormed([{ parts: [{ text: "hi", type: "text" }], role: "user" }]),
    ).toBe(true);
  });

  it("rejects null messages, non-array parts and malformed parts", () => {
    // breaks when: malformed client histories reach the SDK converter and throw a 500
    expect(isUiMessageHistoryWellFormed([null])).toBe(false);
    expect(isUiMessageHistoryWellFormed([{ parts: "x", role: "user" }])).toBe(false);
    expect(isUiMessageHistoryWellFormed([{ parts: [null], role: "user" }])).toBe(false);
    expect(isUiMessageHistoryWellFormed("nope")).toBe(false);
  });
});

describe("isUiMessageOverAttachmentBudget", () => {
  const filePart = (url = "data:image/png;base64,AAAA") => ({ type: "file", url });

  it("rejects a message with more than five attachments", () => {
    // breaks when: `processMessageParts` is handed an unbounded concurrent part array
    expect(
      isUiMessageOverAttachmentBudget({ parts: Array.from({ length: 6 }, () => filePart()) }),
    ).toBe(true);
    expect(
      isUiMessageOverAttachmentBudget({ parts: Array.from({ length: 5 }, () => filePart()) }),
    ).toBe(false);
  });

  it("rejects an aggregate payload over the base64 budget", () => {
    // breaks when: only the count is capped and a message can upload oversized payloads
    const eightMb = `data:image/png;base64,${"A".repeat(8 * 1024 * 1024)}`;
    const sevenMb = `data:image/png;base64,${"A".repeat(7 * 1024 * 1024)}`;

    expect(isUiMessageOverAttachmentBudget({ parts: [filePart(eightMb), filePart(sevenMb)] })).toBe(
      true,
    );
    expect(
      isUiMessageOverAttachmentBudget({ parts: [filePart(eightMb), filePart("data:x")] }),
    ).toBe(false);
  });

  it("accepts a valid 10 MB decoded data URL and rejects over the base64 cap", () => {
    // breaks when: the cap stays at 10 MB chars and rejects a valid 10 MB decoded attachment
    const base64 = Buffer.alloc(MAX_ATTACHMENT_BYTES).toString("base64");
    const validUrl = `data:image/png;base64,${base64}`;

    expect(validUrl.length).toBeGreaterThan(13_000_000);
    expect(isUiMessageOverAttachmentBudget({ parts: [filePart(validUrl)] })).toBe(false);
    expect(
      isUiMessageOverAttachmentBudget({
        parts: [filePart(`data:image/png;base64,${"A".repeat(14 * 1024 * 1024)}`)],
      }),
    ).toBe(true);
  });

  it("counts a data payload alongside the url", () => {
    // breaks when: the aggregate only measures `url`, so a base64 `data` field escapes the cap
    const message = {
      parts: [
        {
          data: "A".repeat(MAX_ATTACHMENT_DATA_URL_CHARS + 1),
          type: "file",
          url: "https://example.com/shot.png",
        },
      ],
    };

    expect(isUiMessageOverAttachmentBudget(message)).toBe(true);
  });

  it("accepts a single 9 MB data URL", () => {
    // breaks when: the aggregate cap drops below the per-file limit it mirrors
    const nineMb = `data:image/png;base64,${"A".repeat(9 * 1024 * 1024)}`;

    expect(isUiMessageOverAttachmentBudget({ parts: [filePart(nineMb)] })).toBe(false);
  });

  it("still guards a message whose own type is `file`", () => {
    // breaks when: the guard trusts the message-level type and skips its parts
    const message = {
      parts: Array.from({ length: 6 }, () => filePart()),
      type: "file",
    };

    expect(isUiMessageOverAttachmentBudget(message)).toBe(true);
  });
});
