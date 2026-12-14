// `<|channel>thought` is emitted as one literal token, so the `thought` directly after a control
// token is removed with it.
const MODEL_CONTROL_TOKEN = /<\|(?:call|channel|response|think)(?:\|[a-z]+)?\|?>(?:thought\b)?/giu;

// Client parts are nested JSON; bound the walk so a hostile payload cannot recursion-bomb the route.
// Containers past the bound are neutralized instead of forwarded unsanitized.
const MAX_SANITIZE_DEPTH = 16;
// A payload can also be wide rather than deep; once this cap is hit, deeper values are neutralized.
const MAX_SANITIZE_NODES = 50_000;
// The strip loop is quadratic on crafted splice chains, so routes reject a message whose prompt text
// is over this size before sanitizing it instead of paying that cost.
const MAX_PROMPT_TEXT_CHARS = 16_000;
// A request can carry 200 messages, so the per-message cap alone still allows a large aggregate.
const MAX_TOTAL_PROMPT_TEXT_CHARS = 200_000;
// One message can upload every attachment concurrently, so bound the count and the aggregate payload.
// The char cap mirrors the 10 MB decoded limit in `agent-storage.ts` plus room for a data-URL prefix.
const MAX_ATTACHMENT_PARTS = 5;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENT_BASE64_CHARS = Math.ceil((MAX_ATTACHMENT_BYTES * 4) / 3);
const MAX_ATTACHMENT_PREFIX_CHARS = 256;
export const MAX_ATTACHMENT_DATA_URL_CHARS =
  MAX_ATTACHMENT_BASE64_CHARS + MAX_ATTACHMENT_PREFIX_CHARS;

// Attachments carry data URLs up to 10 MB (`agent-storage.ts`). Only a top-level part with this type
// is exempt from the walk; a nested object that merely claims the type is walked like any other.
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

  if (value == null || typeof value !== "object") {
    return 0;
  }

  if (depth >= MAX_SANITIZE_DEPTH) {
    return 0;
  }

  if (Array.isArray(value)) {
    return value.reduce((total: number, entry) => total + promptTextChars(entry, depth + 1), 0);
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

function promptPartsChars(message: unknown): number {
  if (message == null || typeof message !== "object") {
    return 0;
  }

  const { parts } = message as UiMessageLike;

  if (!Array.isArray(parts)) {
    return 0;
  }

  let total = 0;

  for (const part of parts) {
    if (isFilePart(part)) {
      continue;
    }

    total += promptTextChars(part, 0);
  }

  return total;
}

export function isUiMessageOverBudget(message: unknown): boolean {
  return promptPartsChars(message) > MAX_PROMPT_TEXT_CHARS;
}

export function isUiMessageHistoryOverBudget(messages: unknown): boolean {
  if (!Array.isArray(messages)) {
    return false;
  }

  let total = 0;

  for (const message of messages) {
    total += promptPartsChars(message);

    if (total > MAX_TOTAL_PROMPT_TEXT_CHARS) {
      return true;
    }
  }

  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function isUiMessageHistoryWellFormed(messages: unknown): boolean {
  if (!Array.isArray(messages)) {
    return false;
  }

  return messages.every((message) => {
    if (!isRecord(message) || typeof message.role !== "string" || !Array.isArray(message.parts)) {
      return false;
    }

    return message.parts.every((part) => isRecord(part) && typeof part.type === "string");
  });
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

    if (count > MAX_ATTACHMENT_PARTS || chars > MAX_ATTACHMENT_DATA_URL_CHARS) {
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

type SanitizeState = {
  nodes: number;
};

function sanitizeValue(value: unknown, depth: number, state: SanitizeState): unknown {
  state.nodes += 1;

  if (state.nodes > MAX_SANITIZE_NODES) {
    return null;
  }

  if (typeof value === "string") {
    return stripModelControlTokens(value);
  }

  if (value == null || typeof value !== "object") {
    return value;
  }

  if (depth >= MAX_SANITIZE_DEPTH) {
    return null;
  }

  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeValue(entry, depth + 1, state));
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  if (prototype !== Object.prototype && prototype !== null) {
    return null;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, sanitizeValue(entry, depth + 1, state)]),
  );
}

export function sanitizeUiMessageTextParts<T extends UiMessageLike>(messages: T[]): T[] {
  const state: SanitizeState = { nodes: 0 };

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
      parts: safeParts.map((part) => {
        if (isFilePart(part)) {
          return part;
        }

        return sanitizeValue(part, 0, state);
      }),
    };
  });
}
