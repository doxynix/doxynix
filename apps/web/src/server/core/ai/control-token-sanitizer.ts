// `<|channel>thought` is emitted as one literal token, so the `thought` directly after a control
// token is removed with it.
const MODEL_CONTROL_TOKEN = /<\|(?:call|channel|response|think)(?:\|[a-z]+)?\|?>(?:thought\b)?/giu;

// Client parts are nested JSON; bound the walk so a hostile payload cannot recursion-bomb the route.
// 16 leaves room for real tool payloads (about six levels) while staying bounded.
const MAX_SANITIZE_DEPTH = 16;
// The strip loop is quadratic on crafted splice chains, so routes reject a message whose prompt text
// is over this size before sanitizing it instead of paying that cost.
const MAX_PROMPT_TEXT_CHARS = 16_000;
// One message can upload every attachment concurrently, so bound the count and the aggregate payload;
// the char cap matches the 10 MB per-file limit in `agent-storage.ts`.
const MAX_ATTACHMENT_PARTS = 5;
const MAX_ATTACHMENT_CHARS = 10 * 1024 * 1024;

// Attachments carry data URLs up to 10 MB (`agent-storage.ts`). They are forwarded untouched rather
// than read as instructions, so neither the prompt-text walk nor the strip loop opens a payload.
function isFilePart(value: unknown): value is object {
  if (value == null || typeof value !== "object") {
    return false;
  }

  return (value as { type?: unknown }).type === "file";
}

function promptTextChars(value: unknown, depth: number): number {
  if (typeof value === "string") {
    return value.length;
  }

  if (depth >= MAX_SANITIZE_DEPTH || value == null || typeof value !== "object") {
    return 0;
  }

  if (Array.isArray(value)) {
    return value.reduce((total: number, entry) => total + promptTextChars(entry, depth + 1), 0);
  }

  if (isFilePart(value)) {
    return 0;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  if (prototype !== Object.prototype && prototype !== null) {
    return 0;
  }

  return Object.values(value).reduce<number>(
    (total, entry) => total + promptTextChars(entry, depth + 1),
    0,
  );
}

export function isUiMessageOverBudget(message: unknown): boolean {
  const candidate: unknown = message;

  if (candidate == null || typeof candidate !== "object") {
    return false;
  }

  const { parts } = candidate as UiMessageLike;

  if (!Array.isArray(parts)) {
    return false;
  }

  return promptTextChars(parts, 0) > MAX_PROMPT_TEXT_CHARS;
}

function attachmentChars(part: object): number {
  const { data, url } = part as { data?: unknown; url?: unknown };
  const fromUrl = typeof url === "string" ? url.length : 0;
  const fromData = typeof data === "string" ? data.length : 0;

  return fromUrl + fromData;
}

export function isUiMessageOverAttachmentBudget(message: unknown): boolean {
  const candidate: unknown = message;

  if (candidate == null || typeof candidate !== "object") {
    return false;
  }

  const { parts } = candidate as UiMessageLike;

  if (!Array.isArray(parts)) {
    return false;
  }

  let count = 0;
  let chars = 0;

  for (const part of parts) {
    if (!isFilePart(part)) {
      continue;
    }

    count += 1;
    chars += attachmentChars(part);

    if (count > MAX_ATTACHMENT_PARTS || chars > MAX_ATTACHMENT_CHARS) {
      return true;
    }
  }

  return false;
}

// Repeat until stable: every changing pass drops at least one character, so the input length bounds
// the loop (the cap also guards the regex itself).
export function stripModelControlTokens(text: string): string {
  let current = text;

  for (let pass = 0; pass <= text.length; pass++) {
    const next = current.replaceAll(MODEL_CONTROL_TOKEN, "");

    if (next === current) {
      return current;
    }

    current = next;
  }

  return current;
}

type UiMessageLike = {
  parts?: unknown;
};

function sanitizeValue(value: unknown, depth: number): unknown {
  if (typeof value === "string") {
    return stripModelControlTokens(value);
  }

  if (depth >= MAX_SANITIZE_DEPTH || value == null || typeof value !== "object") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeValue(entry, depth + 1));
  }

  if (isFilePart(value)) {
    return value;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  if (prototype !== Object.prototype && prototype !== null) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, sanitizeValue(entry, depth + 1)]),
  );
}

export function sanitizeUiMessageTextParts<T extends UiMessageLike>(messages: T[]): T[] {
  return messages.map((message) => {
    const candidate: unknown = message;

    if (candidate == null || typeof candidate !== "object") {
      return message;
    }

    const { parts } = candidate as UiMessageLike;

    if (!Array.isArray(parts)) {
      return message;
    }

    const safeParts: unknown[] = parts;

    return {
      ...message,
      parts: safeParts.map((part) => sanitizeValue(part, 0)),
    };
  });
}
