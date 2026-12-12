// `<|channel>thought` is emitted as one literal token, so the `thought` directly after a control
// token is removed with it.
const MODEL_CONTROL_TOKEN = /<\|(?:call|channel|response|think)(?:\|[a-z]+)?\|?>(?:thought\b)?/giu;

// Client parts are nested JSON; bound the walk so a hostile payload cannot recursion-bomb the route.
// 16 leaves room for real tool payloads (about six levels) while staying bounded.
const MAX_SANITIZE_DEPTH = 16;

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
